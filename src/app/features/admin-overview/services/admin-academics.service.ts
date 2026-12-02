import { Injectable } from '@angular/core';
import {
  collection,
  deleteField,
  doc,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { auth, db } from '../../../core/firebase';
import type { Course } from '../../../core/models/course.model';
import type { Group } from '../../../core/models/group.model';
import type { User } from '../../../core/models/user.model';
import { createAuditRecord } from './admin-audit';

type AcademicTarget = 'course' | 'group';
type CourseChanges = Pick<Course, 'title' | 'description' | 'price'>;
type GroupChanges = Pick<Group, 'name' | 'location' | 'schedule' | 'maxStudents'> & {
  time: string;
};
const academicCollections = { course: 'courses', group: 'Groups' } as const;

export class AcademicActionError extends Error {}

export interface AdminAcademicData {
  courses: (Course & { id: string })[];
  groups: (Group & { id: string })[];
  teachers: { id: string; name: string }[];
}

@Injectable({ providedIn: 'root' })
export class AdminAcademicsService {
  async load(): Promise<AdminAcademicData> {
    const [courses, groups, teachers] = await Promise.all([
      getDocsFromServer(collection(db, 'courses')),
      getDocsFromServer(collection(db, 'Groups')),
      getDocsFromServer(query(collection(db, 'users'), where('role', '==', 'teacher'))),
    ]);

    return {
      courses: courses.docs
        .map((item) => ({ ...(item.data() as Course), id: item.id }))
        .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '', 'ar')),
      groups: groups.docs
        .map((item) => ({ ...(item.data() as Group), id: item.id }))
        .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'ar')),
      teachers: teachers.docs
        .map((item) => ({
          id: item.id,
          name: (item.data() as User).name?.trim() || 'مدرس بدون اسم',
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    };
  }

  async updateCourse(id: string, changes: CourseChanges): Promise<void> {
    const title = changes.title.trim();
    const description = changes.description.trim();
    if (
      !title ||
      title.length > 200 ||
      !description ||
      description.length > 5000 ||
      !Number.isFinite(changes.price) ||
      changes.price < 0
    ) {
      throw new AcademicActionError('راجع اسم الكورس والوصف والسعر.');
    }
    await this.save('course', id, title, { title, description, price: changes.price });
  }

  async updateGroup(id: string, changes: GroupChanges): Promise<void> {
    const name = changes.name.trim();
    const location = changes.location.trim();
    const schedule = changes.schedule.trim();
    const time = changes.time.trim();
    if (
      !name ||
      name.length > 200 ||
      !location ||
      location.length > 200 ||
      !schedule ||
      schedule.length > 120 ||
      time.length > 80 ||
      !Number.isInteger(changes.maxStudents) ||
      changes.maxStudents < 1
    ) {
      throw new AcademicActionError('راجع اسم المجموعة والأيام والموعد والمكان والسعة.');
    }
    await this.save('group', id, name, {
      name,
      location,
      schedule,
      time,
      maxStudents: changes.maxStudents,
    });
  }

  async remove(target: AcademicTarget, id: string): Promise<void> {
    const actorId = this.requireActor();
    const ref = doc(db, academicCollections[target], id);
    const audit = createAuditRecord(target, 'delete', id, '', actorId);

    // Reserving the record first gives the dependency queries a stable view of new links.
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new AcademicActionError('العنصر اتحذف بالفعل.');
      const current = snapshot.data();
      if (current['adminDeleteId']) {
        const lockedAt = current['adminDeleteAt']?.toMillis() ?? 0;
        if (Date.now() - lockedAt < 120_000) {
          throw new AcademicActionError('في عملية حذف جارية. جرّب مرة تانية بعد قليل.');
        }
      }
      transaction.update(ref, { adminDeleteId: audit.ref.id, adminDeleteAt: serverTimestamp() });
    });

    try {
      const field = target === 'course' ? 'courseId' : 'groupId';
      const collections =
        target === 'course'
          ? ['Groups', 'enrollmentRequests', 'enrollments']
          : ['enrollmentRequests', 'enrollments'];
      const dependencies = await Promise.all(
        collections.map((name) =>
          getDocsFromServer(query(collection(db, name), where(field, '==', id), limit(1))),
        ),
      );
      if (dependencies.some((result) => !result.empty)) {
        throw new AcademicActionError(
          target === 'course'
            ? 'الكورس مرتبط بمجموعات أو بطلبات واشتراكات. احذف المجموعات غير المرتبطة أولًا.'
            : 'المجموعة مرتبطة بطلبات أو اشتراكات طلاب، لذلك الحذف متاح للمجموعات الخالية فقط.',
        );
      }

      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.data();
        if (!current || current['adminDeleteId'] !== audit.ref.id) {
          throw new AcademicActionError('تعذر استكمال الحذف. حدّث الصفحة وجرّب مرة تانية.');
        }
        if (target === 'group' && current['currentStudents'] > 0) {
          throw new AcademicActionError('المجموعة فيها طلاب مسجلون.');
        }
        const targetName = current[target === 'course' ? 'title' : 'name'] || 'بدون اسم';
        transaction.delete(ref);
        transaction.set(audit.ref, { ...audit.data, targetName });
      });
    } finally {
      // A completed delete has no lock to release. A lost connection lets the lease expire.
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (snapshot.data()?.['adminDeleteId'] === audit.ref.id) {
          transaction.update(ref, { adminDeleteId: deleteField(), adminDeleteAt: deleteField() });
        }
      }).catch(() => undefined);
    }
  }

  private async save(
    target: AcademicTarget,
    id: string,
    name: string,
    changes: CourseChanges | GroupChanges,
  ): Promise<void> {
    const ref = doc(db, academicCollections[target], id);
    const audit = createAuditRecord(target, 'update', id, name, this.requireActor());

    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const current = snapshot.data();
      if (!current) throw new AcademicActionError('العنصر اتحذف بالفعل.');
      if ('maxStudents' in changes && changes.maxStudents < (current['currentStudents'] ?? 0)) {
        throw new AcademicActionError('السعة لازم تكون على الأقل بعدد الطلاب المسجلين.');
      }
      transaction.update(ref, { ...changes, adminAuditId: audit.ref.id });
      transaction.set(audit.ref, audit.data);
    });
  }

  private requireActor(): string {
    const actor = auth.currentUser?.uid;
    if (!actor) throw new AcademicActionError('سجّل دخولك تاني قبل تنفيذ العملية.');
    return actor;
  }
}

export function normalizeAcademicSearch(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670ـ]/g, '');
}

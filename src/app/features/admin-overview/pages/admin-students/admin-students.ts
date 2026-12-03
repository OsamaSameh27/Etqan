import { Component, computed, signal } from '@angular/core';
import { FirebaseError } from 'firebase/app';
import { collection, getDocsFromServer, query, where } from 'firebase/firestore';
import { db } from '../../../../core/firebase';
import type { Course } from '../../../../core/models/course.model';
import { hasPaidSubscription, subscriptionMonth } from '../../../../core/utils/subscription-month';
import type { Enrollment } from '../../../../core/models/enrollment.model';
import type { Group } from '../../../../core/models/group.model';
import type { User } from '../../../../core/models/user.model';

type Student = Pick<User, 'name' | 'email' | 'phone' | 'studentGrade'> & { id: string };
type StudentEnrollment = Enrollment & { id: string };
type CourseOption = { id: string; title: string };
type GroupOption = { id: string; name: string; courseId: string };

interface StudentDirectory {
  students: Student[];
  enrollments: StudentEnrollment[];
  courses: Map<string, CourseOption>;
  groups: Map<string, GroupOption>;
}

@Component({
  selector: 'app-admin-students',
  imports: [],
  templateUrl: './admin-students.html',
  styleUrl: './admin-students.scss',
})
export class AdminStudents {
  private readonly directory = signal<StudentDirectory | null>(null);

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly searchTerm = signal('');
  readonly selectedCourse = signal('');
  readonly selectedGroup = signal('');

  readonly hasFilters = computed(() =>
    Boolean(this.searchTerm().trim() || this.selectedCourse() || this.selectedGroup()),
  );

  readonly courses = computed(() =>
    [...(this.directory()?.courses.values() ?? [])].sort((a, b) =>
      a.title.localeCompare(b.title, 'ar'),
    ),
  );

  readonly groups = computed(() => {
    const course = this.selectedCourse();
    return [...(this.directory()?.groups.values() ?? [])]
      .filter((group) => !course || group.courseId === course)
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  });

  readonly rows = computed(() => {
    const directory = this.directory();
    if (!directory) return [];

    const search = this.searchTerm().trim();
    const nameSearch = this.normalizeName(search);
    const numberSearch = this.normalizePhone(search);
    const searchByPhone = numberSearch.length > 0 && /^[\d٠-٩۰-۹+ ().-]+$/.test(search);
    const courseId = this.selectedCourse();
    const groupId = this.selectedGroup();
    const byStudent = new Map<string, StudentEnrollment[]>();

    for (const enrollment of directory.enrollments) {
      if (courseId && enrollment.courseId !== courseId) continue;
      if (groupId && enrollment.groupId !== groupId) continue;

      const enrollments = byStudent.get(enrollment.studentId) ?? [];
      enrollments.push(enrollment);
      byStudent.set(enrollment.studentId, enrollments);
    }

    return directory.students.flatMap((student) => {
      const enrollments = byStudent.get(student.id) ?? [];
      if ((courseId || groupId) && enrollments.length === 0) return [];
      if (search) {
        const matches = searchByPhone
          ? this.normalizePhone(student.phone).includes(numberSearch)
          : this.normalizeName(student.name).includes(nameSearch);
        if (!matches) return [];
      }

      return [
        {
          student,
          enrollments: enrollments.map((enrollment) => ({
            id: enrollment.id,
            courseTitle:
              directory.courses.get(enrollment.courseId)?.title || enrollment.courseTitle,
            groupName: directory.groups.get(enrollment.groupId)?.name || enrollment.groupName,
          })),
        },
      ];
    });
  });

  ngOnInit(): void {
    void this.loadStudents();
  }

  async loadStudents(): Promise<void> {
    this.loading.set(true);
    this.loadError.set('');

    try {
      const [students, enrollments, courses, groups] = await Promise.all([
        getDocsFromServer(query(collection(db, 'users'), where('role', '==', 'student'))),
        getDocsFromServer(query(collection(db, 'enrollments'), where('status', '==', 'active'))),
        getDocsFromServer(collection(db, 'courses')),
        getDocsFromServer(collection(db, 'Groups')),
      ]);

      const courseOptions = new Map(
        courses.docs.map((item) => {
          const { title } = item.data() as Course;
          return [item.id, { id: item.id, title }] as const;
        }),
      );
      const groupOptions = new Map(
        groups.docs.map((item) => {
          const { name, courseId } = item.data() as Group;
          return [item.id, { id: item.id, name, courseId }] as const;
        }),
      );
      const month = subscriptionMonth();
      const activeEnrollments = enrollments.docs
        .map((item) => ({ ...(item.data() as Enrollment), id: item.id }))
        .filter((enrollment) => hasPaidSubscription(enrollment, month));

      for (const enrollment of activeEnrollments) {
        const { courseId, courseTitle, groupId, groupName } = enrollment;
        if (!courseOptions.has(courseId) && courseTitle) {
          courseOptions.set(courseId, { id: courseId, title: courseTitle });
        }
        if (!groupOptions.has(groupId) && groupName) {
          groupOptions.set(groupId, { id: groupId, name: groupName, courseId });
        }
      }

      this.directory.set({
        students: students.docs
          .map((item): Student => {
            const user = item.data() as User;
            return {
              id: item.id,
              name: user.name?.trim() || 'طالب بدون اسم',
              email: user.email ?? '',
              phone: user.phone ?? '',
              studentGrade: user.studentGrade,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
        enrollments: activeEnrollments,
        courses: courseOptions,
        groups: groupOptions,
      });
    } catch (error) {
      this.directory.set(null);
      this.loadError.set(
        error instanceof FirebaseError && error.code === 'permission-denied'
          ? 'تعذر قراءة بيانات الطلاب أو الاشتراكات. راجع صلاحيات الأدمن وقواعد Firestore المنشورة.'
          : 'تعذر تحميل بيانات الطلاب والاشتراكات. حاول مرة أخرى.',
      );
    } finally {
      this.loading.set(false);
    }
  }

  selectCourse(courseId: string): void {
    this.selectedCourse.set(courseId);
    if (this.selectedGroup() && !this.groups().some((group) => group.id === this.selectedGroup())) {
      this.selectedGroup.set('');
    }
  }

  courseTitle(courseId: string): string {
    return this.directory()?.courses.get(courseId)?.title ?? 'كورس غير متاح';
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.selectedCourse.set('');
    this.selectedGroup.set('');
  }

  private normalizeName(value: string): string {
    return value
      .toLowerCase()
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/[\u064B-\u065F\u0670ـ]/g, '');
  }

  private normalizePhone(value: string): string {
    return value
      .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) % 16))
      .replace(/\D/g, '');
  }
}

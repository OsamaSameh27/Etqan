import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '../../../core/firebase';

type Decision = 'approved' | 'changes_requested' | 'rejected_temporary' | 'rejected_permanent';
type RequestFilter = 'all' | 'pending' | 'changes_requested' | 'approved' | 'rejected';

interface TeacherJoinRequest {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  bio: string;
  experienceYears: number;
  grades: string[];
  image: string;
  status: 'pending' | 'rejected' | Decision;
  reviewReason?: string;
  reapplyDays?: number;
}

@Component({
  selector: 'app-teacher-requests',
  imports: [],
  templateUrl: './teacher-requests.html',
  styleUrl: './teacher-requests.scss',
})
export class TeacherRequests {
  readonly requests = signal<TeacherJoinRequest[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly reviewError = signal('');
  readonly reviewingId = signal<string | null>(null);
  readonly filter = signal<RequestFilter>('all');
  readonly filters: readonly { value: RequestFilter; label: string }[] = [
    { value: 'all', label: 'الكل' },
    { value: 'pending', label: 'قيد المراجعة' },
    { value: 'changes_requested', label: 'مطلوب تعديل' },
    { value: 'approved', label: 'مقبولة' },
    { value: 'rejected', label: 'مرفوضة' },
  ];
  readonly filterOptions = computed(() => {
    const requests = this.requests();
    const counts = {
      all: requests.length,
      pending: 0,
      changes_requested: 0,
      approved: 0,
      rejected: 0,
    };
    for (const { status } of requests) {
      if (status === 'pending' || status === 'changes_requested' || status === 'approved') {
        counts[status]++;
      } else if (status.startsWith('rejected')) {
        counts.rejected++;
      }
    }
    return this.filters.map((item) => ({ ...item, count: counts[item.value] }));
  });
  readonly filteredRequests = computed(() => {
    const filter = this.filter();
    const requests = this.requests();

    if (filter === 'all') return requests;

    return requests.filter((request) =>
      filter === 'rejected' ? request.status.startsWith('rejected') : request.status === filter,
    );
  });

  readonly statusLabels: Record<TeacherJoinRequest['status'], string> = {
    pending: 'قيد المراجعة',
    approved: 'مقبول',
    changes_requested: 'مطلوب تعديل',
    rejected_temporary: 'مرفوض مؤقتًا',
    rejected_permanent: 'مرفوض نهائيًا',
    rejected: 'مرفوض',
  };

  constructor() {
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const status = params.get('status');
        this.filter.set(this.filters.find((item) => item.value === status)?.value ?? 'all');
      });
  }

  ngOnInit(): void {
    void this.loadRequests();
  }

  async loadRequests(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);

    try {
      const snapshot = await getDocs(
        query(collection(db, 'teacherJoinRequests'), orderBy('createdAt', 'desc')),
      );

      this.requests.set(
        snapshot.docs.map((item) => ({
          ...(item.data() as Omit<TeacherJoinRequest, 'id'>),
          id: item.id,
        })),
      );
    } catch (error) {
      console.error('Failed to load teacher join requests:', error);
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  async reviewRequest(
    id: string,
    decision: Decision,
    reason: string,
    duration = '',
  ): Promise<void> {
    const admin = auth.currentUser;
    if (!admin || this.reviewingId()) return;

    const reviewReason = reason.trim();
    const reapplyDays = decision === 'rejected_temporary' ? Number(duration) : 0;

    if (reviewReason.length > 1000 || (decision !== 'approved' && reviewReason.length < 3)) {
      this.reviewError.set('اكتب سببًا أو ملاحظة واضحة من ٣ إلى ١٠٠٠ حرف.');
      return;
    }

    if (
      decision === 'rejected_temporary' &&
      (!Number.isInteger(reapplyDays) || reapplyDays < 1 || reapplyDays > 365)
    ) {
      this.reviewError.set('حدد مدة الرفض بعدد أيام من ١ إلى ٣٦٥.');
      return;
    }

    this.reviewingId.set(id);
    this.reviewError.set('');

    try {
      const requestRef = doc(db, 'teacherJoinRequests', id);

      const result = await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(requestRef);
        const application = snapshot.data() as Omit<TeacherJoinRequest, 'id'> | undefined;

        if (!application || application.status !== 'pending') return 'already-reviewed';

        if (decision === 'approved') {
          if (
            !application.phone ||
            !application.bio ||
            !application.image ||
            !Array.isArray(application.grades) ||
            !application.grades.length ||
            typeof application.experienceYears !== 'number'
          ) {
            return 'incomplete';
          }

          const profile = {
            name: application.name,
            subject: application.subject,
            bio: application.bio,
            experienceYears: application.experienceYears,
            grades: application.grades,
            image: application.image,
          };

          transaction.set(doc(db, 'users', id), {
            ...profile,
            email: application.email,
            phone: application.phone,
            role: 'teacher',
          });
          transaction.set(doc(db, 'publicTeacherProfiles', id), profile);
          transaction.set(doc(db, 'teacherPaymentProfiles', id), {
            teacherId: id,
            paymentPhone: application.phone,
          });
        }

        transaction.update(requestRef, {
          status: decision,
          reviewedBy: admin.uid,
          reviewedAt: serverTimestamp(),
          reviewReason,
          reapplyDays,
        });

        return 'saved';
      });

      if (result === 'incomplete') {
        this.reviewError.set('الطلب ناقص. جرّب القبول بطلب حقيقي متقدّم من فورم التسجيل.');
        return;
      }

      await this.loadRequests();

      if (result === 'already-reviewed') {
        this.reviewError.set('الطلب اتراجع بالفعل أو لم يعد متاحًا.');
      }
    } catch (error) {
      console.error('Could not review teacher application:', error);
      this.reviewError.set('تعذر حفظ القرار. راجع قواعد Firestore وحاول مرة أخرى.');
    } finally {
      this.reviewingId.set(null);
    }
  }
}

import { DatePipe } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  collection,
  getCountFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../../../core/firebase';
import type {
  EnrollmentRequest,
  EnrollmentRequestStatus,
} from '../../../core/models/enrollment-request.model';
import { hasPaidSubscription, subscriptionMonth } from '../../../core/utils/subscription-month';
import type { Enrollment } from '../../../core/models/enrollment.model';
import type { Group } from '../../../core/models/group.model';

interface DashboardMetric {
  label: string;
  icon: string;
  collectionName: string;
  filter?: readonly [field: string, value: string];
  route?: string;
  params?: { status: string };
}

@Component({
  selector: 'app-admin-overview',
  imports: [RouterLink, DatePipe],
  templateUrl: './admin-overview.html',
  styleUrl: './admin-overview.scss',
})
export class AdminOverview {
  readonly metrics: readonly DashboardMetric[] = [
    {
      label: 'الطلاب',
      icon: 'fa-user-graduate',
      collectionName: 'users',
      filter: ['role', 'student'],
      route: '/dashboard/admin/students',
    },
    {
      label: 'المدرسون',
      icon: 'fa-chalkboard-user',
      collectionName: 'users',
      filter: ['role', 'teacher'],
      route: '/dashboard/admin/teachers',
    },
    {
      label: 'الكورسات',
      icon: 'fa-book-open',
      collectionName: 'courses',
      route: '/dashboard/admin/courses',
    },
    {
      label: 'المجموعات',
      icon: 'fa-users',
      collectionName: 'Groups',
      route: '/dashboard/admin/groups',
    },
    {
      label: 'طلبات انضمام معلّقة',
      icon: 'fa-inbox',
      collectionName: 'teacherJoinRequests',
      filter: ['status', 'pending'],
      route: '/dashboard/admin/teacher-requests',
      params: { status: 'pending' },
    },
    {
      label: 'طلبات اشتراك معلّقة',
      icon: 'fa-hourglass-half',
      collectionName: 'enrollmentRequests',
      filter: ['status', 'pending'],
      route: '/dashboard/admin/enrollment-requests',
      params: { status: 'pending' },
    },
    {
      label: 'اشتراكات سارية الشهر ده',
      icon: 'fa-circle-check',
      collectionName: 'enrollments',
      filter: ['status', 'active'],
      route: '/dashboard/admin/students',
    },
    {
      label: 'طلبات اشتراك مرفوضة',
      icon: 'fa-circle-xmark',
      collectionName: 'enrollmentRequests',
      filter: ['status', 'rejected'],
      route: '/dashboard/admin/enrollment-requests',
      params: { status: 'rejected' },
    },
  ];

  readonly counts = signal<(number | null)[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal(false);
  readonly statusLabels: Record<EnrollmentRequestStatus, string> = {
    pending: 'قيد المراجعة',
    approved: 'مقبول',
    rejected: 'مرفوض',
  };
  readonly recentRequests = signal<
    | {
        id: string;
        studentName: string;
        courseTitle: string;
        status: EnrollmentRequestStatus;
        submittedAt: number | null;
      }[]
    | null
  >(null);
  private readonly groups = signal<Pick<Group, 'maxStudents' | 'currentStudents'>[] | null>(null);
  readonly occupancy = computed(() => {
    const groups = this.groups();
    if (!groups) return null;
    let capacity = 0;
    let occupied = 0;
    let full = 0;
    let measured = 0;
    for (const { maxStudents, currentStudents } of groups) {
      if (
        !Number.isFinite(maxStudents) ||
        maxStudents <= 0 ||
        currentStudents == null ||
        !Number.isFinite(currentStudents) ||
        currentStudents < 0
      )
        continue;
      capacity += maxStudents;
      occupied += currentStudents;
      if (currentStudents >= maxStudents) full++;
      measured++;
    }
    return {
      capacity,
      occupied,
      full,
      measured,
      total: groups.length,
      percent: capacity ? Math.round((occupied * 100) / capacity) : 0,
    };
  });

  ngOnInit(): void {
    void this.loadCounts();
  }

  async loadCounts(): Promise<void> {
    if (this.loading()) return;

    this.loading.set(true);
    this.loadError.set(false);

    try {
      const groups = getDocsFromServer(collection(db, 'Groups'));
      const [results, groupResult, requestResult] = await Promise.all([
        Promise.allSettled(
          this.metrics.map(async ({ collectionName, filter }) => {
            if (collectionName === 'Groups') return (await groups).size;
            const collectionRef = collection(db, collectionName);
            const source = filter
              ? query(collectionRef, where(filter[0], '==', filter[1]))
              : collectionRef;
            if (collectionName === 'enrollments') {
              const month = subscriptionMonth();
              const snapshot = await getDocsFromServer(source);
              return snapshot.docs.filter((doc) => hasPaidSubscription(doc.data() as Enrollment, month)).length;
            }
            const snapshot = await getCountFromServer(source);
            return snapshot.data().count;
          }),
        ),
        groups.then(
          (value) => value.docs.map((item) => item.data() as Group),
          () => null,
        ),
        getDocsFromServer(
          query(collection(db, 'enrollmentRequests'), orderBy('createdAt', 'desc'), limit(5)),
        )
          .then((value) =>
            value.docs.map((item) => {
              const row = item.data() as EnrollmentRequest;
              return {
                id: item.id,
                studentName: row.studentName,
                courseTitle: row.courseTitle,
                status: row.status,
                submittedAt: row.createdAt?.toMillis() ?? null,
              };
            }),
          )
          .catch(() => null),
      ]);

      this.counts.set(
        results.map((result) => (result.status === 'fulfilled' ? result.value : null)),
      );
      this.groups.set(groupResult);
      this.recentRequests.set(requestResult);
      this.loadError.set(
        results.some((result) => result.status === 'rejected') || requestResult === null,
      );
    } finally {
      this.loading.set(false);
    }
  }
}

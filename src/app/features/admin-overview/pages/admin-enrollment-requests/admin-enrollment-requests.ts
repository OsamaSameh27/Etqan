import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { collection, getDocsFromServer } from 'firebase/firestore';
import { requestSubscriptionMonth, subscriptionMonthLabel } from '../../../../core/utils/subscription-month';
import { db } from '../../../../core/firebase';
import type {
  EnrollmentRequest,
  EnrollmentRequestStatus,
} from '../../../../core/models/enrollment-request.model';
import { normalizeAcademicSearch } from '../../services/admin-academics.service';

interface RequestRow extends EnrollmentRequest {
  id: string;
  submittedAt: number | null;
  reviewTime: number | null;
  period: string;
  inferredPeriod: boolean;
  receiptLink: string | null;
}

function getReceiptLink(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

@Component({
  selector: 'app-admin-enrollment-requests',
  imports: [DatePipe],
  templateUrl: './admin-enrollment-requests.html',
  styleUrl: './admin-enrollment-requests.scss',
})
export class AdminEnrollmentRequests {
  private readonly requests = signal<RequestRow[]>([]);
  readonly statuses: Record<EnrollmentRequestStatus, string> = {
    pending: 'قيد المراجعة',
    approved: 'مقبول',
    rejected: 'مرفوض',
  };
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly search = signal('');
  readonly status = signal('');
  readonly course = signal('');
  readonly month = signal('');
  readonly monthLabel = subscriptionMonthLabel;
  readonly months = computed(() => [...new Set(this.requests().map((row) => row.period))]
    .filter(Boolean).sort().reverse());
  readonly approvedTotal = computed(() => this.rows()
    .filter((row) => row.status === 'approved')
    .reduce((sum, row) => sum + row.amount, 0));
  readonly visibleRequests = computed(() => {
    const search = normalizeAcademicSearch(this.search());
    const course = this.course();
    const month = this.month();
    return this.requests().filter(
      (row) =>
        (!course || row.courseId === course) &&
        (!month || row.period === month) &&
        (!search ||
          [row.studentName, row.studentEmail, row.teacherName, row.courseTitle, row.groupName].some(
            (value) => normalizeAcademicSearch(value ?? '').includes(search),
          )),
    );
  });
  readonly statusOptions = computed(() => {
    const requests = this.visibleRequests();
    const counts = { pending: 0, approved: 0, rejected: 0 };
    for (const row of requests) {
      if (row.status in counts) counts[row.status]++;
    }
    return [
      { value: '', label: 'كل الطلبات', count: requests.length },
      { value: 'pending', label: 'قيد المراجعة', count: counts.pending },
      { value: 'approved', label: 'مقبولة', count: counts.approved },
      { value: 'rejected', label: 'مرفوضة', count: counts.rejected },
    ];
  });
  readonly courses = computed(() => {
    const titles = new Map(this.requests().map((row) => [row.courseId, row.courseTitle]));
    return [...titles].sort(([, first], [, second]) => first.localeCompare(second, 'ar'));
  });
  readonly rows = computed(() => {
    const status = this.status();
    const requests = this.visibleRequests();
    return status ? requests.filter((row) => row.status === status) : requests;
  });

  constructor() {
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const status = params.get('status');
        this.status.set(
          status === 'pending' || status === 'approved' || status === 'rejected' ? status : '',
        );
      });
  }

  clearFilters(): void {
    this.search.set('');
    this.status.set('');
    this.course.set('');
    this.month.set('');
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);
    try {
      const result = await getDocsFromServer(collection(db, 'enrollmentRequests'));
      this.requests.set(
        result.docs
          .flatMap((snapshot) => {
            const data = snapshot.data() as EnrollmentRequest;
            const period = requestSubscriptionMonth(data);
            const makeRow = (id: string, payment: EnrollmentRequest): RequestRow => ({
              ...payment,
              id,
              period,
              inferredPeriod: !data.paymentMonth,
              submittedAt: payment.createdAt?.toMillis() ?? null,
              reviewTime: payment.reviewedAt?.toMillis() ?? null,
              receiptLink: getReceiptLink(payment.receiptUrl),
            });
            return [
              makeRow(snapshot.id, data),
              ...(data.previousReceipts ?? []).map((receipt, index) =>
                makeRow(`${snapshot.id}:receipt:${index}`, { ...data, ...receipt, status: 'rejected' }),
              ),
            ];
          })
          .sort((first, second) => (second.submittedAt ?? 0) - (first.submittedAt ?? 0)),
      );
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}

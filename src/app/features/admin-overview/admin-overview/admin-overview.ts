import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { db } from '../../../core/firebase';

interface DashboardMetric {
  label: string;
  icon: string;
  collectionName: string;
  filter?: readonly [field: string, value: string];
}

@Component({
  selector: 'app-admin-overview',
  imports: [RouterLink],
  templateUrl: './admin-overview.html',
  styleUrl: './admin-overview.scss',
})
export class AdminOverview {
  readonly metrics: readonly DashboardMetric[] = [
    { label: 'الطلاب', icon: 'fa-user-graduate', collectionName: 'users', filter: ['role', 'student'] },
    { label: 'المدرسون', icon: 'fa-chalkboard-user', collectionName: 'users', filter: ['role', 'teacher'] },
    { label: 'الكورسات', icon: 'fa-book-open', collectionName: 'courses' },
    { label: 'المجموعات', icon: 'fa-users', collectionName: 'Groups' },
    {
      label: 'طلبات قيد المراجعة',
      icon: 'fa-inbox',
      collectionName: 'teacherJoinRequests',
      filter: ['status', 'pending'],
    },
  ];

  readonly counts = signal<(number | null)[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  ngOnInit(): void {
    void this.loadCounts();
  }

  async loadCounts(): Promise<void> {
    if (this.loading()) return;

    this.loading.set(true);
    this.loadError.set(false);

    try {
      const results = await Promise.allSettled(
        this.metrics.map(async ({ collectionName, filter }) => {
          const collectionRef = collection(db, collectionName);
          const source = filter ? query(collectionRef, where(filter[0], '==', filter[1])) : collectionRef;
          const snapshot = await getCountFromServer(source);
          return snapshot.data().count;
        }),
      );

      this.counts.set(results.map((result) => result.status === 'fulfilled' ? result.value : null));
      this.loadError.set(results.some((result) => result.status === 'rejected'));
    } finally {
      this.loading.set(false);
    }
  }
}

import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { subscriptionMonthLabel } from '../../../../core/utils/subscription-month';
import {
  AssistantApi,
  attendanceStatusLabels,
  type AttendanceStatus,
  type StudentAttendanceRecord,
} from '../../../../core/services/assistant-api';

@Component({
  selector: 'app-attendance',
  imports: [FormsModule, RouterLink],
  templateUrl: './attendance.html',
  styleUrl: './attendance.scss',
})
export class Attendance {
  private readonly api = inject(AssistantApi);

  readonly statusLabels = attendanceStatusLabels;
  readonly monthLabel = subscriptionMonthLabel;
  readonly filters = [
    { value: '', label: 'كل الحصص', icon: 'fa-solid fa-list', tone: 'dashboard-stat--brown' },
    { value: 'present', label: 'حاضر', icon: 'fa-solid fa-check', tone: 'dashboard-stat--green' },
    { value: 'absent', label: 'غائب', icon: 'fa-solid fa-xmark', tone: 'dashboard-stat--red' },
    { value: 'excused', label: 'غياب بعذر', icon: 'fa-regular fa-clock', tone: 'dashboard-stat--gold' },
  ] as const;
  private readonly dateFormat = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  });
  readonly loading = signal(false);
  readonly error = signal('');
  readonly activeMonth = signal('');
  readonly groupFilter = signal('');
  readonly statusFilter = signal<AttendanceStatus | ''>('');
  private readonly records = signal<StudentAttendanceRecord[]>([]);

  month = '';
  currentMonth = '';

  readonly groups = computed(() =>
    [...new Map(this.records().map((record) => [record.groupId, record.groupName]))],
  );

  readonly groupRecords = computed(() => {
    const groupId = this.groupFilter();
    return this.records().filter((record) => !groupId || record.groupId === groupId);
  });

  readonly totals = computed(() => {
    const totals = { present: 0, absent: 0, excused: 0 };
    for (const record of this.groupRecords()) totals[record.status]++;
    return totals;
  });

  readonly visibleRecords = computed(() => {
    const status = this.statusFilter();
    return this.groupRecords().filter((record) => !status || record.status === status);
  });

  dayLabel(date: string): string {
    return this.dateFormat.format(new Date(date + 'T00:00:00Z'));
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    try {
      const result = await this.api.studentAttendance(this.month);
      this.month = result.month;
      this.currentMonth = result.currentMonth;
      this.activeMonth.set(result.month);
      this.records.set(result.records);
      if (!result.records.some((record) => record.groupId === this.groupFilter())) {
        this.groupFilter.set('');
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'تعذر تحميل سجل الحضور.');
    } finally {
      this.loading.set(false);
    }
  }
}

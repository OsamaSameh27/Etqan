import { Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  AssistantApi,
  attendanceStatusLabels,
  type AttendanceStatus,
  type AssistantGroup,
  type AttendanceHistorySession,
} from '../../../../core/services/assistant-api';
import { DashboardShell } from '../../../../layouts/dashboard-shell/dashboard-shell';

@Component({
  selector: 'app-attendance-history',
  imports: [DashboardShell, FormsModule, NgTemplateOutlet],
  templateUrl: './attendance-history.html',
})
export class AttendanceHistory {
  private readonly api = inject(AssistantApi);
  private readonly clock = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    hour: 'numeric',
    minute: '2-digit',
  });

  readonly groups = signal<AssistantGroup[]>([]);
  readonly sessions = signal<AttendanceHistorySession[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly search = signal('');
  readonly teacherView = inject(ActivatedRoute).snapshot.data['teacherView'] === true;
  readonly statusLabels = attendanceStatusLabels;
  readonly notice = signal('');

  private loadedGroupId = '';
  correction: { groupId: string; date: string; studentId: string; name: string } | null = null;
  correctionStatus: AttendanceStatus = 'present';
  correctionReason = '';

  groupId = '';
  from = '';
  to = '';
  today = '';

  readonly visibleSessions = computed(() => {
    const term = this.normalize(this.search());
    if (!term) return this.sessions();

    return this.sessions()
      .map((session) => ({
        ...session,
        students: session.students.filter((student) =>
          this.normalize(student.name).includes(term),
        ),
      }))
      .filter((session) => session.students.length);
  });

  ngOnInit(): void {
    void this.initialize();
  }

  async initialize(): Promise<void> {
    await this.run(async () => {
      const groups = this.teacherView ? (await this.api.list()).groups : await this.api.myGroups();
      this.groups.set(groups);
      this.groupId = groups[0]?.id ?? '';

      if (this.groupId) await this.fetchHistory();
    });
  }

  async load(): Promise<void> {
    if (!this.groupId || !this.from || !this.to) return;
    await this.run(() => this.fetchHistory());
  }

  beginCorrection(
    session: AttendanceHistorySession,
    student: AttendanceHistorySession['students'][number],
  ): void {
    if (!this.teacherView || !session.finalized || !student.studentId || !this.loadedGroupId) return;

    this.correction = {
      groupId: this.loadedGroupId, date: session.date, studentId: student.studentId, name: student.name,
    };
    this.correctionStatus = student.status;
    this.correctionReason = '';
  }

  async saveCorrection(): Promise<void> {
    const target = this.correction;
    const reason = this.correctionReason.trim();
    if (!target || reason.length < 3 || reason.length > 500) return;

    await this.run(async () => {
      await this.api.correctAttendance(
        target.groupId, target.date, target.studentId, this.correctionStatus, reason,
      );
      this.correction = null;
      this.groupId = target.groupId;
      this.notice.set('تم حفظ تصحيح الحضور.');
      await this.fetchHistory();
    });
  }

  timeLabel(timestamp: number | null): string {
    return timestamp === null ? '—' : this.clock.format(timestamp);
  }

  private async fetchHistory(): Promise<void> {
    const groupId = this.groupId;
    const result = await this.api.attendanceHistory(groupId, this.from, this.to, this.teacherView);
    this.loadedGroupId = groupId;
    this.from = result.from;
    this.to = result.to;
    this.today = result.today;
    this.sessions.set(result.sessions);
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.loading()) return;

    this.loading.set(true);
    this.error.set('');
    this.notice.set('');
    this.sessions.set([]);

    try {
      await action();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'تعذر تحميل سجل الحضور.');
    } finally {
      this.loading.set(false);
    }
  }

  private normalize(value: string): string {
    return value.trim().toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\u064B-\u065Fـ]/g, '')
      .replace(/\s+/g, ' ');
  }
}
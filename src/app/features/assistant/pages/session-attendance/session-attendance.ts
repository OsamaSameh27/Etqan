import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  AssistantApi,
  lessonStateLabels,
  type AssistantLesson,
  type AttendanceStudent,
} from '../../../../core/services/assistant-api';
import { DashboardShell } from '../../../../layouts/dashboard-shell/dashboard-shell';

import { Alerts } from '../../../../core/utils/alerts';

type AttendanceFilter = 'all' | 'present' | 'unmarked';

@Component({
  selector: 'app-session-attendance',
  imports: [DashboardShell, RouterLink],
  templateUrl: './session-attendance.html',
})
export class SessionAttendance {
  private readonly api = inject(AssistantApi);
  private readonly route = inject(ActivatedRoute);
  private readonly groupId = this.route.snapshot.paramMap.get('groupId') ?? '';
  private readonly date = this.route.snapshot.paramMap.get('date') ?? '';

  readonly lesson = signal<AssistantLesson | null>(null);
  readonly students = signal<AttendanceStudent[]>([]);
  readonly search = signal('');
  readonly filter = signal<AttendanceFilter>('all');
  readonly loading = signal(false);
  readonly saving = signal<string | null>(null);
  readonly finalizing = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly labels = lessonStateLabels;

  readonly visibleStudents = computed(() => {
    const term = this.normalize(this.search().trim());
    const filter = this.filter();

    return this.students().filter((student) => {
      const matchesSearch = !term ||
        this.normalize(student.name).includes(term) ||
        student.phoneLast4.includes(term);
      const matchesFilter = filter === 'all' ||
        (filter === 'present' && student.present) ||
        (filter === 'unmarked' && !student.status && !student.present);
      return matchesSearch && matchesFilter;
    });
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    if (this.loading() || this.saving()) return;
    this.loading.set(true);
    this.error.set('');

    try {
      const result = await this.api.attendanceRoster(this.groupId, this.date);
      this.lesson.set(result.lesson);
      this.students.set(result.students);
    } catch (error) {
      this.lesson.set(null);
      this.students.set([]);
      this.error.set(error instanceof Error ? error.message : 'تعذر تحميل كشف الحضور.');
    } finally {
      this.loading.set(false);
    }
  }

  async mark(student: AttendanceStudent): Promise<void> {
    if (student.present || this.loading() || this.saving() || this.finalizing() || this.lesson()?.state !== 'open') {
      return;
    }

    this.saving.set(student.enrollmentId);
    this.error.set('');
    this.notice.set('');

    try {
      await this.api.markPresent(this.groupId, this.date, student.enrollmentId);
      this.students.update((list) =>
        list.map((item) =>
          item.enrollmentId === student.enrollmentId ? { ...item, present: true, status: 'present' } : item,
        ),
      );
      this.notice.set(`تم تسجيل حضور ${student.name}.`);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'تعذر تسجيل الحضور.');
    } finally {
      this.saving.set(null);
    }
  }

  async finalize(): Promise<void> {
    if (!this.lesson()?.canFinalize || this.loading() || this.saving() || this.finalizing()) return;

    this.finalizing.set(true);
    this.error.set('');
    this.notice.set('');

    try {
      const confirmed = await Alerts.confirmAction(
        'قفل كشف الحضور',
        'أكد إن الحصة اتعملت. الطلاب المتوقع حضورهم واللي لسه متسجلوش هيتسجلوا غياب.',
        'اعتماد الحضور والغياب',
      );
      if (!confirmed) return;

      await this.api.finalizeAttendance(this.groupId, this.date);
      this.notice.set('تم اعتماد الحضور والغياب.');
      this.filter.set('all');
      await this.load();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'تعذر اعتماد الحصة.');
    } finally {
      this.finalizing.set(false);
    }
  }

  private normalize(value: string): string {
    return value
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\u064B-\u065Fـ]/g, '')
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  }
}
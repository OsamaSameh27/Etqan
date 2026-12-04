import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DashboardShell } from '../../../layouts/dashboard-shell/dashboard-shell';
import { Alerts } from '../../utils/alerts';
import { AssistantApi, type GroupCalendar, type GroupCalendarView } from '../../services/assistant-api';
import { CourseMaterials } from '../course-materials/course-materials';

@Component({
  selector: 'app-group-calendar',
  imports: [DashboardShell, FormsModule, NgTemplateOutlet, RouterLink, CourseMaterials],
  templateUrl: './group-calendar.html',
  styleUrl: './group-calendar.scss',
})
export class GroupCalendarPage {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(AssistantApi);
  readonly teacherView = this.route.snapshot.data['teacherView'] === true;
  readonly studentView = this.route.snapshot.data['studentView'] === true;
  readonly assistantView = !this.teacherView && !this.studentView;
  private readonly view: GroupCalendarView = this.teacherView ? 'teacher' : this.studentView ? 'student' : 'assistant';
  readonly groupId = this.route.snapshot.paramMap.get('groupId') ?? '';
  readonly backRoute = this.studentView ? '/dashboard/student/my-courses' : `/dashboard/${this.view}/groups`;

  readonly calendar = signal<GroupCalendar | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly cancellingDate = signal('');
  month = '';

  private readonly dayFormat = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  });
  private readonly monthFormat = new Intl.DateTimeFormat('ar-EG', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(month = this.month): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    try {
      const result = await this.api.groupCalendar(this.groupId, month, this.view);
      this.month = result.month;
      this.calendar.set(result);
    } catch (error) {
      this.calendar.set(null);
      this.error.set(error instanceof Error ? error.message : 'تعذر تحميل مواعيد المجموعة.');
    } finally {
      this.loading.set(false);
    }
  }

  async cancel(date: string): Promise<void> {
    if (this.cancellingDate() || this.loading() || !this.teacherView) return;
    this.cancellingDate.set(date);
    try {
      const confirmed = await Alerts.confirmAction(
        'إلغاء الحصة؟',
        `حصة ${this.dayLabel(date)} هتظهر للطلاب والأسيستنت كحصة ملغاة، وهيتقفل تسجيل الحضور ليها.`,
        'إلغاء الحصة',
      );
      if (!confirmed) return;
      await this.api.cancelLesson(this.groupId, date);
      await this.load(this.calendar()?.month ?? this.month);
    } catch (error) {
      Alerts.error('تعذر إلغاء الحصة', error instanceof Error ? error.message : 'حاول مرة تانية.');
    } finally {
      this.cancellingDate.set('');
    }
  }

  moveMonth(offset: number): void {
    const month = this.calendar()?.month;
    if (!month || this.loading() || this.cancellingDate()) return;

    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + offset);
    if (date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) return;
    this.month = date.toISOString().slice(0, 7);
    void this.load();
  }

  dayLabel(date: string): string {
    return this.dayFormat.format(new Date(date + 'T00:00:00Z'));
  }

  monthLabel(month: string): string {
    return this.monthFormat.format(new Date(month + '-01T00:00:00Z'));
  }
}

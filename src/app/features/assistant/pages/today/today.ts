import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AssistantApi,
  lessonStateLabels,
  type AssistantLesson,
} from '../../../../core/services/assistant-api';
import { DashboardShell } from '../../../../layouts/dashboard-shell/dashboard-shell';

@Component({
  selector: 'app-assistant-today',
  imports: [DashboardShell, RouterLink],
  templateUrl: './today.html',
})
export class AssistantToday {
  private readonly api = inject(AssistantApi);

  readonly date = signal('');
  readonly lessons = signal<AssistantLesson[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly labels = lessonStateLabels;

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    try {
      const data = await this.api.today();
      this.date.set(data.date);
      this.lessons.set(data.lessons);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'تعذر تحميل الحصص.');
    } finally {
      this.loading.set(false);
    }
  }
}
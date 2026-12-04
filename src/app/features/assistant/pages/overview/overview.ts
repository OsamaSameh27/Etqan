import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AssistantApi, type AssistantGroup } from '../../../../core/services/assistant-api';
import { DashboardShell } from '../../../../layouts/dashboard-shell/dashboard-shell';
import { CourseMaterials } from '../../../../core/shared/course-materials/course-materials';

@Component({
  selector: 'app-assistant-overview',
  imports: [DashboardShell, RouterLink, CourseMaterials],
  templateUrl: './overview.html',
})
export class AssistantOverview {
  private readonly api = inject(AssistantApi);
  readonly groups = signal<AssistantGroup[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  async ngOnInit(): Promise<void> {
    try {
      this.groups.set(await this.api.myGroups());
    } catch {
      this.error.set('تعذر تحميل مجموعاتك.');
    } finally {
      this.loading.set(false);
    }
  }
}

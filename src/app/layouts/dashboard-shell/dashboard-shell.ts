import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { UserService } from '../../core/services/user-service';
import { Alerts } from '../../core/utils/alerts';
import { AuthServices } from '../../features/auth/services/auth.services';

type DashboardArea = 'admin' | 'teacher' | 'student' | 'assistant';

const overview = { path: '', label: 'نظرة عامة', icon: 'fa-table-cells-large' };
const requests = { path: 'requests', label: 'طلبات الاشتراك', icon: 'fa-clipboard-list' };
const profile = { path: 'profile', label: 'الملف الشخصي', icon: 'fa-user' };

const dashboardNavigation = {
  admin: {
    label: 'إدارة المنصة',
    links: [
      overview,
      { path: 'teachers', label: 'إدارة المدرسين', icon: 'fa-chalkboard-user' },
      { path: 'students', label: 'الطلاب والاشتراكات', icon: 'fa-user-graduate' },
      { path: 'courses', label: 'الكورسات', icon: 'fa-book-open' },
      { path: 'groups', label: 'المجموعات', icon: 'fa-users' },
      { path: 'enrollment-requests', label: 'طلبات الاشتراك والمدفوعات', icon: 'fa-clipboard-list' },
      { path: 'teacher-requests', label: 'طلبات الانضمام', icon: 'fa-user-check' },
      { path: 'audit-log', label: 'سجل العمليات', icon: 'fa-clock-rotate-left' },
    ],
  },
  teacher: {
    label: 'لوحة المدرّس',
    links: [
      overview,
      { path: 'your-courses', label: 'دوراتي', icon: 'fa-book-open' },
      { path: 'groups', label: 'المجموعات', icon: 'fa-users' },
      { path: 'assistants', label: 'الأسيستنت', icon: 'fa-user-plus' },
      { path: 'attendance-history', label: 'سجل الحضور', icon: 'fa-clock-rotate-left' },
      requests,
      profile,
    ],
  },
  student: {
    label: 'لوحة الطالب',
    links: [
      overview,
      { path: 'my-courses', label: 'دوراتي', icon: 'fa-book-open' },
      { path: 'attendance', label: 'الحضور والغياب', icon: 'fa-clipboard-check' },
      requests,
      profile,
    ],
  },
  assistant: {
    label: 'لوحة الأسيستنت',
    links: [
      { path: '', label: 'حصص اليوم', icon: 'fa-calendar-day' },
      { path: 'groups', label: 'مجموعاتي', icon: 'fa-users' },
      { path: 'attendance-history', label: 'سجل الحضور', icon: 'fa-clock-rotate-left' },
    ],
  },
};

@Component({
  selector: 'app-dashboard-shell',
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './dashboard-shell.html',
  styleUrls: ['./dashboard-shell.scss', './dashboard-pages.scss'],
  encapsulation: ViewEncapsulation.None,
  host: { '(window:resize)': 'closeMenuOnDesktop()' },
})
export class DashboardShell {
  private readonly authService = inject(AuthServices);
  private readonly router = inject(Router);
  private readonly mobileDrawer = viewChild<ElementRef<HTMLDialogElement>>('mobileDrawer');

  readonly area = input.required<DashboardArea>();
  readonly home = computed(() => '/dashboard/' + this.area());
  readonly navigation = computed(() => dashboardNavigation[this.area()]);
  readonly user = inject(UserService).user;
  readonly menuOpen = signal(false);
  readonly signingOut = signal(false);
  readonly logoutError = signal(false);

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());
  }

  openMenu(): void {
    const drawer = this.mobileDrawer()?.nativeElement;
    if (!drawer || drawer.open) return;

    drawer.showModal();
    this.menuOpen.set(true);
  }

  closeMenu(): void {
    const drawer = this.mobileDrawer()?.nativeElement;
    if (drawer?.open) drawer.close();
    this.menuOpen.set(false);
  }

  closeOnBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closeMenu();
  }

  closeMenuOnDesktop(): void {
    if (this.menuOpen() && window.matchMedia('(min-width: 768px)').matches) this.closeMenu();
  }

  async logout(): Promise<void> {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.logoutError.set(false);

    try {
      const area = this.area();
      await this.authService.logout();
      if (area !== 'admin') Alerts.success('تم تسجيل الخروج', 'تم تسجيل خروجك بنجاح.');
      await this.router.navigate([area === 'student' ? '/' : '/login'], { replaceUrl: true });
    } catch {
      this.logoutError.set(true);
    } finally {
      this.signingOut.set(false);
    }
  }
}

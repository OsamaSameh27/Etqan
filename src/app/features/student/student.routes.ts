import { Routes } from '@angular/router';
import { authGuard } from '../../core/Guards/auth-guard-guard';
import { roleGuard } from '../../core/Guards/role-guard';

export const studentRoutes: Routes = [
  {
    path: '',
    title: 'لوحة تحكم الطالب | إتقان',
    canActivate: [authGuard, roleGuard('student')],
    loadComponent: () => import('./pages/stdashboard/stdashboard').then((m) => m.Stdashboard),
    children: [
      {
        path: '',
        title: 'لوحة تحكم الطالب | إتقان',
        loadComponent: () => import('./pages/overview/overview').then((m) => m.StudentOverview),
      },
      {
        path: 'my-courses',
        title: 'دوراتي | إتقان',
        loadComponent: () => import('./pages/my-courses/my-courses').then((m) => m.MyCourses),
      },
      {
        path: 'groups/:groupId/calendar',
        title: 'جدول الحصص | إتقان',
        data: { studentView: true },
        loadComponent: () =>
          import('../../core/shared/group-calendar/group-calendar').then((m) => m.GroupCalendarPage),
      },
      {
        path: 'enroll/:courseId/:groupId',
        title: 'إتمام الاشتراك | إتقان',
        loadComponent: () =>
          import('./pages/enrollment-checkout/enrollment-checkout').then(
            (m) => m.EnrollmentCheckout,
          ),
      },
      {
        path: 'attendance',
        title: 'الحضور والغياب | إتقان',
        loadComponent: () =>
          import('./pages/attendance/attendance').then((m) => m.Attendance),
      },
      {
        path: 'requests',
        title: 'طلبات الاشتراك | إتقان',
        loadComponent: () =>
          import('./pages/enrollment-requests/enrollment-requests').then(
            (m) => m.EnrollmentRequests,
          ),
      },
        {
        path: 'profile',
        title: 'الملف الشخصي | إتقان',
        loadComponent: () => import('./pages/profile/profile').then((m) => m.Profile),
      },
    ],
  },
];

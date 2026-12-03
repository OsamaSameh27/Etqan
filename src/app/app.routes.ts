import { Routes } from '@angular/router';
import { roleGuard } from './core/Guards/role-guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./layouts/main-layout/main-layout').then((m) => m.MainLayout),

    children: [
      {
        path: '',
        loadChildren: () =>
          import('./features/landing/landing.routes').then((m) => m.landingRoutes),
      },
    ],
  },

  {
    path: '',
    loadComponent: () => import('./layouts/auth-layout/auth-layout').then((m) => m.AuthLayout),

    children: [
      {
        path: '',
        loadChildren: () => import('./features/auth/auth.routes').then((m) => m.authRoutes),
      },
    ],
  },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./layouts/dashboard-layout/dashboard-layout').then((m) => m.DashboardLayout),

    children: [
      {
        path: 'student',
        loadChildren: () =>
          import('./features/student/student.routes').then((m) => m.studentRoutes),
      },
      {
        path: 'teacher',
        loadChildren: () =>
          import('./features/teacher/teacher.routes').then((m) => m.teacherRoutes),
      },
      {
        path: 'assistant',
        canActivate: [roleGuard('assistant')],
        canActivateChild: [roleGuard('assistant')],
        children: [
          {
            path: '',
            pathMatch: 'full',
            title: 'حصص اليوم | إتقان',
            loadComponent: () =>
              import('./features/assistant/pages/today/today').then((m) => m.AssistantToday),
          },
          {
            path: 'groups',
            title: 'مجموعاتي | إتقان',
            loadComponent: () =>
              import('./features/assistant/pages/overview/overview').then(
                (m) => m.AssistantOverview,
              ),
          },
          {
            path: 'groups/:groupId/calendar',
            title: 'مواعيد حصص المجموعة | إتقان',
            loadComponent: () =>
              import('./core/shared/group-calendar/group-calendar').then((m) => m.GroupCalendarPage),
          },
          {
            path: 'attendance/:groupId/:date',
            title: 'تسجيل حضور الحصة | إتقان',
            loadComponent: () =>
              import('./features/assistant/pages/session-attendance/session-attendance').then(
                (m) => m.SessionAttendance,
              ),
          },
          {
            path: 'attendance-history',
            title: 'سجل الحضور | إتقان',
            loadComponent: () =>
              import('./features/assistant/pages/attendance-history/attendance-history').then(
                (m) => m.AttendanceHistory,
              ),
          },
        ],
      },
      {
        path: 'admin',
        canActivateChild: [roleGuard('admin')],
        loadComponent: () =>
          import('./features/admin-overview/components/admin-layout/admin-layout').then(
            (m) => m.AdminLayout,
          ),
        children: [
          {
            path: '',
            pathMatch: 'full',
            title: 'لوحة الإدارة | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/admin-overview/admin-overview').then(
                (m) => m.AdminOverview,
              ),
          },
          {
            path: 'teachers',
            title: 'إدارة المدرسين | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/pages/admin-teachers/admin-teachers').then(
                (m) => m.AdminTeachers,
              ),
          },
          {
            path: 'students',
            title: 'الطلاب والاشتراكات | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/pages/admin-students/admin-students').then(
                (m) => m.AdminStudents,
              ),
          },
          {
            path: 'courses',
            title: 'الكورسات | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/pages/admin-courses/admin-courses').then(
                (m) => m.AdminCourses,
              ),
          },
          {
            path: 'groups',
            title: 'المجموعات | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/pages/admin-groups/admin-groups').then(
                (m) => m.AdminGroups,
              ),
          },
          {
            path: 'enrollment-requests',
            title: 'طلبات الاشتراك | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/pages/admin-enrollment-requests/admin-enrollment-requests').then(
                (m) => m.AdminEnrollmentRequests,
              ),
          },
          {
            path: 'audit-log',
            title: 'سجل العمليات | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/pages/admin-audit-log/admin-audit-log').then(
                (m) => m.AdminAuditLog,
              ),
          },
          {
            path: 'teacher-requests',
            title: 'طلبات انضمام المدرسين | سنتر إتقان',
            loadComponent: () =>
              import('./features/admin-overview/teacher-requests/teacher-requests').then(
                (m) => m.TeacherRequests,
              ),
          },
        ],
      },
    ],
  },

  {
    path: '**',
    title: 'الصفحة غير موجودة | إتقان',
    loadComponent: () => import('./core/shared/not-found/not-found').then((m) => m.NotFound),
  },
];

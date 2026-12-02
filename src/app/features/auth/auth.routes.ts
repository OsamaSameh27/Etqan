import { Routes } from '@angular/router';
import { guestGuard } from '../../core/Guards/guest-guard';
import { authGuard } from '../../core/Guards/auth-guard-guard';

export const authRoutes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'تسجيل الدخول | إتقان',
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    title: 'إنشاء حساب | إتقان',
    loadComponent: () => import('./pages/register/register').then((m) => m.Register),
  },
  {
    path: 'teacher-application/submit',
    title: 'تقديم طلب انضمام | سنتر إتقان',
    canActivate: [authGuard],
    data: { retryTeacherApplication: true },
    loadComponent: () => import('./pages/register/register').then((m) => m.Register),
  },
  {
    path: 'teacher-application',
    title: 'متابعة طلب الانضمام | سنتر إتقان',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/teacher-application/teacher-application').then((m) => m.TeacherApplication),
  },

  {
    path: 'forgot-password',
    title: 'استعادة كلمة المرور | إتقان',
    loadComponent: () =>
      import('./pages/forgot-password/forgot-password').then((m) => m.ForgotPassword),
  },
];

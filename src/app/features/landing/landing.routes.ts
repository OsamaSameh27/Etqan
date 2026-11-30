import { Routes } from '@angular/router';

export const landingRoutes: Routes = [
  {
    path: '',
    title: 'سنتر إتقان | كورسات المرحلة الثانوية',
    loadComponent: () => import('./pages/landing-page/landing-page').then((m) => m.LandingPage),
  },
  {
    path: 'course-details/:id',
    title: 'تفاصيل الكورس | سنتر إتقان',
    loadComponent: () =>
      import('./components/course-details/course-details').then((m) => m.CourseDetails),
  },
  {
    path: 'all-courses',
    title: 'جميع الكورسات | سنتر إتقان',
    loadComponent: () => import('./pages/all-courses/all-courses').then((m) => m.AllCourses),
  },
  {
    path: 'all-teachers',
    title: 'كل المدرسين | سنتر إتقان',
    loadComponent: () => import('./pages/all-teachers/all-teachers').then((m) => m.AllTeachers),
  },
];

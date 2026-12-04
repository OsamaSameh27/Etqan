export interface User {
  name: string;
  email: string;
  phone: string;
  guardianPhone?: string;
  studentGrade?: string;
  studentTrack?: 'علمي' | 'أدبي';
  role: 'student' | 'teacher' | 'admin' | 'assistant';
  image?: string;
  hiddenEnrollmentIds?: string[];

  // Teacher data
  subject?: string;
  bio?: string;
  experienceYears?: number;
  grades?: string[];
}

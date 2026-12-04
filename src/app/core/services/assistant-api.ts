import { Injectable, inject } from '@angular/core';
import { AuthServices } from '../../features/auth/services/auth.services';
import { BACKEND_BASE_URL } from './backend-url';

export interface AssistantGroup {
  id: string;
  name: string;
  courseId: string;
}

export interface AssistantAccount {
  uid: string;
  name: string;
  email: string;
  groupIds: string[];
}
export type AttendanceStatus = 'present' | 'absent' | 'excused';

export const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: 'حاضر',
  absent: 'غائب',
  excused: 'غياب بعذر',
};

export interface StudentAttendanceRecord {
  id: string;
  groupId: string;
  groupName: string;
  date: string;
  time: string;
  status: AttendanceStatus;
  corrected: boolean;
}

export interface StudentAttendanceResult {
  month: string;
  currentMonth: string;
  records: StudentAttendanceRecord[];
}

export type GroupCalendarView = 'teacher' | 'assistant' | 'student' | 'preview';

export interface GroupCalendar {
  month: string;
  today: string;
  name: string;
  schedule: string;
  time: string;
  firstDate: string | null;
  courseId: string;
  canViewMaterials?: boolean;
  location: string;
  lessons: {
    date: string;
    time: string;
    finalized: boolean;
    cancelled: boolean;
    canCancel: boolean;
    canOpenAttendance: boolean;
  }[];
}

export interface AssistantLesson {
  groupId: string;
  date: string;
  name: string;
  time: string;
  opensAt: string;
  closesAt: string;
  state: 'upcoming' | 'open' | 'closed';
  finalized?: boolean;
  cancelled?: boolean;
  canFinalize: boolean;
}

export interface AttendanceStudent {
  enrollmentId: string;
  name: string;
  phoneLast4: string;
  present: boolean;
  status: AttendanceStatus | null;
}

export const lessonStateLabels: Record<AssistantLesson['state'], string> = {
  upcoming: 'لسه هيفتح',
  open: 'التسجيل مفتوح',
  closed: 'التسجيل اتقفل',
};

export interface AttendanceHistorySession {
  date: string;
  time: string;
  finalized: boolean;
  cancelled: boolean;
  students: {
    name: string;
    studentId?: string;
    status: AttendanceStatus;
    correctionReason: string | null;
    correctedAt: number | null;
    recordedAt: number | null;
    recordedBy: string;
  }[];
}

export interface AttendanceHistoryResult {
  from: string;
  to: string;
  today: string;
  sessions: AttendanceHistorySession[];
}

@Injectable({ providedIn: 'root' })
export class AssistantApi {
  private readonly auth = inject(AuthServices);
  private readonly baseUrl = BACKEND_BASE_URL + '/assistants';

  list() {
    return this.request<{ groups: AssistantGroup[]; assistants: AssistantAccount[] }>('');
  }

  invite(body: { name: string; email: string; groupIds: string[] }) {
    return this.request<{ uid: string; email: string }>('', 'POST', body);
  }

  updateGroups(uid: string, groupIds: string[]) {
    return this.request(`/${encodeURIComponent(uid)}/groups`, 'PUT', { groupIds });
  }

  myGroups() {
    return this.request<AssistantGroup[]>('/me/groups');
  }

  today() {
    return this.request<{ date: string; lessons: AssistantLesson[] }>('/me/today');
  }

  attendanceRoster(groupId: string, date: string) {
    return this.request<{ lesson: AssistantLesson; students: AttendanceStudent[] }>(
      `/me/attendance/${encodeURIComponent(groupId)}/${encodeURIComponent(date)}`,
    );
  }

  markPresent(groupId: string, date: string, enrollmentId: string) {
    return this.request<{ present: boolean }>(
      `/me/attendance/${encodeURIComponent(groupId)}/${encodeURIComponent(date)}/${encodeURIComponent(enrollmentId)}`,
      'PUT',
    );
  }

  attendanceHistory(groupId: string, from?: string, to?: string, teacherView = false) {
    const params = new URLSearchParams();
    if (teacherView) params.set('view', 'teacher');
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const query = params.toString();

    return this.request<AttendanceHistoryResult>(
      `/me/attendance-history/${encodeURIComponent(groupId)}${query ? `?${query}` : ''}`,
    );
  }

  finalizeAttendance(groupId: string, date: string) {
    return this.request<{ finalized: boolean }>(
      '/me/attendance/' + encodeURIComponent(groupId) + '/' + encodeURIComponent(date) + '/finalize',
      'POST', { held: true },
    );
  }

  correctAttendance(groupId: string, date: string, studentId: string, status: AttendanceStatus, reason: string) {
    const target = [groupId, date, studentId].map(encodeURIComponent).join('/');
    return this.request<{ status: AttendanceStatus }>(
      '/teacher/attendance/' + target, 'PUT', { status, reason },
    );
  }

  studentAttendance(month?: string) {
    const query = month ? '?month=' + encodeURIComponent(month) : '';
    return this.request<StudentAttendanceResult>('/student/me/attendance' + query);
  }

  groupCalendar(groupId: string, month: string, view: GroupCalendarView) {
    const params = new URLSearchParams();
    if (month) params.set('month', month);
    params.set('view', view);
    const query = params.toString();
    return this.request<GroupCalendar>(
      '/groups/' + encodeURIComponent(groupId) + '/calendar' + (query ? '?' + query : ''),
    );
  }

  cancelLesson(groupId: string, date: string) {
    const target = [groupId, date].map(encodeURIComponent);
    return this.request<{ cancelled: boolean }>(
      `/teacher/groups/${target[0]}/lessons/${target[1]}/cancel`, 'POST',
    );
  }

  private async request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const user = await this.auth.getCurrentUser();
    if (!user) throw new Error('سجّل الدخول أولًا.');

    const response = await fetch(this.baseUrl + path, {
      method,
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(typeof result?.message === 'string' ? result.message : 'تعذر تنفيذ الطلب.');
    }
    return result as T;
  }
}

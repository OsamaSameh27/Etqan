import { CourseMaterials } from '../../../../core/shared/course-materials/course-materials';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Unsubscribe } from 'firebase/firestore';

import { Enrollment } from '../../../../core/models/enrollment.model';
import { Group } from '../../../../core/models/group.model';
import { hasPaidSubscription, lastPaidSubscriptionMonth, subscriptionMonth, subscriptionMonthLabel } from '../../../../core/utils/subscription-month';
import { getGroupScheduleParts } from '../../../../core/utils/group-schedule';
import { AuthServices } from '../../../auth/services/auth.services';
import { EnrollmentService } from '../../services/enrollment.service';
import { Alerts } from '../../../../core/utils/alerts';
import { arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { db } from '../../../../core/firebase';

@Component({
  selector: 'app-my-courses',
  imports: [CourseMaterials, RouterLink],
  templateUrl: './my-courses.html',
  styleUrl: './my-courses.scss',
})
export class MyCourses {
  private authService = inject(AuthServices);
  private enrollmentService = inject(EnrollmentService);
  private cdr = inject(ChangeDetectorRef);
  private unsubscribeEnrollments?: Unsubscribe;

  enrollments: Enrollment[] = [];
  groups: Record<string, Group> = {};
  hiddenEnrollmentIds: string[] = [];
  isLoading = true;
  loadFailed = false;

  ngOnInit(): void {
    void this.loadCourses();
  }

  ngOnDestroy(): void {
    this.unsubscribeEnrollments?.();
  }

  async loadCourses() {
    this.unsubscribeEnrollments?.();
    this.isLoading = true;
    this.loadFailed = false;

    const firebaseUser = await this.authService.getCurrentUser();
    if (!firebaseUser) {
      this.isLoading = false;
      this.loadFailed = true;
      return;
    }

    const profile = await this.authService.getUserData(firebaseUser.uid);
    this.hiddenEnrollmentIds = profile?.hiddenEnrollmentIds ?? [];

    this.unsubscribeEnrollments = this.enrollmentService.listenToStudentEnrollments(
      firebaseUser.uid,
      (enrollments) => {
        this.enrollments = enrollments;
        this.isLoading = false;
        void this.loadGroups(this.visibleEnrollments);
        this.cdr.detectChanges();
      },
      (error) => {
        console.error('Error loading student courses:', error);
        this.isLoading = false;
        this.loadFailed = true;
        this.cdr.detectChanges();
      },
    );
  }

  get activeCount() {
    return this.visibleEnrollments.filter((enrollment) => this.isActive(enrollment)).length;
  }

  get visibleEnrollments() {
    return this.enrollments.filter((enrollment) =>
      !this.hiddenEnrollmentIds.includes(enrollment.id ?? `${enrollment.studentId}_${enrollment.courseId}`),
    );
  }

  isActive(enrollment: Enrollment) {
    return hasPaidSubscription(enrollment);
  }

  lastPaidMonth(enrollment: Enrollment) {
    return subscriptionMonthLabel(lastPaidSubscriptionMonth(enrollment));
  }

  needsRenewal(enrollment: Enrollment) {
    return !this.isActive(enrollment) && lastPaidSubscriptionMonth(enrollment) <= subscriptionMonth();
  }

  scheduleDays(enrollment: Enrollment) {
    const group = this.groups[enrollment.groupId];
    return group ? getGroupScheduleParts(group).days : 'الموعد غير متاح';
  }

  scheduleTime(enrollment: Enrollment) {
    const group = this.groups[enrollment.groupId];
    return group ? getGroupScheduleParts(group).time : 'تواصل مع المدرس';
  }

  async removeExpiredEnrollment(enrollment: Enrollment): Promise<void> {
    if (!this.needsRenewal(enrollment)) return;
    const confirmed = await Alerts.confirmAction(
      'إزالة الكورس من دوراتي؟',
      'هيختفي الكورس من قائمتك، لكن سجل اشتراكك ومدفوعاتك هيفضل محفوظًا.',
      'إزالة الكورس',
    );
    if (!confirmed) return;

    try {
      const user = await this.authService.getCurrentUser();
      if (!user) throw new Error('سجّل الدخول مرة أخرى.');
      const enrollmentId = enrollment.id ?? `${user.uid}_${enrollment.courseId}`;
      await updateDoc(doc(db, 'users', user.uid), {
        hiddenEnrollmentIds: arrayUnion(enrollmentId),
      });
      this.hiddenEnrollmentIds = [...new Set([...this.hiddenEnrollmentIds, enrollmentId])];
      this.cdr.detectChanges();
      Alerts.success('تمت إزالة الكورس', 'يمكنك تجديد الاشتراك من صفحة الكورسات في أي وقت.');
    } catch (error) {
      Alerts.error('تعذر إزالة الكورس', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  }

  private async loadGroups(enrollments: Enrollment[]) {
    try {
      this.groups = await this.enrollmentService.getEnrollmentGroups(
        enrollments.map((enrollment) => enrollment.groupId),
      );
      this.cdr.detectChanges();
    } catch (error) {
      console.error('Error loading enrolled groups:', error);
    }
  }
}

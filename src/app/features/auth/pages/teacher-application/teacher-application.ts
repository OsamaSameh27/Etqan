import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { doc, getDoc, Timestamp } from 'firebase/firestore';
import { db } from '../../../../core/firebase';
import { AuthServices } from '../../services/auth.services';
import { UserService } from '../../../../core/services/user-service';

type ApplicationState =
  | 'loading'
  | 'missing'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'error'
  | 'changes_requested'
  | 'rejected_temporary'
  | 'rejected_permanent';

@Component({
  selector: 'app-teacher-application',
  imports: [RouterLink],
  templateUrl: './teacher-application.html',
  styleUrl: './teacher-application.scss',
})
export class TeacherApplication {
  private readonly authService = inject(AuthServices);
  private readonly router = inject(Router);

  readonly state = signal<ApplicationState>('loading');

  private readonly userService = inject(UserService);

  readonly reviewReason = signal('');
  readonly reapplyAt = signal<Date | null>(null);

  readonly today = signal(Date.now());

  ngOnInit(): void {
    void this.loadApplication();
  }

  async loadApplication(): Promise<void> {
    this.state.set('loading');
    this.today.set(Date.now());

    try {
      const user = await this.authService.getCurrentUser();

      if (!user) {
        await this.router.navigate(['/login'], { replaceUrl: true });
        return;
      }

      const profile = await this.authService.getUserData(user.uid);
      if (profile) {
        this.userService.user.set(profile);
        await this.router.navigate(['/dashboard', profile.role], { replaceUrl: true });
        return;
      }

      const request = await getDoc(doc(db, 'teacherJoinRequests', user.uid));

      if (!request.exists()) {
        this.state.set('missing');
        return;
      }

      const data = request.data();
      const status = data['status'];
      const reason = data['reviewReason'];
      const reviewedAt = data['reviewedAt'];
      const days = data['reapplyDays'];

      this.reviewReason.set(typeof reason === 'string' ? reason : '');
      this.reapplyAt.set(
        status === 'rejected_temporary' &&
          reviewedAt instanceof Timestamp &&
          typeof days === 'number'
          ? new Date(reviewedAt.toMillis() + days * 86_400_000)
          : null,
      );

      this.state.set(
        status === 'pending' ||
          status === 'approved' ||
          status === 'rejected' ||
          status === 'changes_requested' ||
          status === 'rejected_temporary' ||
          status === 'rejected_permanent'
          ? status
          : 'error',
      );
    } catch (error) {
      console.error('Could not load teacher application:', error);
      this.state.set('error');
    }
  }

  async logout(): Promise<void> {
    try {
      await this.authService.logout();
      await this.router.navigate(['/login'], { replaceUrl: true });
    } catch {
      this.state.set('error');
    }
  }
}

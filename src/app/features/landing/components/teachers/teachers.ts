import { ChangeDetectorRef, Component, inject, input, signal } from '@angular/core';
import { TeachersService } from '../../../teacher/services/teachers-service';
import { RouterLink } from '@angular/router';
import { PublicTeacherProfile } from '../../../../core/models/public-teacher-profile.model';

@Component({
  selector: 'app-teachers',
  imports: [RouterLink],
  templateUrl: './teachers.html',
  styleUrl: './teachers.scss',
})
export class Teachers {
  private teachersService = inject(TeachersService);
  private cdr = inject(ChangeDetectorRef);
  readonly showAll = input(false);
  readonly teachers = signal<PublicTeacherProfile[]>([]);
  isLoading = true;
  loadError = false;

  ngOnInit(): void {
    void this.loadTeachers();
  }

  async loadTeachers(): Promise<void> {
    this.isLoading = true;
    this.loadError = false;

    try {
      const teachers = await this.teachersService.getTeachers();

      if (this.showAll()) {
        this.teachers.set(teachers.sort((a, b) => a.name.localeCompare(b.name, 'ar')));
      } else {
        const available = [...teachers];
        const selected: PublicTeacherProfile[] = [];

        while (selected.length < 5 && available.length > 0) {
          const index = Math.floor(Math.random() * available.length);
          selected.push(...available.splice(index, 1));
        }

        this.teachers.set(selected);
      }
    } catch (error) {
      console.error('Error loading landing teachers:', error);
      this.loadError = true;
    } finally {
      this.isLoading = false;
      this.cdr.detectChanges();
    }
  }
}

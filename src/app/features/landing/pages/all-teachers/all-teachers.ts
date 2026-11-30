import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PublicTeacherProfile } from '../../../../core/models/public-teacher-profile.model';
import { TeachersService } from '../../../teacher/services/teachers-service';

@Component({
  selector: 'app-all-teachers',
  imports: [RouterLink],
  templateUrl: './all-teachers.html',
  styleUrl: './all-teachers.scss',
})
export class AllTeachers {
  private readonly teachersService = inject(TeachersService);
  private readonly teachers = signal<PublicTeacherProfile[]>([]);

  readonly isLoading = signal(true);
  readonly loadError = signal(false);
  readonly searchTerm = signal('');
  readonly selectedSubject = signal('');
  readonly selectedGrade = signal('');

  readonly subjects = computed(() =>
    this.uniqueOptions(this.teachers().map((teacher) => teacher.subject ?? '')),
  );

  readonly grades = computed(() =>
    this.uniqueOptions(this.teachers().flatMap((teacher) => teacher.grades ?? [])),
  );

  readonly hasFilters = computed(() =>
    Boolean(this.searchTerm().trim() || this.selectedSubject() || this.selectedGrade()),
  );

  readonly results = computed(() => {
    const search = this.normalize(this.searchTerm());
    const subject = this.selectedSubject();
    const grade = this.selectedGrade();

    return this.teachers().filter((teacher) =>
      (!search || this.normalize(`${teacher.name} ${teacher.subject ?? ''}`).includes(search)) &&
      (!subject || teacher.subject?.trim() === subject) &&
      (!grade || teacher.grades?.some((value) => value.trim() === grade)),
    );
  });

  ngOnInit(): void {
    void this.loadTeachers();
  }

  async loadTeachers(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set(false);

    try {
      const teachers = await this.teachersService.getTeachers();
      this.teachers.set(teachers.sort((a, b) => a.name.localeCompare(b.name, 'ar')));
    } catch {
      this.loadError.set(true);
    } finally {
      this.isLoading.set(false);
    }
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.selectedSubject.set('');
    this.selectedGrade.set('');
  }

  private uniqueOptions(values: string[]): string[] {
    return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'ar'));
  }

  private normalize(value: string): string {
    return value
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\u064B-\u065F\u0670ـ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { collection, getDocsFromServer, query, where } from 'firebase/firestore';
import { db } from '../../../../core/firebase';
import { User } from '../../../../core/models/user.model';

type AdminTeacher = Pick<User, 'name' | 'subject' | 'phone' | 'email' | 'image' | 'grades'> & {
  id: string;
};

@Component({
  selector: 'app-admin-teachers',
  imports: [RouterLink],
  templateUrl: './admin-teachers.html',
  styleUrl: './admin-teachers.scss',
})
export class AdminTeachers {
  private readonly teachers = signal<AdminTeacher[]>([]);

  readonly loading = signal(false);
  readonly loadError = signal(false);
  readonly searchTerm = signal('');
  readonly selectedSubject = signal('');
  readonly hasFilters = computed(() => Boolean(this.searchTerm().trim() || this.selectedSubject()));

  readonly subjects = computed(() =>
    [...new Set(this.teachers().flatMap(({ subject }) => (subject ? [subject] : [])))].sort(
      (a, b) => a.localeCompare(b, 'ar'),
    ),
  );

  readonly filteredTeachers = computed(() => {
    const name = this.normalize(this.searchTerm());
    const subject = this.selectedSubject();

    return this.teachers().filter(
      (teacher) =>
        (!name || this.normalize(teacher.name).includes(name)) &&
        (!subject || teacher.subject === subject),
    );
  });

  ngOnInit(): void {
    void this.loadTeachers();
  }

  async loadTeachers(): Promise<void> {
    if (this.loading()) return;

    this.loading.set(true);
    this.loadError.set(false);

    try {
      const teachersQuery = query(collection(db, 'users'), where('role', '==', 'teacher'));
      const snapshot = await getDocsFromServer(teachersQuery);
      const teachers = snapshot.docs.map((item): AdminTeacher => {
        const user = item.data() as User;

        return {
          id: item.id,
          name: user.name?.trim() || 'مدرس بدون اسم',
          subject: user.subject?.trim(),
          email: user.email,
          phone: user.phone,
          image: user.image,
          grades: Array.isArray(user.grades) ? user.grades : [],
        };
      });

      this.teachers.set(teachers.sort((a, b) => a.name.localeCompare(b.name, 'ar')));
    } catch {
      this.teachers.set([]);
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.selectedSubject.set('');
  }

  private normalize(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/[\u064B-\u065F\u0670ـ]/g, '')
      .replace(/\s+/g, ' ');
  }
}

import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Course } from '../../../../core/models/course.model';
import { Alerts } from '../../../../core/utils/alerts';
import { RouterLink } from '@angular/router';
import {
  AcademicActionError,
  AdminAcademicsService,
  normalizeAcademicSearch,
} from '../../services/admin-academics.service';
import type { AdminAcademicData } from '../../services/admin-academics.service';

@Component({
  selector: 'app-admin-courses',
  imports: [RouterLink, FormsModule],
  templateUrl: './admin-courses.html',
  styleUrl: './admin-courses.scss',
})
export class AdminCourses {
  private readonly academics = inject(AdminAcademicsService);
  private readonly injector = inject(Injector);
  private readonly editStart = viewChild<ElementRef<HTMLInputElement>>('editStart');
  private readonly data = signal<AdminAcademicData | null>(null);

  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly activeAction = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly actionError = signal('');
  draft = { title: '', description: '', price: 0 };
  readonly search = signal('');
  readonly teacher = signal('');
  readonly subject = signal('');
  readonly hasFilters = computed(() =>
    Boolean(this.search().trim() || this.teacher() || this.subject()),
  );
  readonly teachers = computed(() => this.data()?.teachers ?? []);
  readonly subjects = computed(() =>
    [
      ...new Set(
        (this.data()?.courses ?? [])
          .map((course) => course.subject?.trim())
          .filter((subject): subject is string => Boolean(subject)),
      ),
    ].sort((a, b) => a.localeCompare(b, 'ar')),
  );

  readonly rows = computed(() => {
    const data = this.data();
    if (!data) return [];

    const text = normalizeAcademicSearch(this.search());
    const teacher = this.teacher();
    const subject = this.subject();
    const names = new Map(data.teachers.map((item) => [item.id, item.name]));
    const groupCounts = new Map<string, number>();
    for (const group of data.groups) {
      groupCounts.set(group.courseId, (groupCounts.get(group.courseId) ?? 0) + 1);
    }

    return data.courses
      .filter(
        (course) =>
          (!text || normalizeAcademicSearch(course.title ?? '').includes(text)) &&
          (!teacher || course.teacherId === teacher) &&
          (!subject || course.subject?.trim() === subject),
      )
      .map((course) => ({
        course,
        teacherName: names.get(course.teacherId) ?? 'غير متاح',
        groupCount: groupCounts.get(course.id) ?? 0,
      }));
  });

  ngOnInit(): void {
    void this.loadCourses();
  }

  async loadCourses(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);
    try {
      this.data.set(await this.academics.load());
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  edit(item: Course & { id: string }): void {
    this.draft = {
      title: item.title ?? '',
      description: item.description ?? '',
      price: item.price ?? 0,
    };
    this.actionError.set('');
    this.editingId.set(item.id);
    afterNextRender(() => this.editStart()?.nativeElement.focus(), { injector: this.injector });
  }

  async save(): Promise<void> {
    const id = this.editingId();
    if (!id || this.activeAction()) return;
    this.activeAction.set(true);
    this.actionError.set('');
    try {
      await this.academics.updateCourse(id, this.draft);
      this.editingId.set(null);
      await this.loadCourses();
      Alerts.success('تم الحفظ', 'تم تحديث بيانات الكورس.');
    } catch (error) {
      this.actionError.set(
        error instanceof AcademicActionError
          ? error.message
          : 'تعذر الحفظ. راجع الصلاحيات أو جرّب مرة تانية.',
      );
    } finally {
      this.activeAction.set(false);
    }
  }

  async remove(item: Course & { id: string }): Promise<void> {
    if (this.activeAction()) return;
    this.activeAction.set(true);
    try {
      const confirmed = await Alerts.confirm('حذف الكورس', `هل تريد حذف «${item.title}»؟`);
      if (!confirmed) return;
      await this.academics.remove('course', item.id);
      this.editingId.set(null);
      await this.loadCourses();
      Alerts.success('تم الحذف', 'تم حذف الكورس.');
    } catch (error) {
      Alerts.error(
        'تعذر الحذف',
        error instanceof AcademicActionError ? error.message : 'راجع الصلاحيات أو جرّب مرة تانية.',
      );
    } finally {
      this.activeAction.set(false);
    }
  }

  clearFilters(): void {
    this.search.set('');
    this.teacher.set('');
    this.subject.set('');
  }
}

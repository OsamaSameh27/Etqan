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
import type { Group } from '../../../../core/models/group.model';
import { Alerts } from '../../../../core/utils/alerts';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { getGroupScheduleParts } from '../../../../core/utils/group-schedule';
import {
  AcademicActionError,
  AdminAcademicsService,
  normalizeAcademicSearch,
} from '../../services/admin-academics.service';
import type { AdminAcademicData } from '../../services/admin-academics.service';

@Component({
  selector: 'app-admin-groups',
  imports: [FormsModule],
  templateUrl: './admin-groups.html',
  styleUrl: './admin-groups.scss',
})
export class AdminGroups {
  private readonly academics = inject(AdminAcademicsService);
  private readonly injector = inject(Injector);
  private readonly editStart = viewChild<ElementRef<HTMLInputElement>>('editStart');
  private readonly route = inject(ActivatedRoute);
  private readonly data = signal<AdminAcademicData | null>(null);

  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly activeAction = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly actionError = signal('');
  draft = { name: '', location: '', schedule: '', time: '', maxStudents: 1 };
  readonly search = signal('');
  readonly teacher = signal('');
  readonly course = signal('');
  readonly hasFilters = computed(() =>
    Boolean(this.search().trim() || this.teacher() || this.course()),
  );
  readonly teachers = computed(() => this.data()?.teachers ?? []);
  readonly courses = computed(() => this.data()?.courses ?? []);

  readonly rows = computed(() => {
    const data = this.data();
    if (!data) return [];

    const text = normalizeAcademicSearch(this.search());
    const teacher = this.teacher();
    const course = this.course();
    const names = new Map(data.teachers.map((item) => [item.id, item.name]));
    const titles = new Map(data.courses.map((item) => [item.id, item.title]));

    return data.groups
      .filter(
        (group) =>
          (!text || normalizeAcademicSearch(group.name ?? '').includes(text)) &&
          (!teacher || group.teacherId === teacher) &&
          (!course || group.courseId === course),
      )
      .map((group) => ({
        group,
        teacherName: names.get(group.teacherId) ?? 'غير متاح',
        courseTitle: titles.get(group.courseId) ?? 'كورس غير متاح',
        schedule: getGroupScheduleParts({ schedule: group.schedule ?? '', time: group.time }),
        full:
          typeof group.currentStudents === 'number' &&
          group.maxStudents > 0 &&
          group.currentStudents >= group.maxStudents,
      }));
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const courseId = params.get('course') ?? '';
      const data = this.data();
      this.course.set(
        !data || data.courses.some((course) => course.id === courseId) ? courseId : '',
      );
    });
  }

  ngOnInit(): void {
    void this.loadGroups();
  }

  async loadGroups(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);
    try {
      const data = await this.academics.load();
      this.data.set(data);
      if (this.course() && !data.courses.some((course) => course.id === this.course())) {
        this.course.set('');
      }
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  edit(item: Group & { id: string }): void {
    const schedule = getGroupScheduleParts({ schedule: item.schedule ?? '', time: item.time });
    this.draft = {
      name: item.name ?? '',
      location: item.location ?? '',
      schedule: schedule.days,
      time: schedule.time === 'يحدد مع المدرس' ? '' : schedule.time,
      maxStudents: item.maxStudents ?? 1,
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
      await this.academics.updateGroup(id, this.draft);
      this.editingId.set(null);
      await this.loadGroups();
      Alerts.success('تم الحفظ', 'تم تحديث بيانات المجموعة.');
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

  async remove(item: Group & { id: string }): Promise<void> {
    if (this.activeAction()) return;
    this.activeAction.set(true);
    try {
      const confirmed = await Alerts.confirm('حذف المجموعة', `هل تريد حذف «${item.name}»؟`);
      if (!confirmed) return;
      await this.academics.remove('group', item.id);
      this.editingId.set(null);
      await this.loadGroups();
      Alerts.success('تم الحذف', 'تم حذف المجموعة.');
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
    this.course.set('');
  }
}

import { Component, ElementRef, OnDestroy, inject, input, signal, viewChild } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { AuthServices } from '../../../features/auth/services/auth.services';
import { BACKEND_BASE_URL } from '../../services/backend-url';
import { Alerts } from '../../utils/alerts';

interface Material {
  id: string;
  title: string;
  createdAt: number | null;
  scope: 'course' | 'group';
}

@Component({
  selector: 'app-course-materials',
  templateUrl: './course-materials.html',
  styleUrl: './course-materials.scss',
})
export class CourseMaterials implements OnDestroy {
  readonly courseId = input.required<string>();
  readonly teacher = input(false);
  readonly assistant = input(false);
  readonly groupId = input('');
  private readonly auth = inject(AuthServices);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private controller?: AbortController;
  private objectUrl = '';
  readonly files = signal<Material[]>([]);
  readonly busy = signal(false);
  readonly deletingId = signal<string | null>(null);
  readonly pendingDelete = signal<Material | null>(null);
  readonly deleteError = signal('');
  readonly error = signal('');
  readonly preview = signal<SafeResourceUrl | null>(null);
  readonly title = signal('');
  readonly dates = new Intl.DateTimeFormat('ar-EG', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Cairo',
  });

  private async request(path: string, signal: AbortSignal, method = 'GET') {
    const user = await this.auth.getCurrentUser();
    if (!user) throw new Error('سجّل الدخول أولًا.');
    const groupQuery = this.assistant() && this.groupId()
      ? '?groupId=' + encodeURIComponent(this.groupId())
      : '';
    const response = await fetch(BACKEND_BASE_URL + '/courses/' + encodeURIComponent(this.courseId()) + '/materials' + path + groupQuery, {
      method,
      headers: { Authorization: 'Bearer ' + await user.getIdToken() }, signal, cache: 'no-store',
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      throw new Error(problem?.message || 'تعذر تحميل ملفات الكورس.');
    }
    return response;
  }

  private async run(action: (signal: AbortSignal) => Promise<void>) {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.busy.set(true);
    this.error.set('');
    try { await action(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) this.error.set(error instanceof Error ? error.message : 'تعذر تحميل الملف.');
    } finally {
      if (this.controller === controller) this.busy.set(false);
    }
  }

  show() {
    this.dialog().nativeElement.showModal();
    this.files.set([]);
    void this.run(async (signal) => {
      const files: Material[] = await (await this.request('', signal)).json();
      if (!signal.aborted) this.files.set(files);
    });
  }

  read(file: Material, download: boolean) {
    void this.run(async (signal) => {
      const bytes = await (await this.request('/' + encodeURIComponent(file.id), signal)).blob();
      if (signal.aborted) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (download) {
        const link = document.createElement('a');
        link.href = url;
        link.download = file.title + '.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } else {
        this.clearPreview();
        this.objectUrl = url;
        this.title.set(file.title);
        this.preview.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
      }
    });
  }

  askDelete(file: Material) {
    if (!this.teacher() || this.busy() || this.deletingId()) return;
    this.deleteError.set('');
    this.pendingDelete.set(file);
  }

  cancelDelete() {
    if (this.deletingId()) return;
    this.pendingDelete.set(null);
    this.deleteError.set('');
  }

  onDialogCancel(event: Event) {
    if (this.deletingId()) event.preventDefault();
  }

  async confirmDelete() {
    const file = this.pendingDelete();
    if (!file || this.deletingId()) return;

    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.deletingId.set(file.id);
    this.busy.set(true);
    this.deleteError.set('');
    try {
      await this.request('/' + encodeURIComponent(file.id), controller.signal, 'DELETE');
      this.files.update((items) => items.filter((item) => item.id !== file.id));
      this.pendingDelete.set(null);
    } catch (error) {
      if (!controller.signal.aborted) {
        this.deleteError.set(error instanceof Error ? error.message : 'تعذر حذف الملف. حاول مرة أخرى.');
      }
    } finally {
      if (this.controller === controller) {
        this.controller = undefined;
        this.busy.set(false);
      }
      this.deletingId.set(null);
    }
  }
  clearPreview() {
    this.preview.set(null);
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = '';
  }

  reset() {
    this.controller?.abort();
    this.pendingDelete.set(null);
    this.deleteError.set('');
    this.clearPreview();
  }

  ngOnDestroy() { this.reset(); }
}

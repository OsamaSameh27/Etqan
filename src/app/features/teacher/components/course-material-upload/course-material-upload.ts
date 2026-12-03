import { Component, ElementRef, HostListener, inject, input, signal, viewChild } from '@angular/core';
import { AuthServices } from '../../../auth/services/auth.services';
import { Addgroupservice } from '../../services/addgroupservice';
import { BACKEND_BASE_URL } from '../../../../core/services/backend-url';

@Component({
  selector: 'app-course-material-upload',
  templateUrl: './course-material-upload.html',
  styleUrl: './course-material-upload.scss',
})
export class CourseMaterialUpload {
  readonly courseId = input.required<string>();
  private readonly auth = inject(AuthServices);
  private readonly groupService = inject(Addgroupservice);

  readonly open = signal(false);
  readonly saving = signal(false);
  readonly loadingGroups = signal(false);
  readonly groupsError = signal(false);
  readonly groups = signal<{ id: string; name: string }[]>([]);
  readonly error = signal('');
  readonly success = signal('');
  readonly scope = signal<'course' | 'group'>('course');

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('progressDialog');
  readonly percent = signal(0);
  readonly cancelling = signal(false);
  readonly cancelError = signal('');
  private active: { id: string; xhr: XMLHttpRequest; token: string; cancelled: boolean } | null = null;

  @HostListener('window:beforeunload', ['$event'])
  protectUpload(event: BeforeUnloadEvent) {
    if (this.saving() || this.cancelling()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  private get endpoint() {
    return BACKEND_BASE_URL + '/courses/' + encodeURIComponent(this.courseId()) + '/materials';
  }

  async cancelUpload() {
    const task = this.active;
    if (!task || this.cancelling() || this.percent() === 100) return;
    this.cancelError.set('');
    this.cancelling.set(true);
    try {
      if (task.token) {
        const response = await fetch(this.endpoint + '/' + task.id + '/cancel', {
          method: 'POST', headers: { Authorization: 'Bearer ' + task.token },
        });
        if (!response.ok) throw new Error();
        if ((await response.json()).status === 'ready') return;
      }
      task.cancelled = true;
      task.xhr.abort();
      this.success.set('تم إلغاء الرفع.');
      this.error.set('');
      if (!task.token) this.finish(task);
    } catch {
      this.cancelError.set('تعذر تأكيد الإلغاء. حاول مرة تانية.');
    } finally {
      this.cancelling.set(false);
      if (!this.active) this.dialog().nativeElement.close();
    }
  }

  private finish(task: NonNullable<CourseMaterialUpload['active']>) {
    if (this.active !== task) return;
    this.active = null;
    this.saving.set(false);
    if (!this.cancelling()) this.dialog().nativeElement.close();
  }

  async show() {
    this.open.set(true);
    this.scope.set('course');
    this.error.set('');
    this.success.set('');
    await this.loadGroups();
  }

  async loadGroups() {
    if (this.loadingGroups()) return;
    this.loadingGroups.set(true);
    this.groupsError.set(false);
    try {
      const result = await this.groupService.getCourseGroups(this.courseId());
      this.groups.set(result.docs.map((doc) => ({
        id: doc.id,
        name: String(doc.get('name') ?? 'مجموعة'),
      })));
    } catch {
      this.groups.set([]);
      this.groupsError.set(true);
    } finally {
      this.loadingGroups.set(false);
    }
  }

  async submit(event: SubmitEvent, form: HTMLFormElement) {
    event.preventDefault();
    if (this.saving() || !form.reportValidity()) return;
    this.error.set('');

    const data = new FormData(form);
    const title = String(data.get('title') ?? '').trim();
    const file = data.get('file');

    if (!title) {
      this.error.set('اكتب عنوان الملف.');
      return;
    }
    if (!(file instanceof File) || !file.size || file.size > 25 * 1024 * 1024) {
      this.error.set('اختار ملف PDF حجمه لحد ٢٥ ميجابايت.');
      return;
    }
    if (this.scope() === 'group' && !data.get('groupId')) {
      this.error.set('اختار المجموعة اللي هتشوف الملف.');
      return;
    }

    data.set('title', title);
    this.error.set('');
    this.success.set('');
    this.cancelError.set('');
    this.percent.set(0);
    const task = { id: crypto.randomUUID(), xhr: new XMLHttpRequest(), token: '', cancelled: false };
    this.active = task;
    this.saving.set(true);
    this.dialog().nativeElement.showModal();
    try {
      const user = await this.auth.getCurrentUser();
      if (!user) throw new Error('سجّل الدخول أولًا.');
      const token = await user.getIdToken();
      if (task.cancelled) return;
      task.token = token;
      const xhr = task.xhr;
      await new Promise<void>((resolve, reject) => {
        xhr.open('POST', this.endpoint + '?uploadId=' + task.id);
        xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        xhr.responseType = 'json';
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            this.percent.set(Math.min(99, Math.floor(100 * event.loaded / event.total)));
          }
        };
        xhr.upload.onload = () => this.percent.set(99);
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(xhr.status === 413 ? 'الملف أكبر من الحجم المسموح.' :
            xhr.response?.message || 'تعذر رفع الملف.'));
        };
        xhr.onerror = () => reject(new Error('تعذر الاتصال بالخادم.'));
        xhr.onabort = () => reject(new Error('تم إلغاء الرفع.'));
        xhr.send(data);
      });
      this.percent.set(100);
      this.success.set(`تم رفع «${title}».`);
      await new Promise<void>((resolve) => setTimeout(resolve, 450));
      this.open.set(false);
    } catch (error) {
      if (!task.cancelled) this.error.set(error instanceof Error ? error.message : 'تعذر رفع الملف.');
    } finally {
      this.finish(task);
    }
  }
}

import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AssistantApi,
  type AssistantAccount,
  type AssistantGroup,
} from '../../../../../core/services/assistant-api';
import { AuthServices } from '../../../../auth/services/auth.services';

@Component({
  selector: 'app-assistants',
  imports: [FormsModule],
  templateUrl: './assistants.html',
  styleUrl: './assistants.scss',
})

export class Assistants {
  private readonly api = inject(AssistantApi);
  private readonly auth = inject(AuthServices);

  readonly groups = signal<AssistantGroup[]>([]);
  readonly assistants = signal<AssistantAccount[]>([]);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly error = signal('');

  name = '';
  email = '';
  selectedGroupIds: string[] = [];
  editing: AssistantAccount | null = null;

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    void this.run(() => this.load());
  }

  edit(assistant: AssistantAccount): void {
    this.editing = assistant;
    this.selectedGroupIds = this.groups()
      .filter((group) => assistant.groupIds.includes(group.id))
      .map((group) => group.id);
  }

  reset(): void {
    this.editing = null;
    this.name = '';
    this.email = '';
    this.selectedGroupIds = [];
  }

  toggleGroup(id: string, checked: boolean): void {
    this.selectedGroupIds = checked
      ? [...new Set([...this.selectedGroupIds, id])]
      : this.selectedGroupIds.filter((groupId) => groupId !== id);
  }

  async save(): Promise<void> {
    await this.run(async () => {
      if (this.editing) {
        await this.api.updateGroups(this.editing.uid, this.selectedGroupIds);
        this.message.set('تم حفظ المجموعات المعيّنة.');
      } else {
        const { email } = await this.api.invite({
          name: this.name.trim(),
          email: this.email.trim(),
          groupIds: this.selectedGroupIds,
        });

        try {
          await this.auth.sendPasswordResetLink(email);
          this.message.set('تم تجهيز الحساب وإرسال رسالة تعيين كلمة المرور.');
        } catch {
          this.error.set(
            'الحساب اتجهّز، لكن تعذر إرسال الرسالة. جرّب زر إعادة إرسال الرسالة.',
          );
        }
      }

      this.reset();

      try {
        await this.load();
      } catch {
        const detail = 'تعذر تحديث قائمة الحسابات. اضغط تحديث للمحاولة مرة تانية.';
        this.error.update((current) => [current, detail].filter(Boolean).join(' '));
      }
    });
  }

  resend(assistant: AssistantAccount): void {
    void this.run(async () => {
      await this.auth.sendPasswordResetLink(assistant.email);
      this.message.set('تم إرسال رسالة تعيين كلمة المرور.');
    });
  }

  private async load(): Promise<void> {
    const data = await this.api.list();
    this.groups.set(data.groups);
    this.assistants.set(data.assistants);
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;

    this.busy.set(true);
    this.message.set('');
    this.error.set('');

    try {
      await action();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'تعذر تنفيذ الطلب.');
    } finally {
      this.busy.set(false);
    }
  }
}
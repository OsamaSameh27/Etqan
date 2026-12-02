import { DatePipe } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { collection, getDocsFromServer, orderBy, query, where } from 'firebase/firestore';
import type { Timestamp } from 'firebase/firestore';
import { db } from '../../../../core/firebase';
import { normalizeAcademicSearch } from '../../services/admin-academics.service';
import {
  academicAuditLabels,
  auditActionLabels,
  auditCollection,
} from '../../services/admin-audit';
import type { AdminAuditEntry } from '../../services/admin-audit';

@Component({
  selector: 'app-admin-audit-log',
  imports: [DatePipe],
  templateUrl: './admin-audit-log.html',
  styleUrl: './admin-audit-log.scss',
})
export class AdminAuditLog {
  private readonly entries = signal<AdminAuditEntry[]>([]);
  private readonly admins = signal(new Map<string, string>());
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly search = signal('');
  readonly action = signal('');
  readonly actionLabels = auditActionLabels;
  readonly targetLabels = academicAuditLabels;
  readonly rows = computed(() => {
    const search = normalizeAcademicSearch(this.search());
    const action = this.action();
    const admins = this.admins();
    return this.entries()
      .map((entry) => ({
        ...entry,
        actorName: admins.get(entry.actorId) || entry.actorId,
      }))
      .filter(
        (entry) =>
          (!action || entry.action === action) &&
          (!search ||
            [entry.targetName, entry.actorName, entry.targetId].some((value) =>
              normalizeAcademicSearch(value).includes(search),
            )),
      );
  });

  ngOnInit(): void {
    void this.load();
  }

  clearFilters(): void {
    this.search.set('');
    this.action.set('');
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);
    try {
      const [entries, admins] = await Promise.all([
        getDocsFromServer(query(auditCollection, orderBy('createdAt', 'desc'))),
        getDocsFromServer(query(collection(db, 'users'), where('role', '==', 'admin'))),
      ]);
      this.admins.set(new Map(admins.docs.map((entry) => [entry.id, entry.get('name') as string])));
      this.entries.set(
        entries.docs.map((entry) => {
          const data = entry.data() as Omit<AdminAuditEntry, 'id' | 'createdAt'> & {
            createdAt: Timestamp;
          };
          return { ...data, id: entry.id, createdAt: data.createdAt?.toMillis() ?? null };
        }),
      );
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}

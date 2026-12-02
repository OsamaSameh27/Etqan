import { collection, doc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../core/firebase';

export const auditCollection = collection(db, 'adminAuditLog');
export const academicAuditLabels = { course: 'كورس', group: 'مجموعة' };
export const auditActionLabels = { update: 'تعديل', delete: 'حذف' };

export interface AdminAuditEntry {
  id: string;
  action: keyof typeof auditActionLabels;
  target: keyof typeof academicAuditLabels;
  targetId: string;
  targetName: string;
  actorId: string;
  createdAt: number | null;
}

export function createAuditRecord(
  target: AdminAuditEntry['target'],
  action: AdminAuditEntry['action'],
  targetId: string,
  targetName: string,
  actorId: string,
) {
  return {
    ref: doc(auditCollection),
    data: { target, action, targetId, targetName, actorId, createdAt: serverTimestamp() },
  };
}

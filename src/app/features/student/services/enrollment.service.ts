import { Service } from '@angular/core';
import { arrayRemove, collection, doc, getDoc, increment, onSnapshot, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';

import { db } from '../../../core/firebase';
import {
  EnrollmentRequest,
  EnrollmentRequestStatus,
} from '../../../core/models/enrollment-request.model';
import { Enrollment } from '../../../core/models/enrollment.model';
import { Group } from '../../../core/models/group.model';
import { requestSubscriptionMonth } from '../../../core/utils/subscription-month';

export class EnrollmentRequestConflictError extends Error {
  constructor(readonly requestStatus: Extract<EnrollmentRequestStatus, 'pending' | 'approved'>) {
    super(`Enrollment request is already ${requestStatus}`);
    this.name = 'EnrollmentRequestConflictError';
  }
}

@Service()
export class EnrollmentService {
  private requestsCollection = collection(db, 'enrollmentRequests');
  private enrollmentsCollection = collection(db, 'enrollments');

  async getStudentCourseEnrollment(studentId: string, courseId: string) {
    const snapshot = await getDoc(doc(this.enrollmentsCollection, `${studentId}_${courseId}`));
    return snapshot.exists() ? { id: snapshot.id, ...(snapshot.data() as Enrollment) } : null;
  }

  async getStudentCourseRequest(studentId: string, courseId: string, paymentMonth: string) {
    const baseId = `${studentId}_${courseId}`;
    const [monthly, legacy] = await Promise.all([
      getDoc(doc(this.requestsCollection, `${baseId}_${paymentMonth}`)),
      getDoc(doc(this.requestsCollection, baseId)),
    ]);

    if (monthly.exists()) {
      return { id: monthly.id, ...(monthly.data({ serverTimestamps: 'estimate' }) as EnrollmentRequest) };
    }
    if (!legacy.exists()) return null;

    const request = legacy.data() as EnrollmentRequest;
    return request.status === 'pending' && requestSubscriptionMonth(request) === paymentMonth
      ? { id: legacy.id, ...request }
      : null;
  }

  async createEnrollmentRequest(request: EnrollmentRequest & { paymentMonth: string }) {
    const requestId = `${request.studentId}_${request.courseId}_${request.paymentMonth}`;
    const requestRef = doc(db, 'enrollmentRequests', requestId);
    const userRef = doc(db, 'users', request.studentId);

    await runTransaction(db, async (transaction) => {
      const [currentRequest, userSnapshot] = await Promise.all([
        transaction.get(requestRef),
        transaction.get(userRef),
      ]);

      const previous = currentRequest.data() as EnrollmentRequest | undefined;
      if (previous?.status === 'pending' || previous?.status === 'approved') {
        throw new EnrollmentRequestConflictError(previous.status);
      }

      const next = { ...request, createdAt: serverTimestamp() };
      if (previous) {
        if (!previous.reviewedAt || previous.rejectionReason === undefined) {
          throw new Error('Rejected payment is missing its review.');
        }
        transaction.set(requestRef, {
          ...next,
          previousReceipts: [
            ...(previous.previousReceipts ?? []),
            {
              amount: previous.amount,
              paymentMethod: previous.paymentMethod,
              receiptUrl: previous.receiptUrl,
              receiptPublicId: previous.receiptPublicId,
              createdAt: previous.createdAt,
              reviewedAt: previous.reviewedAt,
              rejectionReason: previous.rejectionReason,
            },
          ],
        });
      } else {
        transaction.set(requestRef, next);
      }
      if (!currentRequest.exists()) {
        const courseRef = doc(db, 'courses', request.courseId);
        transaction.update(courseRef, { requestCount: increment(1) });
      }
      if (userSnapshot.exists()) {
        transaction.update(userRef, {
          hiddenEnrollmentIds: arrayRemove(`${request.studentId}_${request.courseId}`),
        });
      }
    });

    return requestId;
  }

  listenToStudentRequests(
    studentId: string,
    onRequestsChanged: (requests: EnrollmentRequest[]) => void,
    onError: (error: Error) => void,
  ) {
    const studentRequestsQuery = query(
      this.requestsCollection,
      where('studentId', '==', studentId),
    );

    return onSnapshot(
      studentRequestsQuery,
      (snapshot) => {
        const requests = snapshot.docs
          .map((requestDocument) => ({
            id: requestDocument.id,
            ...(requestDocument.data({ serverTimestamps: 'estimate' }) as EnrollmentRequest),
          }))
          .sort((first, second) => second.createdAt.toMillis() - first.createdAt.toMillis());

        onRequestsChanged(requests);
      },
      onError,
    );
  }

  listenToStudentEnrollments(
    studentId: string,
    onEnrollmentsChanged: (enrollments: Enrollment[]) => void,
    onError: (error: Error) => void,
  ) {
    const studentEnrollmentsQuery = query(
      this.enrollmentsCollection,
      where('studentId', '==', studentId),
    );

    return onSnapshot(
      studentEnrollmentsQuery,
      (snapshot) => {
        const enrollments = snapshot.docs
          .map((enrollmentDocument) => ({
            id: enrollmentDocument.id,
            ...(enrollmentDocument.data({ serverTimestamps: 'estimate' }) as Enrollment),
          }))
          .sort((first, second) => second.joinedAt.toMillis() - first.joinedAt.toMillis());

        onEnrollmentsChanged(enrollments);
      },
      onError,
    );
  }

  async getEnrollmentGroups(groupIds: string[]) {
    const uniqueGroupIds = [...new Set(groupIds.filter(Boolean))];
    const snapshots = await Promise.all(
      uniqueGroupIds.map((groupId) => getDoc(doc(db, 'Groups', groupId))),
    );

    return Object.fromEntries(
      snapshots
        .filter((snapshot) => snapshot.exists())
        .map((snapshot) => [
          snapshot.id,
          { id: snapshot.id, ...(snapshot.data() as Group) },
        ]),
    ) as Record<string, Group>;
  }

}

import type { Enrollment } from '../models/enrollment.model';
import type { EnrollmentRequest } from '../models/enrollment-request.model';

const cairoMonth = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
});
const arabicMonth = new Intl.DateTimeFormat('ar-EG', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'long',
});

export function subscriptionMonth(date = new Date()): string {
  const parts = cairoMonth.formatToParts(date);
  return `${parts.find((part) => part.type === 'year')!.value}-${parts.find((part) => part.type === 'month')!.value}`;
}

export function subscriptionMonthLabel(month: string): string {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ? arabicMonth.format(new Date(`${month}-01T00:00:00Z`))
    : 'غير محدد';
}

export function requestSubscriptionMonth(request: EnrollmentRequest): string {
  return request.paymentMonth ?? (request.createdAt ? subscriptionMonth(request.createdAt.toDate()) : '');
}

export function hasPaidSubscription(enrollment: Enrollment, month = subscriptionMonth()): boolean {
  return enrollment.paidMonths && Object.keys(enrollment.paidMonths).length > 0
    ? enrollment.paidMonths[month] === true
    : !!enrollment.joinedAt && subscriptionMonth(enrollment.joinedAt.toDate()) === month;
}

export function lastPaidSubscriptionMonth(enrollment: Enrollment): string {
  return enrollment.paidMonths && Object.keys(enrollment.paidMonths).length > 0
    ? Object.keys(enrollment.paidMonths).sort().at(-1) ?? ''
    : enrollment.joinedAt ? subscriptionMonth(enrollment.joinedAt.toDate()) : '';
}

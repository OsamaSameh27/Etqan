const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const dayNames: Record<string, string> = {
  Sat: 'السبت',
  Sun: 'الاحد',
  Mon: 'الاثنين',
  Tue: 'الثلاثاء',
  Wed: 'الاربعاء',
  Thu: 'الخميس',
  Fri: 'الجمعة',
};

export function cairoClock(now = new Date()) {
  const part = Object.fromEntries(
    formatter.formatToParts(now).map(({ type, value }) => [type, value]),
  );

  return {
    date: `${part.year}-${part.month}-${part.day}`,
    weekday: dayNames[part.weekday],
    minute: Number(part.hour) * 60 + Number(part.minute),
  };
}

function formatTime(minute: number): string {
  const hour = String(Math.floor(minute / 60)).padStart(2, '0');
  const rest = String(minute % 60).padStart(2, '0');
  return `${hour}:${rest}`;
}

function normalizeSchedule(value: unknown): string {
  return String(value ?? '').replace(/[أإآ]/g, 'ا').replace(/[\u064B-\u065Fـ]/g, '');
}

export function groupFirstLessonDate(group: Record<string, unknown>): string | null {
  return firstLessonDate(String(group.startMonth ?? '').trim(), normalizeSchedule(group.schedule));
}

function firstLessonDate(month: string, schedule: string): string | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const weekdays = ['الاحد', 'الاثنين', 'الثلاثاء', 'الاربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const first = schedule.match(/الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعة|السبت/)?.[0];
  if (!first) return null;

  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCDate(1 + (weekdays.indexOf(first) - date.getUTCDay() + 7) % 7);
  return date.toISOString().slice(0, 10);
}

export function scheduledLesson(
  groupId: string,
  group: Record<string, unknown>,
  clock: ReturnType<typeof cairoClock>,
) {
  const schedule = normalizeSchedule(group.schedule);

  if (!schedule.includes(clock.weekday)) return null;
  const month = String(group.startMonth ?? '').trim();
  if (month) {
    const first = groupFirstLessonDate(group);
    if (!first || clock.date < first) return null;
  }

  const rawTime =
    String(group.time ?? '').trim() ||
    schedule.match(/(?:الساعة|الساعه)\s+(\d{2}:\d{2})/)?.[1] ||
    '';

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime)) return null;

  const [hours, minutes] = rawTime.split(':').map(Number);
  const start = hours * 60 + minutes;
  const opens = Math.max(0, start - 30);
  const closes = Math.min(24 * 60, start + 90);
  const state =
    clock.minute < opens ? 'upcoming' :
    clock.minute < closes ? 'open' : 'closed';

  return {
    groupId,
    date: clock.date,
    name: String(group.name ?? ''),
    time: rawTime,
    opensAt: formatTime(opens),
    closesAt: formatTime(closes),
    state,
    canFinalize: clock.minute >= start,
  };
}

export function calendarDays(
  groupId: string,
  group: Record<string, unknown>,
  month: string,
  today: ReturnType<typeof cairoClock>,
) {
  const cursor = new Date(month + '-01T12:00:00Z');
  const monthIndex = cursor.getUTCMonth();
  const days = [];

  while (cursor.getUTCMonth() === monthIndex) {
    const day = cairoClock(cursor);
    const lesson = scheduledLesson(groupId, group, day.date === today.date ? today : day);
    days.push({ date: day.date, lesson });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return days;
}

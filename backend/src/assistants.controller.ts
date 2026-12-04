import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { firebaseApp } from './firebase-auth.controller.js';
import { cairoClock, calendarDays, groupFirstLessonDate, scheduledLesson } from './attendance-clock.js';

const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

const users = db.collection('users');
const groups = db.collection('Groups');
const assignments = db.collection('assistantAssignments');
const enrollments = db.collection('enrollments');
const attendance = db.collection('attendanceSessions');

type Assignment = {
  teacherId: string;
  name: string;
  email: string;
  groupIds: string[];
};

function hasPaidForLesson(enrollment: FirebaseFirestore.DocumentSnapshot, date: string): boolean {
  const month = date.slice(0, 7);
  const paidMonths = enrollment.get('paidMonths');
  if (paidMonths) return paidMonths[month] === true;

  const joined = enrollment.get('joinedAt')?.toDate();
  return !!joined && cairoClock(joined).date.startsWith(month + '-');
}

type AttendanceStatus = 'present' | 'absent' | 'excused';

function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return value === 'present' || value === 'absent' || value === 'excused';
}

type AssignmentBody = {
  name?: unknown;
  email?: unknown;
  groupIds?: unknown;
};

function parseGroupIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 50 ||
    !value.every(
      (id): id is string =>
        typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id),
    )
  ) {
    throw new BadRequestException('اختيار المجموعات غير صالح.');
  }
  return [...new Set(value)];
}

function firebaseErrorCode(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

@Controller('assistants')
export class AssistantsController {
  private async requireRole(
    authorization: string | undefined,
    role: 'teacher' | 'assistant' | 'student',
  ): Promise<string> {
    const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('سجّل الدخول أولًا.');

    let uid: string;
    try {
      uid = (await auth.verifyIdToken(token, true)).uid;
    } catch {
      throw new UnauthorizedException('جلسة تسجيل الدخول غير صالحة.');
    }

    if ((await users.doc(uid).get()).get('role') !== role) {
      throw new ForbiddenException('الحساب لا يملك الصلاحية المطلوبة.');
    }

    return uid;
  }

  @Get()
  async list(@Headers('authorization') authorization?: string) {
    const teacherId = await this.requireRole(authorization, 'teacher');
    const [teacherGroups, teacherAssistants] = await Promise.all([
      groups.where('teacherId', '==', teacherId).get(),
      assignments.where('teacherId', '==', teacherId).get(),
    ]);

    return {
      groups: teacherGroups.docs.map((group) => ({
        id: group.id,
        name: group.get('name') as string,
      })),
      assistants: teacherAssistants.docs.map((item) => {
        const { name, email, groupIds } = item.data() as Assignment;
        return { uid: item.id, name, email, groupIds };
      }),
    };
  }

  @Post()
  async invite(
    @Headers('authorization') authorization?: string,
    @Body() body?: AssignmentBody,
  ) {
    const teacherId = await this.requireRole(authorization, 'teacher');
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email =
      typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const groupIds = parseGroupIds(body?.groupIds);

    if (
      !name ||
      name.length > 100 ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !groupIds.length
    ) {
      throw new BadRequestException(
        'اكتب اسمًا وإيميلًا صالحين واختر مجموعة واحدة على الأقل.',
      );
    }

    const groupRefs = groupIds.map((id) => groups.doc(id));
    const selected = await db.getAll(...groupRefs);
    if (selected.some((group) => group.get('teacherId') !== teacherId)) {
      throw new ForbiddenException('اختَر مجموعاتك فقط.');
    }

    // نفس المدرّس والإيميل يستعملان نفس الحساب عند إعادة المحاولة.
    const uid =
      'assistant_' +
      createHash('sha256')
        .update(teacherId + '\0' + email)
        .digest('hex');

    try {
      await auth.createUser({
        uid,
        email,
        displayName: name,
        password: randomBytes(32).toString('base64url'),
      });
    } catch (error) {
      const code = firebaseErrorCode(error);
      if (
        code !== 'auth/email-already-exists' &&
        code !== 'auth/uid-already-exists'
      ) {
        throw error;
      }
      const existing = await auth.getUserByEmail(email);
      if (existing.uid !== uid) {
        throw new ConflictException('الإيميل مستخدم بالفعل في حساب آخر.');
      }
    }

    const assignmentRef = assignments.doc(uid);
    const userRef = users.doc(uid);

    await db.runTransaction(async (tx) => {
      const [assignment, user, ...ownedGroups] = await tx.getAll(
        assignmentRef,
        userRef,
        ...groupRefs,
      );

      if (assignment.exists) {
        if (
          assignment.get('teacherId') !== teacherId ||
          user.get('role') !== 'assistant' ||
          user.get('email') !== email
        ) {
          throw new ConflictException('تعذر استكمال إنشاء الحساب.');
        }
        return;
      }

      if (user.exists) throw new ConflictException('الحساب موجود بالفعل.');
      if (ownedGroups.some((group) => group.get('teacherId') !== teacherId)) {
        throw new ForbiddenException('اختَر مجموعاتك فقط.');
      }

      tx.create(userRef, { name, email, phone: '', role: 'assistant' });
      tx.create(assignmentRef, {
        teacherId,
        name,
        email,
        groupIds,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return { uid, email };
  }

  @Put(':uid/groups')
  async updateGroups(
    @Param('uid') uid: string,
    @Headers('authorization') authorization?: string,
    @Body() body?: AssignmentBody,
  ) {
    const teacherId = await this.requireRole(authorization, 'teacher');
    if (!/^assistant_[a-f0-9]{64}$/.test(uid)) {
      throw new NotFoundException('الأسيستنت غير موجود.');
    }

    const groupIds = parseGroupIds(body?.groupIds);
    const assignmentRef = assignments.doc(uid);

    await db.runTransaction(async (tx) => {
      const [assignment, ...selected] = await tx.getAll(
        assignmentRef,
        ...groupIds.map((id) => groups.doc(id)),
      );

      if (assignment.get('teacherId') !== teacherId) {
        throw new NotFoundException('الأسيستنت غير موجود.');
      }
      if (selected.some((group) => group.get('teacherId') !== teacherId)) {
        throw new ForbiddenException('اختَر مجموعاتك فقط.');
      }

      tx.update(assignmentRef, {
        groupIds,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return { groupIds };
  }

  @Get('me/groups')
  async myGroups(@Headers('authorization') authorization?: string) {
    const uid = await this.requireRole(authorization, 'assistant');
    const assignment = (await assignments.doc(uid).get()).data() as
      Assignment | undefined;

    if (!assignment?.groupIds.length) return [];

    const selected = await db.getAll(
      ...assignment.groupIds.map((id) => groups.doc(id)),
    );
    return selected
      .filter((group) => group.get('teacherId') === assignment.teacherId)
      .map((group) => ({
        id: group.id,
        name: group.get('name') as string,
        courseId: String(group.get('courseId') ?? ''),
      }));
  }

  @Get('me/today')
  async today(@Headers('authorization') authorization?: string) {
    const uid = await this.requireRole(authorization, 'assistant');
    const assignment = (await assignments.doc(uid).get()).data() as
      Assignment | undefined;
    const clock = cairoClock();

    if (!assignment?.groupIds.length) {
      return { date: clock.date, lessons: [] };
    }

    const selected = await db.getAll(
      ...assignment.groupIds.map((id) => groups.doc(id)),
    );
    const assignedGroups = selected.filter((group) => group.get('teacherId') === assignment.teacherId);
    if (!assignedGroups.length) return { date: clock.date, lessons: [] };

    const sessions = await db.getAll(
      ...assignedGroups.map((group) => this.attendanceRef(group.id, clock.date)),
    );
    const lessons = assignedGroups.map((group, index) => {
      const session = sessions[index];
      const lesson = scheduledLesson(group.id, group.data() ?? {}, clock);
      if (session.get('teacherId') === assignment.teacherId && session.get('cancelledAt')) {
        return {
          groupId: group.id,
          date: clock.date,
          name: String(group.get('name') ?? ''),
          time: String(session.get('time') ?? lesson?.time ?? ''),
          opensAt: '',
          closesAt: '',
          state: 'closed' as const,
          cancelled: true,
          canFinalize: false,
        };
      }
      if (!lesson) return null;
      return session.get('finalizedAt')
        ? { ...lesson, state: 'closed' as const, finalized: true, canFinalize: false }
        : lesson;
    }).filter((lesson) => lesson !== null).sort((first, second) => first.time.localeCompare(second.time));

    return { date: clock.date, lessons };
  }

  @Get('me/attendance/:groupId/:date')
  async attendanceRoster(
    @Param('groupId') groupId: string,
    @Param('date') date: string,
    @Headers('authorization') authorization?: string,
  ) {
    const uid = await this.requireRole(authorization, 'assistant');
    const sessionRef = this.attendanceRef(groupId, date);
    const [assignment, group] = await db.getAll(
      assignments.doc(uid),
      groups.doc(groupId),
    );

    const data = this.requireAssignedGroup(
      groupId,
      assignment.data() as Assignment | undefined,
      group.data(),
    );
    const lesson = this.requireTodayLesson(groupId, date, data);

    const [roster, attendanceRows, session] = await Promise.all([
      enrollments.where('groupId', '==', groupId).get(),
      sessionRef.collection('students').get(),
      sessionRef.get(),
    ]);

    if (session.get('cancelledAt')) throw new ConflictException('الحصة دي اتلغت.');

    const finalized = Boolean(session.get('finalizedAt'));
    const statuses = new Map(attendanceRows.docs.map((mark) => [mark.id, mark.get('status')]));
    const students = roster.docs
      .filter(
        (item) =>
          item.get('status') === 'active' &&
          (statuses.has(item.get('studentId')) || hasPaidForLesson(item, date)) &&
          item.get('teacherId') === data.teacherId &&
          item.get('courseId') === data.courseId &&
          typeof item.get('studentId') === 'string',
      )
      .map((item) => ({
        enrollmentId: item.id,
        name: String(item.get('studentName') ?? ''),
        phoneLast4: String(item.get('studentPhone') ?? '')
          .replace(/\D/g, '')
          .slice(-4),
        status: statuses.get(item.get('studentId')) ?? null,
        present: statuses.get(item.get('studentId')) === 'present',
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

    return {
      lesson: {
        ...lesson, finalized,
        state: finalized ? 'closed' : lesson.state,
        canFinalize: !finalized && lesson.canFinalize,
      },
      students,
    };
  }

  @Put('me/attendance/:groupId/:date/:enrollmentId')
  async markPresent(
    @Param('groupId') groupId: string,
    @Param('date') date: string,
    @Param('enrollmentId') enrollmentId: string,
    @Headers('authorization') authorization?: string,
  ) {
    const uid = await this.requireRole(authorization, 'assistant');
    const sessionRef = this.attendanceRef(groupId, date);

    if (!/^[A-Za-z0-9_-]{1,280}$/.test(enrollmentId)) {
      throw new BadRequestException('معرّف الاشتراك غير صالح.');
    }

    await db.runTransaction(async (tx) => {
      const [assignment, group, enrollment, session] = await tx.getAll(
        assignments.doc(uid),
        groups.doc(groupId),
        enrollments.doc(enrollmentId),
        sessionRef,
      );

      const data = this.requireAssignedGroup(
        groupId,
        assignment.data() as Assignment | undefined,
        group.data(),
      );
      if (session.get('cancelledAt')) throw new ConflictException('الحصة دي اتلغت.');
      if (session.get('finalizedAt')) {
        throw new ConflictException('الحصة اتقفلت واتعمدت بالفعل.');
      }

      const lesson = this.requireTodayLesson(groupId, date, data);

      const studentId: unknown = enrollment.get('studentId');
      if (
        typeof studentId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(studentId) ||
        enrollment.get('status') !== 'active' ||
        !hasPaidForLesson(enrollment, date) ||
        enrollment.get('groupId') !== groupId ||
        enrollment.get('teacherId') !== data.teacherId ||
        enrollment.get('courseId') !== data.courseId
      ) {
        throw new ForbiddenException('الطالب ملوش اشتراك نشط في المجموعة دي.');
      }

      const markRef = sessionRef.collection('students').doc(studentId);
      const previousMark = await tx.get(markRef);

      // مراجعة الساعة بعد آخر قراءة، وقبل تسجيل الحضور.
      if (this.requireTodayLesson(groupId, date, data).state !== 'open') {
        throw new ForbiddenException('تسجيل الحضور مقفول للحصة دي.');
      }

      if (previousMark.exists) return;

      if (!session.exists) {
        tx.create(sessionRef, {
          groupId,
          date,
          time: lesson.time,
          teacherId: data.teacherId,
          courseId: data.courseId,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      tx.create(markRef, {
        studentId,
        studentName: String(enrollment.get('studentName') ?? ''),
        enrollmentId,
        status: 'present',
        recordedBy: uid,
        recordedAt: FieldValue.serverTimestamp(),
      });
    });

    return { present: true };
  }

  @Post('me/attendance/:groupId/:date/finalize')
  async finalizeAttendance(
    @Param('groupId') groupId: string,
    @Param('date') date: string,
    @Body('held') held: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    const uid = await this.requireRole(authorization, 'assistant');
    if (held !== true) throw new BadRequestException('لازم تأكد إن الحصة اتعملت.');

    const sessionRef = this.attendanceRef(groupId, date);
    const marks = sessionRef.collection('students');
    const roster = enrollments.where('groupId', '==', groupId);

    await db.runTransaction(async (tx) => {
      const [assignment, group, session] = await tx.getAll(
        assignments.doc(uid), groups.doc(groupId), sessionRef,
      );
      const data = this.requireAssignedGroup(
        groupId, assignment.data() as Assignment | undefined, group.data(),
      );
      if (session.get('cancelledAt')) throw new ConflictException('الحصة دي اتلغت.');
      if (session.get('finalizedAt')) return;

      const lesson = this.requireTodayLesson(groupId, date, data);
      if (!lesson.canFinalize) throw new ForbiddenException('الحصة لسه ما بدأتش.');

      const enrolled = await tx.get(roster);
      const saved = await tx.get(marks);
      const marked = new Set(saved.docs.map((item) => item.id));
      const time = String(session.get('time') ?? lesson.time);
      const [hours, minutes] = time.split(':').map(Number);
      const startMinute = hours * 60 + minutes;
      const absent = new Map<string, { enrollmentId: string; studentName: string }>();

      for (const student of enrolled.docs) {
        const studentId: unknown = student.get('studentId');
        if (
          typeof studentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(studentId) ||
          marked.has(studentId) || student.get('status') !== 'active' ||
          !hasPaidForLesson(student, date) ||
          student.get('teacherId') !== data.teacherId || student.get('courseId') !== data.courseId
        ) continue;

        const joinedAt = student.get('joinedAt')?.toDate();
        if (joinedAt) {
          const joined = cairoClock(joinedAt);
          if (joined.date > date || (joined.date === date && joined.minute > startMinute)) continue;
        }

        absent.set(studentId, {
          enrollmentId: student.id,
          studentName: String(student.get('studentName') ?? ''),
        });
      }

      if (absent.size > 450) {
        throw new ConflictException('عدد الطلاب أكبر من الحد المتاح لاعتماد الكشف دفعة واحدة.');
      }

      for (const [studentId, student] of absent) {
        tx.create(marks.doc(studentId), {
          ...student, studentId, status: 'absent', recordedBy: uid,
          recordedAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(sessionRef, {
        groupId, date, time, teacherId: data.teacherId, courseId: data.courseId,
        groupName: String(data.name ?? ''),
        finalizedBy: uid, finalizedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });

    return { finalized: true };
  }

  @Put('teacher/attendance/:groupId/:date/:studentId')
  async correctAttendance(
    @Param('groupId') groupId: string,
    @Param('date') date: string,
    @Param('studentId') studentId: string,
    @Body('status') status: unknown,
    @Body('reason') reasonValue: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    const teacherId = await this.requireRole(authorization, 'teacher');
    const reason = typeof reasonValue === 'string' ? reasonValue.trim() : '';
    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(studentId) ||
      !isAttendanceStatus(status) || reason.length < 3 || reason.length > 500
    ) {
      throw new BadRequestException('اختَر الحالة واكتب سبب التصحيح من ٣ إلى ٥٠٠ حرف.');
    }

    const sessionRef = this.attendanceRef(groupId, date);
    const markRef = sessionRef.collection('students').doc(studentId);

    await db.runTransaction(async (tx) => {
      const [group, session, mark] = await tx.getAll(groups.doc(groupId), sessionRef, markRef);
      if (group.get('teacherId') !== teacherId || session.get('teacherId') !== teacherId) {
        throw new ForbiddenException('الحصة دي مش من حصصك.');
      }
      if (!session.get('finalizedAt')) throw new ConflictException('اعتمد الحصة قبل التصحيح.');

      const previous = mark.get('status');
      if (!mark.exists || !isAttendanceStatus(previous)) {
        throw new NotFoundException('الطالب مش موجود في كشف الحصة.');
      }
      if (previous === status) return;

      tx.create(sessionRef.collection('corrections').doc(), {
        studentId, previous, status, reason, changedBy: teacherId,
        changedAt: FieldValue.serverTimestamp(),
      });
      tx.update(markRef, {
        status, correctionReason: reason, correctedBy: teacherId,
        correctedAt: FieldValue.serverTimestamp(),
      });
    });

    return { status };
  }

  @Get('me/attendance-history/:groupId')
  async attendanceHistory(
    @Param('groupId') groupId: string,
    @Query('from') from: unknown,
    @Query('to') to: unknown,
    @Query('view') view: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    const teacherView = view === 'teacher';
    const uid = await this.requireRole(authorization, teacherView ? 'teacher' : 'assistant');

    if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) {
      throw new BadRequestException('المجموعة غير صالحة.');
    }

    const [group, assignment] = await Promise.all([
      groups.doc(groupId).get(),
      teacherView ? undefined : assignments.doc(uid).get(),
    ]);

    if (teacherView && group.get('teacherId') !== uid) {
      throw new ForbiddenException('المجموعة دي مش من مجموعاتك.');
    }

    const teacherId = teacherView ? uid : this.requireAssignedGroup(
      groupId, assignment?.data() as Assignment | undefined, group.data(),
    ).teacherId;

    const dayMs = 24 * 60 * 60 * 1000;
    const today = cairoClock().date;

    const dateToMs = (value: unknown): number => {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new BadRequestException('اختَر تاريخ بداية ونهاية صالحين.');
      }

      const ms = Date.parse(`${value}T00:00:00Z`);
      if (
        !Number.isFinite(ms) ||
        new Date(ms).toISOString().slice(0, 10) !== value
      ) {
        throw new BadRequestException('التاريخ غير صالح.');
      }

      return ms;
    };

    const todayMs = dateToMs(today);
    const fromMs = from === undefined ? todayMs - 6 * dayMs : dateToMs(from);
    const toMs = to === undefined ? todayMs : dateToMs(to);

    if (fromMs > toMs || toMs > todayMs || toMs - fromMs > 30 * dayMs) {
      throw new BadRequestException(
        'اختَر فترة لحد ٣١ يوم، وتاريخ النهاية ما يعدّيش النهارده.',
      );
    }

    const dateKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const refs: ReturnType<typeof this.attendanceRef>[] = [];

    for (let day = toMs; day >= fromMs; day -= dayMs) {
      refs.push(this.attendanceRef(groupId, dateKey(day)));
    }

    const snapshots = await db.getAll(...refs);
    const sessions = snapshots.filter(
      (session) =>
        session.exists &&
        session.get('groupId') === groupId &&
        session.get('teacherId') === teacherId,
    );

    const sessionMarks = await Promise.all(
      sessions.map(async (session) => session.get('cancelledAt')
        ? [] : (await session.ref.collection('students').get()).docs),

    );

    const enrollmentIds = new Set<string>();
    const recorderIds = new Set<string>();

    for (const snapshot of sessionMarks) {
      for (const mark of snapshot) {
        const enrollmentId: unknown = mark.get('enrollmentId');
        const recordedBy: unknown = mark.get('recordedBy');

        if (
          typeof enrollmentId === 'string' &&
          /^[A-Za-z0-9_-]{1,280}$/.test(enrollmentId) &&
          !mark.get('studentName')
        ) {
          enrollmentIds.add(enrollmentId);
        }

        if (
          typeof recordedBy === 'string' &&
          /^[A-Za-z0-9_-]{1,128}$/.test(recordedBy)
        ) {
          recorderIds.add(recordedBy);
        }
      }
    }

    const enrollmentData = new Map<
      string,
      { studentId: string; courseId: string; name: string }
    >();
    const ids = [...enrollmentIds];

    for (let start = 0; start < ids.length; start += 100) {
      const batch = ids.slice(start, start + 100);
      const documents = await db.getAll(
        ...batch.map((id) => enrollments.doc(id)),
      );

      for (const document of documents) {
        if (document.get('teacherId') !== teacherId) continue;

        enrollmentData.set(document.id, {
          studentId: String(document.get('studentId') ?? ''),
          courseId: String(document.get('courseId') ?? ''),
          name: String(document.get('studentName') ?? ''),
        });
      }
    }

    const recorders = recorderIds.size
      ? await db.getAll(...[...recorderIds].map((id) => users.doc(id)))
      : [];

    const recorderNames = new Map(
      recorders.map((user) => [user.id, String(user.get('name') ?? '')]),
    );

    return {
      from: dateKey(fromMs),
      to: dateKey(toMs),
      today,
      sessions: sessions.map((session, index) => {
        const students = sessionMarks[index]
          .filter((mark) => isAttendanceStatus(mark.get('status')))
          .map((mark) => {
            const enrollment = enrollmentData.get(
              String(mark.get('enrollmentId') ?? ''),
            );
            const savedName = String(mark.get('studentName') ?? '');
            const historicalName =
              enrollment &&
              enrollment.studentId === mark.get('studentId') &&
              enrollment.courseId === session.get('courseId')
                ? enrollment.name
                : '';

            return {
              name: savedName || historicalName || 'اسم الطالب غير متاح',
              status: mark.get('status') as AttendanceStatus,
              studentId: teacherView ? mark.id : undefined,
              correctionReason: mark.get('correctionReason') ?? null,
              correctedAt: mark.get('correctedAt')?.toMillis() ?? null,
              recordedAt: mark.get('recordedAt')?.toMillis() ?? null,
              recordedBy:
                recorderNames.get(String(mark.get('recordedBy') ?? '')) ||
                'مسجّل الحضور غير متاح',
            };
          })
          .sort((a, b) => (a.recordedAt ?? 0) - (b.recordedAt ?? 0));

        return {
          date: String(session.get('date') ?? ''),
          time: String(session.get('time') ?? ''),
          finalized: Boolean(session.get('finalizedAt')),
          cancelled: Boolean(session.get('cancelledAt')),
          students,
        };
      }),
    };
  }

  @Post('teacher/groups/:groupId/lessons/:date/cancel')
  async cancelLesson(
    @Param('groupId') groupId: string,
    @Param('date') date: string,
    @Headers('authorization') authorization?: string,
  ) {
    const uid = await this.requireRole(authorization, 'teacher');
    const sessionRef = this.attendanceRef(groupId, date);
    const dateValue = new Date(date + 'T12:00:00Z');
    if (!Number.isFinite(dateValue.getTime()) || cairoClock(dateValue).date !== date) {
      throw new BadRequestException('تاريخ الحصة غير صالح.');
    }

    await db.runTransaction(async (tx) => {
      const [groupSnapshot, session] = await tx.getAll(groups.doc(groupId), sessionRef);
      const group = groupSnapshot.data();
      if (!group || group.teacherId !== uid || typeof group.courseId !== 'string') {
        throw new ForbiddenException('تقدر تلغي حصص مجموعاتك بس.');
      }
      if (session.exists && (session.get('teacherId') !== uid || session.get('courseId') !== group.courseId)) {
        throw new ConflictException('الحصة المسجلة مرتبطة ببيانات مجموعة مختلفة.');
      }
      if (session.get('cancelledAt')) return;
      if (session.get('finalizedAt')) {
        throw new ConflictException('الحصة اللي حضورها اتعمد ما ينفعش تتلغي.');
      }
      if (date < cairoClock().date) throw new BadRequestException('ما ينفعش تلغي حصة من يوم سابق.');

      const lesson = scheduledLesson(groupId, group, cairoClock(dateValue));
      if (!lesson) throw new NotFoundException('مفيش حصة مجدولة للمجموعة في اليوم ده.');

      tx.set(sessionRef, {
        groupId,
        date,
        teacherId: uid,
        courseId: group.courseId,
        time: session.get('time') ?? lesson.time,
        cancelledAt: FieldValue.serverTimestamp(),
        cancelledBy: uid,
      }, { merge: true });
    });

    return { cancelled: true };
  }

  @Get('groups/:groupId/calendar')
  async groupCalendar(
    @Param('groupId') groupId: string,
    @Query('month') requestedMonth: unknown,
    @Query('view') view: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    const teacherView = view === 'teacher';
    const studentView = view === 'student';
    const preview = view === 'preview';
    const assistantView = !teacherView && !studentView && !preview;
    const uid = await this.requireRole(authorization, teacherView ? 'teacher' : assistantView ? 'assistant' : 'student');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(groupId)) {
      throw new BadRequestException('المجموعة غير صالحة.');
    }

    const [snapshot, assignment] = await Promise.all([
      groups.doc(groupId).get(),
      assistantView ? assignments.doc(uid).get() : undefined,
    ]);
    const group = snapshot.data();
    if (!group) throw new NotFoundException('المجموعة غير موجودة.');
    if (teacherView && group.teacherId !== uid) {
      throw new ForbiddenException('المجموعة دي مش من مجموعاتك.');
    }
    if (assistantView) {
      this.requireAssignedGroup(groupId, assignment?.data() as Assignment | undefined, group);
    }
    let studentCanViewMaterials = false;
    if (studentView) {
      const enrollment = typeof group.courseId === 'string'
        ? await enrollments.doc(`${uid}_${group.courseId}`).get()
        : null;
      if (
        enrollment?.get('studentId') !== uid || enrollment.get('groupId') !== groupId ||
        enrollment.get('teacherId') !== group.teacherId || enrollment.get('status') !== 'active'
      ) {
        throw new ForbiddenException('جدول الحصص متاح للطلاب اللي اتقبل اشتراكهم في المجموعة.');
      }
      const currentMonth = cairoClock().date.slice(0, 7);
      const paidMonths = enrollment.get('paidMonths');
      const hasRecordedMonths = paidMonths && Object.keys(paidMonths).length > 0;
      const joined = enrollment.get('joinedAt')?.toDate();
      studentCanViewMaterials = hasRecordedMonths
        ? paidMonths[currentMonth] === true
        : Boolean(joined && cairoClock(joined).date.startsWith(currentMonth + '-'));
    }

    const today = cairoClock();
    const firstDate = groupFirstLessonDate(group);
    const defaultMonth = (firstDate && firstDate > today.date ? firstDate : today.date).slice(0, 7);
    const month = preview ? defaultMonth : requestedMonth ?? defaultMonth;
    if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('اختَر شهرًا صالحًا للعرض.');
    }

    const days = calendarDays(groupId, group, month, today);
    if (preview) {
      const next = new Date(month + '-01T12:00:00Z');
      next.setUTCMonth(next.getUTCMonth() + 1);
      if (next.getUTCFullYear() <= 9999) {
        days.push(...calendarDays(groupId, group, next.toISOString().slice(0, 7), today));
      }
    }
    const visibleDays = preview
      ? days.filter(({ date, lesson }) => lesson && date >= today.date
        && (date !== today.date || lesson.state !== 'closed'))
      : days;
    const snapshots = visibleDays.length
      ? await db.getAll(...visibleDays.map(({ date }) => this.attendanceRef(groupId, date)))
      : [];
    const saved = new Map(snapshots
      .filter((session) => session.exists && session.get('teacherId') === group.teacherId
        && session.get('courseId') === group.courseId)
      .map((session) => [session.id, session]));
    const lessons = visibleDays.flatMap(({ date, lesson }) => {
      const session = saved.get(groupId + '_' + date);
      if (!lesson && !session) return [];

      const finalized = Boolean(session?.get('finalizedAt'));
      const cancelled = Boolean(session?.get('cancelledAt'));
      if (preview && cancelled) return [];

      return [{
        date,
        time: String(session?.get('time') ?? lesson?.time ?? ''),
        finalized: !studentView && !preview && finalized,
        cancelled,
        canOpenAttendance: assistantView && !cancelled && date === today.date && Boolean(lesson),
        canCancel: teacherView && !cancelled && !finalized && date >= today.date && Boolean(lesson),
      }];
    });

    return {
      month,
      today: today.date,
      name: String(group.name ?? ''),
      courseId: String(group.courseId ?? ''),
      canViewMaterials: studentCanViewMaterials,
      location: String(group.location ?? ''),
      schedule: String(group.schedule ?? ''),
      time: String(group.time ?? ''),
      firstDate,
      lessons,
    };
  }

  @Get('student/me/attendance')
  async studentAttendance(
    @Query('month') requestedMonth: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    const uid = await this.requireRole(authorization, 'student');
    const currentMonth = cairoClock().date.slice(0, 7);
    const month = requestedMonth ?? currentMonth;

    if (
      typeof month !== 'string' ||
      !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) ||
      month > currentMonth
    ) {
      throw new BadRequestException('اختَر شهرًا صالحًا لعرض الحضور.');
    }

    // Keep access tied to the saved mark, even if the student later moves groups.
    const monthSessions = await attendance
      .where('date', '>=', month + '-01')
      .where('date', '<=', month + '-31')
      .orderBy('date', 'desc')
      .get();
    const finalized = monthSessions.docs.filter((session) =>
      session.get('finalizedAt') && !session.get('cancelledAt'),
    );
    const groupIds = new Set<string>();
    const records = [];

    for (let offset = 0; offset < finalized.length; offset += 100) {
      const sessions = finalized.slice(offset, offset + 100);
      const byId = new Map(sessions.map((session) => [session.id, session]));
      const marks = await db.getAll(
        ...sessions.map((session) => session.ref.collection('students').doc(uid)),
      );

      for (const mark of marks) {
        const status: unknown = mark.get('status');
        const session = byId.get(mark.ref.parent.parent?.id ?? '');
        const groupId: unknown = session?.get('groupId');
        if (
          !session || !isAttendanceStatus(status) || mark.get('studentId') !== uid ||
          typeof groupId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(groupId)
        ) continue;

        const groupName = String(session.get('groupName') ?? '');
        if (!groupName) groupIds.add(groupId);

        records.push({
          id: session.id, groupId, groupName,
          date: String(session.get('date') ?? ''),
          time: String(session.get('time') ?? ''),
          status,
          corrected: Boolean(mark.get('correctedAt')),
        });
      }
    }

    const groupNames = new Map<string, string>();
    const missingGroups = [...groupIds];
    for (let offset = 0; offset < missingGroups.length; offset += 100) {
      const selected = await db.getAll(
        ...missingGroups.slice(offset, offset + 100).map((id) => groups.doc(id)),
      );
      for (const group of selected) {
        groupNames.set(group.id, String(group.get('name') ?? ''));
      }
    }

    return {
      month,
      currentMonth,
      records: records
        .map((row) => ({
          ...row,
          groupName: row.groupName || groupNames.get(row.groupId) || 'مجموعة سابقة',
        }))
        .sort((first, second) =>
          second.date.localeCompare(first.date) || second.time.localeCompare(first.time),
        ),
    };
  }

  private attendanceRef(groupId: string, date: string) {
    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(groupId) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
      throw new BadRequestException('بيانات الحصة غير صالحة.');
    }

    return attendance.doc(`${groupId}_${date}`);
  }

  private requireAssignedGroup(
    groupId: string,
    assignment: Assignment | undefined,
    group: Record<string, unknown> | undefined,
  ): Record<string, unknown> & { teacherId: string; courseId: string } {
    if (
      !assignment?.groupIds.includes(groupId) ||
      !group ||
      typeof group.teacherId !== 'string' ||
      group.teacherId !== assignment.teacherId ||
      typeof group.courseId !== 'string'
    ) {
      throw new ForbiddenException('المجموعة دي مش معيّنة لحسابك.');
    }

    return { ...group, teacherId: group.teacherId, courseId: group.courseId };
  }

  private requireTodayLesson(
    groupId: string,
    date: string,
    group: Record<string, unknown>,
  ) {
    const clock = cairoClock();
    const lesson = scheduledLesson(groupId, group, clock);

    if (date !== clock.date || !lesson) {
      throw new NotFoundException('مفيش حصة للمجموعة في اليوم ده.');
    }

    return lesson;
  }
}

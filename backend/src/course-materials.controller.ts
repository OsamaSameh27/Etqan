import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  Get,
  Header,
  StreamableFile,
  NotFoundException,
  ConflictException,
  Delete,
  Query,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createClient } from '@supabase/supabase-js';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import type { Request } from 'express';
import { firebaseApp } from './firebase-auth.controller.js';

import { cairoClock } from './attendance-clock.js';

const db = getFirestore(firebaseApp);
const bucket = 'course-materials';
const maxPdfBytes = 25 * 1024 * 1024;

type TeacherRequest = Request & { teacherUid: string; studentGroup?: string };
type PdfUpload = { buffer: Buffer; size: number };

@Injectable()
export class CourseOwnerGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<TeacherRequest>();
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('سجّل الدخول أولًا.');

    let uid: string;
    try {
      uid = (await getAuth(firebaseApp).verifyIdToken(token)).uid;
    } catch {
      throw new UnauthorizedException('جلسة تسجيل الدخول غير صالحة.');
    }

    const courseId = req.params['courseId'];
    if (typeof courseId !== 'string' || !/^[\w-]{1,128}$/.test(courseId)) {
      throw new BadRequestException('الكورس غير صالح.');
    }

    const [user, course] = await db.getAll(
      db.collection('users').doc(uid),
      db.collection('courses').doc(courseId),
    );

    if (req.method === 'GET' && user.get('role') === 'student' && course.exists) {
      const enrollment = await db.collection('enrollments').doc(uid + '_' + courseId).get();
      const groupId = enrollment.get('groupId');
      const month = cairoClock().date.slice(0, 7);
      const months = enrollment.get('paidMonths');
      const joined = enrollment.get('joinedAt')?.toDate();
      const hasRecordedMonths = months && Object.keys(months).length > 0;
      const paid = hasRecordedMonths
        ? months[month] === true
        : joined && cairoClock(joined).date.startsWith(month + '-');
      if (enrollment.get('studentId') !== uid || enrollment.get('courseId') !== courseId ||
          enrollment.get('status') !== 'active' || !paid || !groupId ||
          enrollment.get('teacherId') !== course.get('teacherId')) {
        throw new ForbiddenException('ملفات الكورس متاحة باشتراك ساري.');
      }
      req.teacherUid = course.get('teacherId');
      req.studentGroup = groupId;
      return true;
    }

    if (req.method === 'GET' && user.get('role') === 'assistant' && course.exists) {
      const groupId = typeof req.query['groupId'] === 'string' ? req.query['groupId'] : '';
      if (!/^[\w-]{1,128}$/.test(groupId)) {
        throw new ForbiddenException('اختَر مجموعة معيّنة لعرض ملفاتها.');
      }

      const [assignment, group] = await db.getAll(
        db.collection('assistantAssignments').doc(uid),
        db.collection('Groups').doc(groupId),
      );
      const assignedGroups = assignment.get('groupIds');
      if (!Array.isArray(assignedGroups) || !assignedGroups.includes(groupId) ||
          group.get('courseId') !== courseId ||
          group.get('teacherId') !== course.get('teacherId')) {
        throw new ForbiddenException('المجموعة دي مش معيّنة لحسابك.');
      }

      req.teacherUid = course.get('teacherId');
      req.studentGroup = groupId;
      return true;
    }

    if (user.get('role') !== 'teacher' || course.get('teacherId') !== uid) {
      throw new ForbiddenException('تقدر ترفع ملفات لكورساتك فقط.');
    }

    req.teacherUid = uid;
    return true;
  }
}

@Controller('courses/:courseId/materials')
@UseGuards(CourseOwnerGuard)
export class CourseMaterialsController {
  private visible(data: FirebaseFirestore.DocumentData, courseId: string, req: TeacherRequest) {
    return data.courseId === courseId && data.teacherId === req.teacherUid && data.status === 'ready'
      && (req.studentGroup === undefined || data.scope === 'course'
        || (data.scope === 'group' && data.groupId === req.studentGroup));
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Param('courseId') courseId: string, @Req() req: TeacherRequest) {
    const snapshot = await db.collection('courseMaterials').where('courseId', '==', courseId).get();
    return snapshot.docs.filter((item) => this.visible(item.data(), courseId, req))
      .map((item) => ({
        id: item.id, title: String(item.get('title') || 'ملف PDF'), scope: item.get('scope'),
        createdAt: item.get('createdAt')?.toMillis() as number | undefined,
      })).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async content(@Param('courseId') courseId: string, @Param('id') id: string, @Req() req: TeacherRequest) {
    if (!/^[\w-]{1,128}$/.test(id)) throw new NotFoundException('الملف غير متاح.');
    const data = (await db.collection('courseMaterials').doc(id).get()).data();
    if (!data || !this.visible(data, courseId, req)) throw new NotFoundException('الملف غير متاح.');
    const url = process.env.SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    if (!url || !secret) throw new InternalServerErrorException('إعدادات التخزين غير مكتملة.');
    const storage = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const path = `${req.teacherUid}/${courseId}/${id}.pdf`;
    const result = await storage.storage.from(bucket).download(path);
    if (result.error) throw new NotFoundException('تعذر قراءة الملف من التخزين.');
    return new StreamableFile(Buffer.from(await result.data.arrayBuffer()), { type: 'application/pdf' });
  }

  @Delete(':id')
  async remove(@Req() req: TeacherRequest, @Param('courseId') courseId: string, @Param('id') id: string) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new NotFoundException('الملف غير متاح.');
    const ref = db.collection('courseMaterials').doc(id);
    const initial = await ref.get();
    const initialData = initial.data();
    if (!initialData || initialData.courseId !== courseId || initialData.teacherId !== req.teacherUid) {
      throw new NotFoundException('الملف غير متاح.');
    }
    if (initialData.status !== 'ready') throw new ConflictException('لا يمكن حذف الملف أثناء عملية الرفع.');

    await db.runTransaction(async (tx) => {
      const current = await tx.get(ref);
      const data = current.data();
      if (!data || data.courseId !== courseId || data.teacherId !== req.teacherUid || data.status !== 'ready') {
        throw new ConflictException('الملف تغير أثناء الحذف. حدّث القائمة وحاول مرة أخرى.');
      }
      tx.update(ref, { status: 'deleting' });
    });

    const url = process.env.SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    if (!url || !secret) {
      await ref.update({ status: 'ready' });
      throw new InternalServerErrorException('إعدادات التخزين غير مكتملة.');
    }

    const storage = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const storagePath = `${req.teacherUid}/${courseId}/${id}.pdf`;
    const { error } = await storage.storage.from(bucket).remove([storagePath]);
    if (error && !/not found|does not exist/i.test(error.message)) {
      await ref.update({ status: 'ready' });
      throw new InternalServerErrorException('تعذر حذف الملف من مساحة التخزين.');
    }

    await ref.delete();
    return { deleted: true };
  }
  @Post(':uploadId/cancel')
  async cancel(@Req() req: TeacherRequest, @Param('courseId') courseId: string, @Param('uploadId') id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new BadRequestException('معرف الرفع غير صالح.');
    const ref = db.collection('courseMaterials').doc(id);
    return db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      if (snapshot.exists && (snapshot.get('teacherId') !== req.teacherUid || snapshot.get('courseId') !== courseId)) {
        throw new ForbiddenException();
      }
      if (snapshot.get('status') === 'ready') return { status: 'ready' };
      tx.set(ref, { teacherId: req.teacherUid, courseId, status: 'cancelled' }, { merge: true });
      return { status: 'cancelled' };
    });
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', {
    limits: {
      fileSize: maxPdfBytes,
      files: 1,
      fields: 3,
      parts: 4,
      fieldSize: 1024,
    },
  }))
  async upload(
    @Req() req: TeacherRequest,
    @Param('courseId') courseId: string,
    @Query('uploadId') uploadId: string | undefined,
    @Body() body: Record<string, unknown>,
    @UploadedFile() file?: PdfUpload,
  ) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const scope = body.scope;
    const groupId = typeof body.groupId === 'string' ? body.groupId : '';

    if (!title || title.length > 120) {
      throw new BadRequestException('اكتب عنوانًا للملف بحد أقصى ١٢٠ حرف.');
    }
    if (scope !== 'course' && scope !== 'group') {
      throw new BadRequestException('اختار مين يقدر يشوف الملف.');
    }
    if (
      (scope === 'group' && !/^[\w-]{1,128}$/.test(groupId)) ||
      (scope === 'course' && body.groupId !== undefined)
    ) {
      throw new BadRequestException('اختيار المجموعة غير صالح.');
    }
    if (!file || file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException('ارفع ملف PDF صالح.');
    }

    const url = process.env.SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    if (!url || !secret) {
      throw new InternalServerErrorException('إعدادات تخزين المرفقات غير مكتملة.');
    }

    const storage = createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    }).storage.from(bucket);

    const teacherId = req.teacherUid;
    if (uploadId !== undefined && !/^[a-f0-9-]{36}$/.test(uploadId)) throw new BadRequestException('معرف الرفع غير صالح.');
    const materials = db.collection('courseMaterials');
    const material = uploadId ? materials.doc(uploadId) : materials.doc();
    const storagePath = `${teacherId}/${courseId}/${material.id}.pdf`;

    await db.runTransaction(async (tx) => {
      const course = await tx.get(db.collection('courses').doc(courseId));
      if (course.get('teacherId') !== teacherId) {
        throw new ForbiddenException('الكورس غير متاح للرفع.');
      }

      if (scope === 'group') {
        const group = await tx.get(db.collection('Groups').doc(groupId));
        if (group.get('courseId') !== courseId || group.get('teacherId') !== teacherId) {
          throw new BadRequestException('المجموعة دي مش تابعة للكورس.');
        }
      }

      if ((await tx.get(material)).exists) throw new ConflictException('عملية الرفع انتهت أو اتلغت.');
      tx.create(material, {
        title,
        teacherId,
        courseId,
        scope,
        groupId: scope === 'group' ? groupId : null,
        storagePath,
        sizeBytes: file.size,
        status: 'uploading',
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    const { error } = await storage.upload(storagePath, file.buffer, {
      contentType: 'application/pdf',
      upsert: false,
    });

    if (error) {
      await db.runTransaction(async (tx) => {
        if ((await tx.get(material)).get('status') === 'uploading') tx.update(material, { status: 'failed' });
      });
      throw new InternalServerErrorException('تعذر رفع الملف إلى مساحة التخزين.');
    }

    const published = await db.runTransaction(async (tx) => {
      if ((await tx.get(material)).get('status') !== 'uploading') return false;
      tx.update(material, { status: 'ready' });
      return true;
    });
    if (!published) {
      const cleanup = await storage.remove([storagePath]);
      if (cleanup.error) throw new InternalServerErrorException('تعذر تنظيف الملف الملغى.');
      throw new ConflictException('تم إلغاء الرفع.');
    }
    return { id: material.id, title };
  }
}

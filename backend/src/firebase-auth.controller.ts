import { Controller, Get, Headers, UnauthorizedException } from '@nestjs/common';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const projectId = process.env.FIREBASE_PROJECT_ID;

if (!projectId) {
  throw new Error('FIREBASE_PROJECT_ID is required');
}

const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const credential = serviceAccountJson
  ? cert(JSON.parse(serviceAccountJson))
  : applicationDefault();

export const firebaseApp = initializeApp({ projectId, credential });



@Controller('auth')
export class FirebaseAuthController {
  @Get('me')
  async getCurrentUser(@Headers('authorization') authorization?: string) {
    const match = authorization?.match(/^Bearer (\S+)$/i);

    if (!match) {
      throw new UnauthorizedException('رمز تسجيل الدخول مطلوب');
    }

    try {
      const user = await getAuth(firebaseApp).verifyIdToken(match[1]);
      return { uid: user.uid };
    } catch {
      throw new UnauthorizedException('رمز تسجيل الدخول غير صالح أو منتهي');
    }
  }
}
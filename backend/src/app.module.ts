import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { FirebaseAuthController } from './firebase-auth.controller.js';
import { AssistantsController } from './assistants.controller.js';
import {
  CourseMaterialsController,
  CourseOwnerGuard,
} from './course-materials.controller.js';

@Module({
  imports: [],
  controllers: [
    AppController,
    FirebaseAuthController,
    AssistantsController,
    CourseMaterialsController,
  ],
  providers: [AppService, CourseOwnerGuard],
})
export class AppModule {}

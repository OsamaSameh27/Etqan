import { Service } from '@angular/core';
import { collection, getDocs } from 'firebase/firestore';
import { PublicTeacherProfile } from '../../../core/models/public-teacher-profile.model';
import { db } from '../../../core/firebase';

@Service()
export class TeachersService {
  async getTeachers(): Promise<PublicTeacherProfile[]> {
    const snapshot = await getDocs(collection(db, 'publicTeacherProfiles'));

    return snapshot.docs.map((teacherDoc) => {
      const teacher = teacherDoc.data() as PublicTeacherProfile;

      return {
        ...teacher,
        id: teacherDoc.id,
        grades: Array.isArray(teacher.grades) ? teacher.grades : [],
      };
    });
  }
}
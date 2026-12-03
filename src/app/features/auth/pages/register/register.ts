import { Component, inject } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';

import { passwordMatchValidator } from '../../../../core/validators/password-match.validator';
import { AuthServices } from '../../services/auth.services';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { Alerts } from '../../../../core/utils/alerts';
import { User } from '../../../../core/models/user.model';
import { Breadcrumbs } from '../../../../core/shared/breadcrumbs/breadcrumbs';
import { CloudinaryService } from '../../services/cloudinary.service';
import { LoadingSpinnerServicess } from '../../../../core/shared/services/loading-spinner';
import { UserService } from '../../../../core/services/user-service';
import { auth, db } from '../../../../core/firebase';
import { collection, doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';

function studentGuardianPhoneValidator(): ValidatorFn {
  return (control: AbstractControl) => {
    if (control.get('role')?.value !== 'student') return null;
    const studentPhone = control.get('phone')?.value;
    const guardianPhone = control.get('guardianPhone')?.value;
    return studentPhone && guardianPhone && studentPhone === guardianPhone
      ? { sameStudentGuardianPhone: true }
      : null;
  };
}
@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink, Breadcrumbs],
  templateUrl: './register.html',
  styleUrl: './register.scss',
})
export class Register {
  existingApplicationImage = '';

  private canResubmitApplication(data: Record<string, unknown>): boolean {
    if (data['status'] === 'changes_requested') return true;

    const reviewedAt = data['reviewedAt'];
    const days = data['reapplyDays'];

    return (
      data['status'] === 'rejected_temporary' &&
      reviewedAt instanceof Timestamp &&
      typeof days === 'number' &&
      Date.now() >= reviewedAt.toMillis() + days * 86_400_000
    );
  }

  readonly secondarySubjects = [
    'اللغة العربية',
    'اللغة الإنجليزية',
    'اللغة الفرنسية',
    'اللغة الألمانية',
    'اللغة الإيطالية',
    'اللغة الإسبانية',
    'اللغة الصينية',
    'الرياضيات',
    'العلوم المتكاملة',
    'الفيزياء',
    'الكيمياء',
    'الأحياء',
    'التاريخ',
    'الجغرافيا',
    'الفلسفة والمنطق',
    'علم النفس',
    'الإحصاء',
    'البرمجة والذكاء الاصطناعي',
    'التربية الدينية',
    'التربية الوطنية',
    'التربية الرياضية',
  ];

  showPassword = false;
  showConfirmPassword = false;
  isSubmitting = false;
  selectedImage: File | null = null;
  imagePreview = '';

  togglePasswordVisibility() {
    this.showPassword = !this.showPassword;
  }

  toggleConfirmPasswordVisibility() {
    this.showConfirmPassword = !this.showConfirmPassword;
  }

  private fb = inject(NonNullableFormBuilder);
  registerForm = this.fb.group(
    {
      name: ['', [Validators.required, Validators.minLength(3)]],
      email: ['', [Validators.required, Validators.email]],
      phone: ['', [Validators.required, Validators.pattern(/^[0-9]{11}$/)]],
      guardianPhone: ['', [Validators.required, Validators.pattern(/^[0-9]{11}$/)]],
      password: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]],
      role: ['student' as 'student' | 'teacher', Validators.required],
      studentGrade: ['', Validators.required],
      studentTrack: ['' as '' | 'علمي' | 'أدبي'],

      subject: [''],
      bio: ['', Validators.minLength(10)],
      experienceYears: [],
      grades: [[] as string[]],
    },
    {
      validators: [passwordMatchValidator(), studentGuardianPhoneValidator()],
    },
  );

  selectRole(role: 'student' | 'teacher') {
    if (this.retryTeacherApplication && role !== 'teacher') return;

    this.registerForm.controls.role.setValue(role);
    this.updateRoleValidators(role);
  }
  private updateRoleValidators(role: 'student' | 'teacher') {
    const subject = this.registerForm.controls.subject;
    const bio = this.registerForm.controls.bio;
    const experienceYears = this.registerForm.controls.experienceYears;
    const grads = this.registerForm.controls.grades;
    const guardianPhone = this.registerForm.controls.guardianPhone;
    const studentGrade = this.registerForm.controls.studentGrade;
    const studentTrack = this.registerForm.controls.studentTrack;

    if (role === 'teacher') {
      subject.setValidators(Validators.required);

      bio.setValidators([Validators.required, Validators.minLength(10)]);

      experienceYears.setValidators([Validators.required, Validators.min(0)]);

      grads.setValidators([Validators.required, Validators.minLength(1)]);
      guardianPhone.clearValidators();
      studentGrade.clearValidators();
      studentTrack.clearValidators();
    } else {
      subject.clearValidators();
      bio.clearValidators();
      experienceYears.clearValidators();
      grads.clearValidators();
      guardianPhone.setValidators([Validators.required, Validators.pattern(/^[0-9]{11}$/)]);
      studentGrade.setValidators(Validators.required);
      this.updateStudentTrackValidators();
    }

    subject.updateValueAndValidity();
    bio.updateValueAndValidity();
    experienceYears.updateValueAndValidity();
    grads.updateValueAndValidity();
    guardianPhone.updateValueAndValidity();
    studentGrade.updateValueAndValidity();
    studentTrack.updateValueAndValidity();
  }

  onStudentGradeChange() {
    this.updateStudentTrackValidators();
  }

  selectStudentTrack(track: 'علمي' | 'أدبي') {
    this.registerForm.controls.studentTrack.setValue(track);
    this.registerForm.controls.studentTrack.markAsTouched();
  }

  private updateStudentTrackValidators() {
    const grade = this.registerForm.controls.studentGrade.value;
    const studentTrack = this.registerForm.controls.studentTrack;
    const requiresTrack = grade === 'الثاني الثانوي' || grade === 'الثالث الثانوي';

    if (requiresTrack) {
      studentTrack.setValidators(Validators.required);
    } else {
      studentTrack.clearValidators();
      studentTrack.setValue('');
    }

    studentTrack.updateValueAndValidity();
  }

  onImageSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) {
      return;
    }

    if (this.imagePreview) {
      URL.revokeObjectURL(this.imagePreview);
    }

    this.selectedImage = file;
    this.imagePreview = URL.createObjectURL(file);

    // قيمة مؤقتة لإزالة خطأ required من حقل الصورة
  }

  onGradeChange(grade: string, event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    const currentGrades = this.registerForm.controls.grades.value as string[];

    if (checked) {
      this.registerForm.controls.grades.setValue([...currentGrades, grade]);
    } else {
      this.registerForm.controls.grades.setValue(currentGrades.filter((g) => g !== grade));
    }
    this.registerForm.controls.grades.markAsTouched();
  }

  isGradeChecked(grade: string): boolean {
    const currentGrades = this.registerForm.controls.grades.value as string[];
    return currentGrades.includes(grade);
  }

  private authServices = inject(AuthServices);
  private router = inject(Router);
  private cloudinaryService = inject(CloudinaryService);
  private loadingService = inject(LoadingSpinnerServicess);
  private userService = inject(UserService);
  readonly retryTeacherApplication =
    inject(ActivatedRoute).snapshot.data['retryTeacherApplication'] === true;

  async ngOnInit(): Promise<void> {
    if (!this.retryTeacherApplication) return;

    this.selectRole('teacher');

    const controls = this.registerForm.controls;
    controls.email.setValue(auth.currentUser?.email ?? '');
    controls.email.disable();
    controls.password.disable();
    controls.confirmPassword.disable();

    const account = auth.currentUser;
    if (!account) return;

    try {
      const snapshot = await getDoc(doc(db, 'teacherJoinRequests', account.uid));
      const previous = snapshot.data();

      if (!previous) return;

      if (!this.canResubmitApplication(previous)) {
        await this.router.navigate(['/teacher-application'], { replaceUrl: true });
        return;
      }

      if (previous['status'] === 'changes_requested') {
        this.registerForm.patchValue({
          name: previous['name'],
          phone: previous['phone'],
          subject: previous['subject'],
          bio: previous['bio'],
          experienceYears: previous['experienceYears'],
          grades: previous['grades'],
        });

        this.existingApplicationImage = previous['image'] ?? '';
        this.imagePreview = this.existingApplicationImage;
      }
    } catch (error) {
      console.error('Could not load previous application:', error);
      Alerts.error('تعذر فتح الطلب', 'حاول مرة أخرى من صفحة متابعة الطلب.');
      await this.router.navigate(['/teacher-application'], { replaceUrl: true });
    }
  }

  async register() {
    if (this.isSubmitting) return;

    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    if (!this.selectedImage && !this.existingApplicationImage) {
      Alerts.error('الصورة مطلوبة', 'يرجى اختيار صورة شخصية');
      return;
    }

    this.isSubmitting = true;
    this.loadingService.show();

    try {
      const formValue = this.registerForm.getRawValue();
      const existingUser = await this.authServices.getCurrentUser();

      if (this.retryTeacherApplication) {
        if (!existingUser) {
          await this.router.navigate(['/login'], { replaceUrl: true });
          return;
        }

        const profile = await this.authServices.getUserData(existingUser.uid);
        if (profile) {
          await this.router.navigate(['/dashboard', profile.role], { replaceUrl: true });
          return;
        }

        const request = await getDoc(doc(db, 'teacherJoinRequests', existingUser.uid));
        if (request.exists() && !this.canResubmitApplication(request.data())) {
          await this.router.navigate(['/teacher-application'], { replaceUrl: true });
          return;
        }
      } else if (existingUser) {
        const redirect = await this.authServices.getSignedInRedirect();
        await this.router.navigateByUrl(redirect ?? '/', { replaceUrl: true });
        return;
      }

      const imageUrl = this.selectedImage
        ? await this.cloudinaryService.uploadImage(this.selectedImage)
        : this.existingApplicationImage;

      const currentUser = await this.authServices.getCurrentUser();

      if (
        this.retryTeacherApplication ? currentUser?.uid !== existingUser?.uid : Boolean(currentUser)
      ) {
        const redirect = await this.authServices.getSignedInRedirect();
        await this.router.navigateByUrl(redirect ?? '/login', { replaceUrl: true });
        return;
      }

      const account =
        this.retryTeacherApplication && existingUser
          ? existingUser
          : (await this.authServices.register(formValue.email, formValue.password)).user;

      if (formValue.role === 'teacher') {
        try {
          const requestRef = doc(db, 'teacherJoinRequests', account.uid);
          const application = {
            name: formValue.name.trim(),
            email: account.email,
            phone: formValue.phone,
            subject: formValue.subject,
            bio: formValue.bio.trim(),
            experienceYears: formValue.experienceYears ?? 0,
            grades: formValue.grades,
            image: imageUrl,
            status: 'pending',
            createdAt: serverTimestamp(),
          };

          if (!this.retryTeacherApplication) {
            await setDoc(requestRef, application);
          } else {
            const archiveRef = doc(collection(requestRef, 'attempts'));

            await runTransaction(db, async (transaction) => {
              const previous = (await transaction.get(requestRef)).data();

              if (!previous) {
                transaction.set(requestRef, application);
                return;
              }

              if (!this.canResubmitApplication(previous)) {
                throw new Error('Resubmission is not available');
              }

              transaction.set(archiveRef, previous);
              transaction.set(requestRef, {
                ...application,
                previousAttemptId: archiveRef.id,
              });
            });
          }
        } catch (error) {
          console.error('Could not save teacher application:', error);
          Alerts.error('تعذر حفظ الطلب', 'افتح صفحة المتابعة وحاول إكمال الإرسال.');
        }

        await this.router.navigate(['/teacher-application'], { replaceUrl: true });
        return;
      }

      const userData: User = {
        name: formValue.name,
        email: formValue.email,
        phone: formValue.phone,
        role: 'student',
        grades: formValue.grades,
        image: imageUrl,
        guardianPhone: formValue.guardianPhone,
        studentGrade: formValue.studentGrade,
        ...(formValue.studentTrack ? { studentTrack: formValue.studentTrack } : {}),
      };

      await this.authServices.saveUserData(account.uid, userData);
      this.userService.user.set(userData);
      Alerts.success('تم إنشاء الحساب بنجاح', 'أهلًا بك في سنتر إتقان');
      await this.router.navigate(['/dashboard/student'], { replaceUrl: true });
    } catch (error: any) {
      switch (error.code) {
        case 'auth/email-already-in-use':
          Alerts.error('البريد الإلكتروني مستخدم', 'هذا البريد الإلكتروني مستخدم بالفعل.');
          break;

        case 'auth/invalid-email':
          Alerts.error('بريد إلكتروني غير صالح', 'يرجى إدخال بريد إلكتروني صحيح.');
          break;

        case 'auth/weak-password':
          Alerts.error('كلمة المرور ضعيفة', 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
          break;

        default:
          Alerts.error('حدث خطأ', error.message);
      }
    } finally {
      this.isSubmitting = false;
      this.loadingService.hide();
    }
  }
}

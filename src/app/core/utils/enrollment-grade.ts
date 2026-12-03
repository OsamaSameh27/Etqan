const secondaryGrades = [
  /^[ ]*ال[أا]ول[ ]+الثانو[يى][ ]*$/,
  /^[ ]*الثان[يى][ ]+الثانو[يى][ ]*$/,
  /^[ ]*الثالث[ ]+الثانو[يى][ ]*$/,
];

function gradeIndex(value: unknown): number {
  return typeof value === 'string' ? secondaryGrades.findIndex((pattern) => pattern.test(value)) : -1;
}

const shared = /^[ ]*((اللغة[ ]+)?(العربية|ال[إا]نجليزية|الفرنسية|الألمانية|الالمانية|ال[إا]يطالية|ال[إا]سبانية|الصينية|ال[أا]جنبية[ ]+ال[أا]ولى|ال[أا]جنبية[ ]+الثانية)|التربية[ ]+(الدينية|الوطنية|الرياضية)|البرمجة[ ]+والذكاء[ ]+الاصطناعي)[ ]*$/;
const maths = /^[ ]*(ال)?رياضيات[ ]*$/;
const history = /^[ ]*(ال)?تاريخ([ ]+المصري)?[ ]*$/;
const science = /^[ ]*((ال)?(فيزياء|كيمياء|[أا]حياء|جيولوجيا)|(ال)?علوم[ ]+المتكاملة|(ال)?رياضيات[ ]+(بحتة|تطبيقية|البحتة|التطبيقية))[ ]*$/;
const arts = /^[ ]*((ال)?(جغرافيا|[إا]حصاء|فلسفة([ ]+والمنطق)?)|علم[ ]+النفس([ ]+والاجتماع)?|(ال)?رياضيات[ ]+(عامة|العامة)|الاقتصاد[ ]+وال[إا]حصاء)[ ]*$/;
const scientificTrack = /^[ ]*علم[يى][ ]*$/;
const literaryTrack = /^[ ]*[أا]دب[يى][ ]*$/;

export function enrollmentEligibilityError(
  studentGrade: unknown,
  courseGrade: unknown,
  studentTrack: unknown,
  courseSubject: unknown,
): string {
  const student = gradeIndex(studentGrade);
  const course = gradeIndex(courseGrade);

  if (student === -1) return 'حدّد صفّك الدراسي في الملف الشخصي قبل الاشتراك.';
  if (course === -1) return 'الصف الدراسي للكورس غير محدد. تواصل مع إدارة السنتر قبل الدفع.';
  if (student !== course) return 'المجموعة دي تابعة لكورس مخصص لصف دراسي مختلف عن صفّك.';

  if (course === 0) return '';

  const subject = typeof courseSubject === 'string' ? courseSubject : '';
  const isMaths = maths.test(subject);
  const isHistory = history.test(subject);
  // The general maths and history labels are shared in second secondary.
  if (shared.test(subject) || (course === 1 && (isMaths || isHistory))) return '';

  const subjectTrack = science.test(subject) || isMaths ? 'علمي'
    : arts.test(subject) || isHistory ? 'أدبي' : '';
  if (!subjectTrack) return 'شعبة المادة مش محددة. تواصل مع إدارة السنتر قبل الدفع.';

  const track = typeof studentTrack === 'string' ? studentTrack : '';
  const normalizedTrack = scientificTrack.test(track) ? 'علمي'
    : literaryTrack.test(track) ? 'أدبي' : '';
  if (!normalizedTrack) return 'حدّد شعبتك الدراسية في الملف الشخصي قبل الاشتراك.';

  return normalizedTrack === subjectTrack ? '' : 'المادة دي مخصصة لشعبة دراسية مختلفة عن شعبتك.';
}

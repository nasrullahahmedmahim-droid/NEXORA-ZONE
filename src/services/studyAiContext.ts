import { storageService } from './storage';

export interface StudyAiContext {
  department?: string;
  semester?: string;
  course?: string;
}

/** Read only this signed-in/guest profile's selected academic context. */
export function getStudyAiContext(topicFallback?: string): StudyAiContext {
  const profile = storageService.getProfile();
  const academic = storageService.getAcademicProfile(profile.id);
  const course = academic?.courses.find((item) => !item.completed) || academic?.courses[0];
  return {
    department: academic?.departmentName || profile.department || undefined,
    semester: academic?.curriculumSemester || course?.curriculumSemester || undefined,
    course: course?.name || topicFallback || undefined
  };
}

export function formatStudyAiContext(context?: StudyAiContext): string {
  if (!context) return 'No academic course context selected.';
  return [
    context.department && `Department: ${context.department}`,
    context.semester && `Curriculum semester: ${context.semester}`,
    context.course && `Course/topic: ${context.course}`
  ].filter(Boolean).join(' · ') || 'No academic course context selected.';
}

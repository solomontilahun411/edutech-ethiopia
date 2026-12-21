import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Sparkles,
} from 'lucide-react';
import type {
  Assignment,
  Course,
  Examination,
  LanguageCode,
  LearningMaterial,
  Submission,
  University,
} from '../types/academic';
import { getCurrentIdToken } from '../lib/firebase';
import { downloadTextFile } from '../lib/fileDownload';
import { getCopy } from '../lib/i18n';
import {
  buildCourseGradebookRows,
  buildExamsSummaryCsvReport,
  buildGradesCsvReport,
  buildTeacherArtifactMarkdown,
  computeCourseGradebookSummary,
  makeSafeFileSlug,
  validateTeacherAssistantInput,
  type TeacherArtifactType,
  type TeacherAssistantOutput,
} from '../lib/teacherReports';

interface TeacherToolsPanelProps {
  language: LanguageCode;
  isSignedIn: boolean;
  courses: Course[];
  universities: University[];
  materials: LearningMaterial[];
  assignments: Assignment[];
  submissions: Submission[];
  examinations: Examination[];
  onSignIn?: () => void;
}

export const TeacherToolsPanel: React.FC<TeacherToolsPanelProps> = ({
  language,
  isSignedIn,
  courses,
  universities,
  materials,
  assignments,
  submissions,
  examinations,
  onSignIn,
}) => {
  const t = getCopy(language);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || 'all');
  const [artifactType, setArtifactType] = useState<TeacherArtifactType>('rubric');
  const [topic, setTopic] = useState('');
  const [duration, setDuration] = useState('Assignment Rubric');
  const [criteriaCount, setCriteriaCount] = useState(4);
  const [isGenerating, setIsGenerating] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [draft, setDraft] = useState<TeacherAssistantOutput | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState<'grades' | 'draft'>('grades');

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) || courses[0] || null,
    [courses, selectedCourseId],
  );

  const reportCourseFilter = selectedCourseId === 'all' ? 'all' : activeCourse?.id || 'all';

  const courseMaterialsCount = useMemo(
    () =>
      activeCourse
        ? materials.filter((m) => m.courseId === activeCourse.id).length
        : 0,
    [activeCourse, materials],
  );

  const gradebookRows = useMemo(
    () =>
      buildCourseGradebookRows({
        courses,
        universities,
        assignments,
        submissions,
        courseIdFilter: reportCourseFilter,
      }),
    [courses, universities, assignments, submissions, reportCourseFilter],
  );

  const gradebookSummaries = useMemo(
    () =>
      computeCourseGradebookSummary({
        courses,
        assignments,
        submissions,
        examinations,
        courseIdFilter: reportCourseFilter,
      }),
    [courses, assignments, submissions, examinations, reportCourseFilter],
  );

  const totalSubmissions = gradebookSummaries.reduce((sum, s) => sum + s.submissionsCount, 0);
  const totalGraded = gradebookSummaries.reduce((sum, s) => sum + s.gradedCount, 0);
  const totalPending = gradebookSummaries.reduce((sum, s) => sum + s.pendingCount, 0);
  const totalPublishedExams = gradebookSummaries.reduce((sum, s) => sum + s.publishedExamsCount, 0);

  function showBriefNotice(message: string) {
    setStatusNotice(message);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === message ? null : prev));
    }, 3500);
  }

  function handleArtifactTypeChange(nextType: TeacherArtifactType) {
    setArtifactType(nextType);
    if (nextType === 'lesson_plan') {
      setDuration('90 minutes');
    } else if (nextType === 'syllabus') {
      setDuration('14 weeks');
    } else {
      setDuration('Assignment Rubric');
    }
  }

  async function handleGenerateDraft(e: React.FormEvent) {
    e.preventDefault();
    setBuilderError(null);

    if (!isSignedIn) {
      setBuilderError(
        language === 'am'
          ? 'በመምህር ረዳት AI ረቂቅ ለማዘጋጀት በመጀመሪያ በGoogle ይግቡ።'
          : 'Sign in with Google to generate course-grounded syllabi, lesson plans, and rubrics.',
      );
      return;
    }

    const targetCourseId = activeCourse?.id || '';
    const check = validateTeacherAssistantInput({
      courseId: targetCourseId,
      artifactType,
      topic: topic || activeCourse?.title || '',
      duration,
      criteriaCount,
    });
    if (!check.ok) {
      setBuilderError(check.error);
      return;
    }

    setIsGenerating(true);
    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }

      const res = await fetch('/api/ai/teacher-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          courseId: check.value.courseId,
          artifactType: check.value.artifactType,
          topic: check.value.topic,
          duration: check.value.duration,
          criteriaCount: check.value.criteriaCount,
          language: language === 'am' ? 'am' : 'en',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to generate teaching draft.');
      }
      setDraft(data as TeacherAssistantOutput);
      setPrintMode('draft');
    } catch (err: unknown) {
      setBuilderError(err instanceof Error ? err.message : 'Unable to reach Teacher Assistant service.');
    } finally {
      setIsGenerating(false);
    }
  }

  function handleDownloadGradesCsv() {
    const csv = buildGradesCsvReport(gradebookRows);
    const label = reportCourseFilter === 'all' ? 'all-courses' : activeCourse?.code || 'course';
    downloadTextFile(
      `${makeSafeFileSlug(label)}-grades-report.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
    showBriefNotice(
      language === 'am'
        ? `${gradebookRows.length} የውጤት መዝገቦች በCSV ወርደዋል።`
        : `Downloaded ${gradebookRows.length} grade record(s) as CSV.`,
    );
  }

  function handleDownloadExamsCsv() {
    const csv = buildExamsSummaryCsvReport({
      courses,
      examinations,
      courseIdFilter: reportCourseFilter,
    });
    const label = reportCourseFilter === 'all' ? 'all-courses' : activeCourse?.code || 'course';
    downloadTextFile(
      `${makeSafeFileSlug(label)}-exams-summary.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
    showBriefNotice(
      language === 'am'
        ? 'የፈተና ማጠቃለያ ሪፖርት በCSV ወርዷል።'
        : 'Downloaded exam summary report as CSV.',
    );
  }

  function handleDownloadDraftMarkdown() {
    if (!draft || !activeCourse) return;
    const md = buildTeacherArtifactMarkdown(draft, activeCourse, language);
    downloadTextFile(
      `${makeSafeFileSlug(`${activeCourse.code}-${draft.artifactType}`)}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
    showBriefNotice(
      language === 'am' ? 'ረቂቁ በMarkdown ወርዷል።' : 'Downloaded draft as Markdown.',
    );
  }

  function handlePrintReport(mode: 'grades' | 'draft') {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 60);
  }

  return (
    <div className="space-y-6">
      {/* Screen Header & Course Scope */}
      <div className="print-hide bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            {t.facultyToolsHeading}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {t.facultyToolsSubheading}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <label htmlFor="faculty-course-filter" className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {language === 'am' ? 'ኮርስ' : 'Course'}
          </label>
          <select
            id="faculty-course-filter"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="w-full sm:w-80 md:w-96 min-w-0 max-w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
          >
            <option value="all">{language === 'am' ? 'ሁሉም ኮርሶች (ሪፖርት)' : 'All Courses (Reports)'}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {language === 'am' && c.titleAm ? c.titleAm : c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="print-hide px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg"
        >
          {statusNotice}
        </div>
      )}

      {/* Two-Zone Layout: AI Builder (Top/Left) + Reports Table (Bottom/Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Zone: AI Syllabus / Lesson Plan / Rubric Builder */}
        <section
          aria-labelledby="builder-heading"
          className="print-hide xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
        >
          <div className="space-y-1">
            <h3 id="builder-heading" className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-[#0D9488]" aria-hidden="true" />
              <span>{t.builderSectionTitle}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeCourse
                ? `${activeCourse.code} · ${courseMaterialsCount} ${language === 'am' ? 'የኮርስ ሰነዶች' : 'reference material(s)'}`
                : language === 'am'
                  ? 'እባክዎ ኮርስ ይምረጡ።'
                  : 'Select a course to ground your generated materials.'}
            </p>
          </div>

          <form onSubmit={handleGenerateDraft} className="space-y-4">
            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
              {(
                [
                  ['syllabus', t.artifactSyllabus],
                  ['lesson_plan', t.artifactLessonPlan],
                  ['rubric', t.artifactRubric],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleArtifactTypeChange(mode)}
                  className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    artifactType === mode
                      ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="teacher-draft-topic" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {language === 'am' ? 'ርዕስ ወይም ትኩረት' : 'Topic or Assessment Focus'}
              </label>
              <input
                id="teacher-draft-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder={
                  artifactType === 'rubric'
                    ? language === 'am'
                      ? 'ምሳሌ፡ የግራፍ ስልተ-ቀመር ላብ ሪፖርት'
                      : 'e.g., Graph Algorithms Lab Report'
                    : language === 'am'
                      ? 'ምሳሌ፡ ዳይናሚክ ፕሮግራሚንግ እና ዛፎች'
                      : 'e.g., Dynamic Programming & Balanced Trees'
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="teacher-draft-duration" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {language === 'am' ? 'ቆይታ / ወሰን' : 'Duration / Scope'}
                </label>
                <input
                  id="teacher-draft-duration"
                  type="text"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              {artifactType === 'rubric' && (
                <div className="space-y-1.5">
                  <label htmlFor="teacher-criteria-count" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {language === 'am' ? 'የመመዘኛ ብዛት' : 'Criteria Count'}
                  </label>
                  <select
                    id="teacher-criteria-count"
                    value={criteriaCount}
                    onChange={(e) => setCriteriaCount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {[3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} {language === 'am' ? 'መመዘኛዎች' : 'criteria'}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {builderError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2">
                {builderError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={isGenerating || !activeCourse}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0F2D52] hover:bg-[#163d6e] disabled:opacity-60 text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>{t.generatingDraftLabel}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.generateDraftAction}</span>
                  </>
                )}
              </button>

              {!isSignedIn && onSignIn && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-3 py-2 text-xs font-medium text-[#0F2D52] dark:text-teal-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t.signIn}
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Right Zone: Gradebook Summary & Export Toolbar */}
        <section
          aria-labelledby="reports-heading"
          className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 print-surface"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="reports-heading" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {t.reportsSectionTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {language === 'am'
                  ? reportCourseFilter === 'all'
                    ? `${courses.length} ኮርሶች · ${totalSubmissions} መልሶች · ${totalGraded} የተመዘኑ`
                    : `${activeCourse?.code || ''} · ${totalSubmissions} መልሶች · ${totalGraded} የተመዘኑ`
                  : reportCourseFilter === 'all'
                    ? `${courses.length} courses · ${totalSubmissions} submissions · ${totalGraded} graded`
                    : `${activeCourse?.code || ''} · ${totalSubmissions} submissions · ${totalGraded} graded`}
              </p>
            </div>

            <div className="print-hide flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadGradesCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0D9488] hover:bg-[#0f766e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.exportGradesCsv}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadExamsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.exportExamsCsv}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintReport('grades')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.printPdfReport}</span>
              </button>
            </div>
          </div>

          {/* Unboxed Horizontal KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {language === 'am' ? 'ጠቅላላ መልሶች' : 'Total Submissions'}
              </div>
              <div className="font-mono-tabular text-xl font-semibold text-slate-900 dark:text-white mt-0.5">
                {totalSubmissions}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {language === 'am' ? 'የተመዘኑ' : 'Graded'}
              </div>
              <div className="font-mono-tabular text-xl font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                {totalGraded}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {language === 'am' ? 'በመጠባበቅ ላይ' : 'Pending Review'}
              </div>
              <div className="font-mono-tabular text-xl font-semibold text-[#CA8A04] mt-0.5">
                {totalPending}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {language === 'am' ? 'የታተሙ ፈተናዎች' : 'Published Exams'}
              </div>
              <div className="font-mono-tabular text-xl font-semibold text-[#0F2D52] dark:text-teal-300 mt-0.5">
                {totalPublishedExams}
              </div>
            </div>
          </div>

          {/* Course-Level Summary Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">{language === 'am' ? 'ኮርስ' : 'Course'}</th>
                  <th className="py-2 px-2 font-medium text-right">{language === 'am' ? 'የቤት ሥራ' : 'Assign.'}</th>
                  <th className="py-2 px-2 font-medium text-right">{language === 'am' ? 'የተመዘኑ' : 'Graded'}</th>
                  <th className="py-2 px-2 font-medium text-right">{language === 'am' ? 'አማካይ %' : 'Avg %'}</th>
                  <th className="py-2 pl-2 font-medium text-right">{language === 'am' ? 'ፈተናዎች' : 'Exams'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {gradebookSummaries.map((row) => (
                  <tr key={row.courseId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{row.courseCode}</div>
                      <div className="text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                        {row.courseTitle}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                      {row.assignmentsCount}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                      {row.gradedCount}/{row.submissionsCount}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-tabular font-medium text-slate-900 dark:text-white">
                      {row.averagePercent !== null ? `${row.averagePercent}%` : '—'}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono-tabular text-slate-600 dark:text-slate-400">
                      {language === 'am'
                        ? `${row.publishedExamsCount} የታተመ · ${row.draftExamsCount} ረቂቅ`
                        : `${row.publishedExamsCount} pub · ${row.draftExamsCount} draft`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Printable Student Submissions Detail Preview */}
          {printMode === 'grades' && gradebookRows.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {language === 'am' ? 'የተማሪ ውጤቶች ዝርዝር' : 'Student Gradebook Records'} ({gradebookRows.length})
              </div>
              <div className="overflow-x-auto max-h-60 overflow-y-auto print:max-h-none">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-1.5 pr-3 font-medium">{language === 'am' ? 'ተማሪ' : 'Student'}</th>
                      <th className="py-1.5 px-2 font-medium">{language === 'am' ? 'የቤት ሥራ' : 'Assignment'}</th>
                      <th className="py-1.5 px-2 font-medium">{language === 'am' ? 'ሁኔታ' : 'Status'}</th>
                      <th className="py-1.5 pl-2 font-medium text-right">{language === 'am' ? 'ውጤት' : 'Score'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {gradebookRows.map((rec) => (
                      <tr key={`${rec.assignmentId}-${rec.studentUid}`}>
                        <td className="py-1.5 pr-3 text-slate-900 dark:text-slate-100">{rec.studentName}</td>
                        <td className="py-1.5 px-2 text-slate-600 dark:text-slate-400">{rec.assignmentTitle}</td>
                        <td className="py-1.5 px-2 text-slate-600 dark:text-slate-400">
                          {rec.status === 'graded'
                            ? language === 'am'
                              ? 'ተመዝኗል'
                              : 'Graded'
                            : language === 'am'
                              ? 'በመጠባበቅ ላይ'
                              : 'Submitted'}
                        </td>
                        <td className="py-1.5 pl-2 text-right font-mono-tabular text-slate-900 dark:text-white">
                          {rec.score !== null ? `${rec.score}/${rec.maxPoints} (${rec.percentage}%)` : `—/${rec.maxPoints}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {gradebookRows.length === 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-2">
              {language === 'am'
                ? 'እስካሁን የተላኩ የተማሪ መልሶች የሉም። CSV/PDF ሪፖርቱ የተማሪ መልሶች ሲመጡ በራስ-ሰር ይሞላል።'
                : 'No student submissions recorded for this selection yet. Exported CSV/PDF reports will include records as submissions arrive.'}
            </p>
          )}
        </section>
      </div>

      {/* Generated Syllabus / Lesson Plan / Rubric Output Preview */}
      {draft && (
        <section
          data-testid="teacher-draft-output"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 print-surface"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {activeCourse?.code || ''} · {draft.artifactType.replace('_', ' ')}
                {draft.retrievalMode ? ` · ${draft.retrievalMode}` : ''}
              </div>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {draft.title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
                {draft.overview}
              </p>
            </div>
            <div className="print-hide flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadDraftMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.exportMarkdownAction}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintReport('draft')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.printPdfReport}</span>
              </button>
            </div>
          </div>

          {draft.learningOutcomes.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {language === 'am' ? 'የትምህርት ግቦች' : 'Learning Outcomes'}
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                {draft.learningOutcomes.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {draft.sections.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {draft.artifactType === 'lesson_plan'
                  ? language === 'am'
                    ? 'የትምህርት ክፍለ-ጊዜዎች'
                    : 'Lesson Plan Segments'
                  : language === 'am'
                    ? 'ሳምንታዊ መርሃ-ግብር'
                    : 'Weekly Schedule'}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {draft.sections.map((sec) => (
                  <div
                    key={`${sec.week}-${sec.topic}`}
                    className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2"
                  >
                    <div className="text-xs font-mono-tabular text-[#0D9488] font-medium">
                      {draft.artifactType === 'lesson_plan' ? `Segment ${sec.week}` : `Week ${sec.week}`}
                    </div>
                    <h5 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {sec.topic}
                    </h5>
                    {sec.objectives.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {sec.objectives.map((obj, idx) => (
                          <li key={idx}>{obj}</li>
                        ))}
                      </ul>
                    )}
                    {sec.activities.length > 0 && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                        {language === 'am' ? 'ተግባራት፡ ' : 'Activities: '}
                        {sec.activities.join(' · ')}
                      </div>
                    )}
                    {sec.readingRef && (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {language === 'am' ? 'ማጣቀሻ፡ ' : 'Reading: '}
                        {sec.readingRef}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {draft.rubricCriteria.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {language === 'am' ? 'የመመዘኛ ሩብሪክ ሰንጠረዥ' : 'Grading Rubric Matrix'}
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-800">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-3 font-semibold">{language === 'am' ? 'መመዘኛ' : 'Criterion'}</th>
                      <th className="py-2.5 px-3 font-semibold text-right">{language === 'am' ? 'ክብደት' : 'Weight'}</th>
                      <th className="py-2.5 px-3 font-semibold">{language === 'am' ? 'የአፈጻጸም ደረጃዎች' : 'Performance Levels'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {draft.rubricCriteria.map((item, idx) => (
                      <tr key={idx} className="align-top">
                        <td className="py-3 px-3 font-medium text-slate-900 dark:text-white min-w-[160px]">
                          {item.criterion}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-medium text-[#0D9488]">
                          {item.weightPercent}%
                        </td>
                        <td className="py-3 px-3 space-y-2">
                          {item.levels.map((lvl, lIdx) => (
                            <div key={lIdx} className="text-slate-700 dark:text-slate-300">
                              <span className="font-semibold text-slate-900 dark:text-white">{lvl.label}</span>{' '}
                              <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                                ({lvl.points} pts)
                              </span>
                              <span className="text-slate-500 dark:text-slate-400"> · </span>
                              <span>{lvl.description}</span>
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {draft.citations.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {language === 'am' ? 'የኮርስ ማጣቀሻዎች፡ ' : 'Grounded References: '}
              </span>
              {draft.citations.join(' · ')}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

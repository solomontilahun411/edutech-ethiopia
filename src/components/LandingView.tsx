import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Building2, Globe, GraduationCap, Moon, Search, ShieldCheck, Sun } from 'lucide-react';
import type { Course, Department, LanguageCode, University } from '../types/academic';
import { getCopy, LANGUAGES } from '../lib/i18n';
import { ETHIOPIAN_COLLEGES, filterCourses, filterDepartments } from '../lib/academicRules';
import { getUniversityCampusVisual } from '../lib/campusImages';
import { EduTechLogoMark } from './EduTechLogo';

interface LandingViewProps {
  language: LanguageCode;
  darkMode: boolean;
  universities: University[];
  departments: Department[];
  courses: Course[];
  enrolledCourseIds: Set<string>;
  isAuthenticated: boolean;
  onChangeLanguage: (lang: LanguageCode) => void;
  onToggleDarkMode: () => void;
  onSignIn: () => void;
  onEnterWorkspace: () => void;
  onOpenCourse: (course: Course) => void;
  onEnrollCourse: (course: Course) => void;
}

const AGENTS_OVERVIEW = [
  {
    code: '01',
    name: 'AI Tutor Agent',
    nameAm: 'AI አስጠኚ ወኪል',
    desc: 'Step-by-step bilingual academic tutoring in Amharic and English adapted to student level.',
  },
  {
    code: '02',
    name: 'Document Understanding Agent',
    nameAm: 'የሰነድ ትንተና ወኪል',
    desc: 'Extracts and cites lecture notes, syllabi, and academic readings with source attribution.',
  },
  {
    code: '03',
    name: 'Examination Generator Agent',
    nameAm: 'የፈተና አዘጋጅ ወኪል',
    desc: 'Creates MCQs, true/false, and structured assessments with answer keys and explanations.',
  },
  {
    code: '04',
    name: 'Learning Recommendation Agent',
    nameAm: 'የጥናት ምክር ወኪል',
    desc: 'Detects curriculum gaps and tailors weekly study sequences per department.',
  },
  {
    code: '05',
    name: 'Research Assistant Agent',
    nameAm: 'የምርምር ረዳት ወኪል',
    desc: 'Distinguishes verified references from unsupported claims in university research.',
  },
  {
    code: '06',
    name: 'Teacher Assistant Agent',
    nameAm: 'የመምህር ረዳት ወኪል',
    desc: 'Drafts lecture outlines, rubrics, and class performance summaries for faculty.',
  },
  {
    code: '07',
    name: 'AI Evaluation Agent',
    nameAm: 'የጥራት ማረጋገጫ ወኪል',
    desc: 'Verifies factual consistency, citation grounding, and human-in-the-loop approval.',
  },
];

export const LandingView: React.FC<LandingViewProps> = ({
  language,
  darkMode,
  universities,
  departments,
  courses,
  enrolledCourseIds,
  isAuthenticated,
  onChangeLanguage,
  onToggleDarkMode,
  onSignIn,
  onEnterWorkspace,
  onOpenCourse,
  onEnrollCourse,
}) => {
  const t = getCopy(language);
  const [selectedUniv, setSelectedUniv] = useState<string>('all');
  const [selectedCourseCollege, setSelectedCourseCollege] = useState<string>('all');
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [univQuery, setUnivQuery] = useState<string>('');
  const [univRegion, setUnivRegion] = useState<string>('all');
  const [showAllUnivs, setShowAllUnivs] = useState<boolean>(false);
  const [deptCollegeFilter, setDeptCollegeFilter] = useState<string>('all');
  const [deptUnivFilter, setDeptUnivFilter] = useState<string>('all');
  const [deptQuery, setDeptQuery] = useState<string>('');
  const [showAllDepts, setShowAllDepts] = useState<boolean>(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [labImgFailed, setLabImgFailed] = useState(false);
  const [failedUnivImgs, setFailedUnivImgs] = useState<Record<string, boolean>>({});

  const universityRegions = useMemo(
    () => Array.from(new Set(universities.map((u) => u.region))).sort(),
    [universities],
  );

  const filteredUniversities = useMemo(() => {
    const q = univQuery.trim().toLowerCase();
    return universities.filter((u) => {
      if (univRegion !== 'all' && u.region !== univRegion) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        (u.nameAm || '').toLowerCase().includes(q) ||
        u.code.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q) ||
        u.region.toLowerCase().includes(q)
      );
    });
  }, [universities, univQuery, univRegion]);

  const displayedUniversities = useMemo(() => {
    if (showAllUnivs || univQuery.trim() || univRegion !== 'all') {
      return filteredUniversities;
    }
    return filteredUniversities.slice(0, 9);
  }, [filteredUniversities, showAllUnivs, univQuery, univRegion]);

  const availableColleges = useMemo(() => {
    const map = new Map<string, { name: string; nameAm: string; count: number }>();
    for (const c of ETHIOPIAN_COLLEGES) {
      map.set(c.name, { name: c.name, nameAm: c.nameAm, count: 0 });
    }
    for (const d of departments) {
      if (!d.college) continue;
      const existing = map.get(d.college);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(d.college, { name: d.college, nameAm: d.collegeAm || d.college, count: 1 });
      }
    }
    return Array.from(map.values()).filter((item) => item.count > 0);
  }, [departments]);

  const filteredDepartmentsList = useMemo(
    () =>
      filterDepartments({
        departments,
        universityId: deptUnivFilter,
        college: deptCollegeFilter,
        search: deptQuery,
      }),
    [departments, deptUnivFilter, deptCollegeFilter, deptQuery],
  );

  const displayedDepartments = useMemo(() => {
    if (showAllDepts || deptQuery.trim() || deptUnivFilter !== 'all' || deptCollegeFilter !== 'all') {
      return filteredDepartmentsList;
    }
    return filteredDepartmentsList.slice(0, 9);
  }, [filteredDepartmentsList, showAllDepts, deptQuery, deptUnivFilter, deptCollegeFilter]);

  const deptCollegeMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.college || ''])),
    [departments],
  );

  const visibleDepartments = useMemo(() => {
    return departments.filter((d) => {
      if (selectedUniv !== 'all' && d.universityId !== selectedUniv) return false;
      if (selectedCourseCollege !== 'all' && (d.college || '') !== selectedCourseCollege) return false;
      return true;
    });
  }, [departments, selectedUniv, selectedCourseCollege]);

  const filteredCourses = useMemo(
    () =>
      filterCourses({
        courses,
        universityId: selectedUniv,
        departmentId: selectedDept,
        college: selectedCourseCollege,
        departmentCollegeMap: deptCollegeMap,
        search: searchQuery,
      }),
    [courses, selectedUniv, selectedDept, selectedCourseCollege, deptCollegeMap, searchQuery],
  );

  const univMap = useMemo(() => new Map(universities.map((u) => [u.id, u])), [universities]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  return (
    <main id="top" className="bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Workspace Toolbar: Language & Theme Preferences */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-7xl mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <Globe className="w-3.5 h-3.5 text-[#0D9488] shrink-0" aria-hidden="true" />
            <span>
              {language === 'am'
                ? 'ቋንቋ፡'
                : language === 'om'
                  ? 'Afaan:'
                  : language === 'ti'
                    ? 'ቋንቋ፡'
                    : 'Language:'}
            </span>
            <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-lg">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  disabled={!lang.ready}
                  onClick={() => lang.ready && onChangeLanguage(lang.code)}
                  title={lang.label}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    language === lang.code
                      ? 'bg-white dark:bg-slate-800 text-[#0F2D52] dark:text-white shadow-sm'
                      : lang.ready
                        ? 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer'
                        : 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
                  }`}
                >
                  {lang.nativeLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={onEnterWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0D9488] hover:text-[#0f766e] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{t.enterWorkspace}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Hero Split Section */}
      <section className="max-w-7xl mx-auto px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 lg:p-10">
            <div>
              <p className="text-xs font-medium text-[#0D9488] mb-3">
                {language === 'am'
                  ? 'የኢትዮጵያ ከፍተኛ ትምህርት AI መድረክ · እንግሊዝኛ · አማርኛ · አፋን ኦሮሞ · ትግርኛ'
                  : language === 'om'
                    ? 'Bu’uura Barnoota Olaanoo Itoophiyaa · English · Afaan Oromoo · አማርኛ · ትግርኛ'
                    : language === 'ti'
                      ? 'መድረኽ ላዕለዋይ ትምህርቲ ኢትዮጵያ · English · ትግርኛ · አማርኛ · Afaan Oromoo'
                      : 'Ethiopian Higher Education Infrastructure · English · አማርኛ · Afaan Oromoo · ትግርኛ'}
              </p>
              <h1
                className="font-display text-3xl sm:text-4xl lg:text-[2.65rem] font-bold tracking-tight text-[#0F2D52] dark:text-white leading-[1.15] mb-5"
                style={{ textWrap: 'balance' }}
              >
                {t.heroTitle}
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                {t.heroSubtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={isAuthenticated ? onEnterWorkspace : onSignIn}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{isAuthenticated ? t.enterWorkspace : t.heroPrimaryCta}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <a
                href="#courses"
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <span>{t.heroPreviewCta}</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 min-h-[300px]">
            {!heroImgFailed ? (
              <img
                src="/src/assets/images/hero_ethiopian_campus_1796924888185.jpg"
                alt="Ethiopian university students walking across a sunlit campus courtyard in Addis Ababa"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full lg:h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#0F2D52] to-[#0D9488] p-8 text-white">
                <GraduationCap className="w-16 h-16 opacity-80" />
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-6">
              <p className="text-sm font-medium text-white">
                {language === 'am'
                  ? 'አዲስ አበባ · አዳማ · ጅማ · ባህር ዳር · ሀዋሳ'
                  : 'Addis Ababa · Adama · Jimma · Bahir Dar · Hawassa'}
              </p>
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Metric Strip Below Hero Split */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="text-2xl font-bold text-[#0F2D52] dark:text-white font-mono-tabular">
              {universities.length}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.statUniversities}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="text-2xl font-bold text-[#0F2D52] dark:text-white font-mono-tabular">
              {courses.length}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.statCourses}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="text-2xl font-bold text-[#0D9488] font-mono-tabular">7</div>
            <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.statAgents}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="text-2xl font-bold text-[#CA8A04] font-mono-tabular">4</div>
            <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.statLanguages}</div>
          </div>
        </div>
      </section>

      {/* Ethiopian Universities Section */}
      <section id="universities" className="scroll-mt-16 max-w-7xl mx-auto px-6 py-12 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F2D52] dark:text-white">
              {t.universitiesHeading}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {t.universitiesSubheading}
            </p>
          </div>
          <button
            type="button"
            onClick={onEnterWorkspace}
            className="text-sm font-medium text-[#0D9488] hover:underline self-start md:self-auto cursor-pointer"
          >
            {language === 'am' ? 'ዩኒቨርሲቲዎችን ያስተዳድሩ →' : 'Manage Institutions →'}
          </button>
        </div>

        {/* University Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="md:col-span-8 relative">
            <label htmlFor="landing-univ-search" className="sr-only">
              Search Ethiopian universities
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="landing-univ-search"
              type="text"
              value={univQuery}
              onChange={(e) => setUnivQuery(e.target.value)}
              placeholder={
                language === 'am'
                  ? 'ዩኒቨርሲቲ ይፈልጉ (ወሎ፣ ጎንደር፣ ወልዲያ፣ AAU...)'
                  : 'Search universities by name, code, or city (Wollo, Gondar, Woldia...)'
              }
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="landing-region-filter" className="sr-only">
              Filter by region
            </label>
            <select
              id="landing-region-filter"
              value={univRegion}
              onChange={(e) => setUnivRegion(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            >
              <option value="all">{language === 'am' ? 'ሁሉም ክልሎች' : 'All Regions'}</option>
              {universityRegions.map((reg) => (
                <option key={reg} value={reg}>
                  {reg}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedUniversities.map((univ) => {
            const deptCount = departments.filter((d) => d.universityId === univ.id).length;
            const courseCount = courses.filter((c) => c.universityId === univ.id).length;
            const campusVisual = getUniversityCampusVisual(univ);
            const showPhoto = Boolean(campusVisual && !failedUnivImgs[univ.id]);
            return (
              <div
                key={univ.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {showPhoto && campusVisual ? (
                    <div className="aspect-[16/9] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden border-b border-slate-100 dark:border-slate-800">
                      <img
                        src={campusVisual.src}
                        alt={campusVisual.alt}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedUnivImgs((prev) => ({ ...prev, [univ.id]: true }))}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[16/9] w-full bg-gradient-to-br from-[#0F2D52] to-[#0D9488] flex flex-col items-center justify-center p-4 text-white border-b border-slate-100 dark:border-slate-800">
                      <span className="font-mono-tabular text-xl font-bold tracking-wider">{univ.code}</span>
                      <span className="text-xs text-white/80 mt-1">{univ.city}, {univ.region}</span>
                    </div>
                  )}
                  <div className="p-6 pb-0">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                      <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                        {univ.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{univ.city}, {univ.region}</span>
                      <span className="ml-auto capitalize text-[#0D9488] font-medium">{univ.status}</span>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {language === 'am' && univ.nameAm ? univ.nameAm : univ.name}
                    </h3>
                    {univ.nameAm && language === 'en' && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{univ.nameAm}</p>
                    )}
                  </div>
                </div>

                <div className="m-6 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span className="tabular-nums">
                    {deptCount}{' '}
                    {language === 'am' ? 'ክፍሎች' : deptCount === 1 ? 'Dept' : 'Depts'} · {courseCount}{' '}
                    {language === 'am' ? 'ኮርሶች' : courseCount === 1 ? 'Course' : 'Courses'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUniv(univ.id);
                      setSelectedCourseCollege('all');
                      setSelectedDept('all');
                      document.getElementById('courses')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="font-medium text-[#0F2D52] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                  >
                    {language === 'am' ? 'ኮርሶችን እይ' : 'View Courses'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {filteredUniversities.length > 9 && !univQuery.trim() && univRegion === 'all' && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllUnivs((v) => !v)}
              className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {showAllUnivs
                ? language === 'am'
                  ? 'ጥቂት ዩኒቨርሲቲዎችን አሳይ'
                  : 'Show Fewer Universities'
                : language === 'am'
                  ? `ሁሉንም ${filteredUniversities.length} ዩኒቨርሲቲዎች አሳይ`
                  : `Show All ${filteredUniversities.length} Universities`}
            </button>
          </div>
        )}
      </section>

      {/* Colleges & Academic Departments Section */}
      <section
        id="departments"
        className="scroll-mt-16 max-w-7xl mx-auto px-6 py-12 border-t border-slate-200 dark:border-slate-800"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F2D52] dark:text-white">
              {t.collegesHeading}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {t.collegesSubheading}
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
            {filteredDepartmentsList.length} / {departments.length}{' '}
            {language === 'am' ? 'የትምህርት ክፍሎች' : 'Departments'}
          </span>
        </div>

        {/* College Summary Selector Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {availableColleges.slice(0, 4).map((col) => {
            const active = deptCollegeFilter === col.name;
            return (
              <button
                key={col.name}
                type="button"
                onClick={() => setDeptCollegeFilter(active ? 'all' : col.name)}
                aria-pressed={active}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F2D52] text-white border-[#0F2D52]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0D9488]'
                }`}
              >
                <div
                  className={`font-mono-tabular text-xs font-semibold ${
                    active ? 'text-[#2dd4bf]' : 'text-[#0D9488]'
                  }`}
                >
                  {col.count} {language === 'am' ? 'ክፍሎች' : 'Departments'}
                </div>
                <div className="font-display text-sm font-semibold mt-1">
                  {language === 'am' ? col.nameAm : col.name}
                </div>
              </button>
            );
          })}
        </div>

        {/* Department Search & Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="md:col-span-5 relative">
            <label htmlFor="landing-dept-search" className="sr-only">
              {t.searchDepartmentsPlaceholder}
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="landing-dept-search"
              type="text"
              value={deptQuery}
              onChange={(e) => setDeptQuery(e.target.value)}
              placeholder={t.searchDepartmentsPlaceholder}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="landing-college-filter" className="sr-only">
              {t.allColleges}
            </label>
            <select
              id="landing-college-filter"
              value={deptCollegeFilter}
              onChange={(e) => setDeptCollegeFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            >
              <option value="all">{t.allColleges}</option>
              {availableColleges.map((col) => (
                <option key={col.name} value={col.name}>
                  {language === 'am' ? col.nameAm : col.name} ({col.count})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="landing-dept-univ-filter" className="sr-only">
              {t.allUniversities}
            </label>
            <select
              id="landing-dept-univ-filter"
              value={deptUnivFilter}
              onChange={(e) => setDeptUnivFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            >
              <option value="all">{t.allUniversities}</option>
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {language === 'am' && u.nameAm ? u.nameAm : u.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayedDepartments.map((dept) => {
            const univ = univMap.get(dept.universityId);
            const courseCount = courses.filter((c) => c.departmentId === dept.id).length;
            return (
              <div
                key={dept.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                    <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                      {dept.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{univ?.code || 'ETH'} — {univ?.city || ''}</span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {language === 'am' && dept.nameAm ? dept.nameAm : dept.name}
                  </h3>
                  <p className="text-xs text-[#0D9488] mt-1">
                    {language === 'am' && dept.collegeAm
                      ? dept.collegeAm
                      : dept.college || 'Academic College'}
                  </p>
                  {dept.headName && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {dept.headName}
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span className="tabular-nums">
                    {courseCount} {language === 'am' ? 'ኮርሶች' : courseCount === 1 ? 'Course' : 'Courses'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUniv(dept.universityId);
                      setSelectedCourseCollege(dept.college || 'all');
                      setSelectedDept(dept.id);
                      document.getElementById('courses')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="font-medium text-[#0F2D52] dark:text-[#2dd4bf] hover:underline cursor-pointer"
                  >
                    {language === 'am' ? 'ኮርሶችን እይ' : 'View Courses'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {filteredDepartmentsList.length > 9 &&
          !deptQuery.trim() &&
          deptUnivFilter === 'all' &&
          deptCollegeFilter === 'all' && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setShowAllDepts((v) => !v)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {showAllDepts
                  ? language === 'am'
                    ? 'ጥቂት ክፍሎችን አሳይ'
                    : 'Show Fewer Departments'
                  : language === 'am'
                    ? `ሁሉንም ${filteredDepartmentsList.length} የትምህርት ክፍሎች አሳይ`
                    : `Show All ${filteredDepartmentsList.length} Departments`}
              </button>
            </div>
          )}
      </section>

      {/* Bilingual Course Catalog */}
      <section id="courses" className="scroll-mt-16 max-w-7xl mx-auto px-6 py-12 border-t border-slate-200 dark:border-slate-800">
        <div className="mb-6">
          <h2 className="font-display text-2xl font-bold text-[#0F2D52] dark:text-white">
            {t.coursesHeading}
          </h2>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="md:col-span-4 relative">
            <label htmlFor="landing-course-search" className="sr-only">
              {t.searchPlaceholder}
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="landing-course-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="landing-course-college-filter" className="sr-only">
              {t.allColleges}
            </label>
            <select
              id="landing-course-college-filter"
              value={selectedCourseCollege}
              onChange={(e) => {
                setSelectedCourseCollege(e.target.value);
                setSelectedDept('all');
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            >
              <option value="all">{t.allColleges}</option>
              {availableColleges.map((col) => (
                <option key={col.name} value={col.name}>
                  {language === 'am' ? col.nameAm : col.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="landing-univ-filter" className="sr-only">
              {t.allUniversities}
            </label>
            <select
              id="landing-univ-filter"
              value={selectedUniv}
              onChange={(e) => {
                setSelectedUniv(e.target.value);
                setSelectedDept('all');
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            >
              <option value="all">{t.allUniversities}</option>
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {language === 'am' && u.nameAm ? u.nameAm : u.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="landing-dept-filter" className="sr-only">
              {t.allDepartments}
            </label>
            <select
              id="landing-dept-filter"
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            >
              <option value="all">{t.allDepartments}</option>
              {visibleDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {language === 'am' && d.nameAm ? d.nameAm : d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredCourses.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-600 dark:text-slate-400">
            {t.emptyCatalog}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredCourses.map((course) => {
              const univ = univMap.get(course.universityId);
              const dept = deptMap.get(course.departmentId);
              const isEnrolled = enrolledCourseIds.has(course.id);
              return (
                <div
                  key={course.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-2">
                      <span className="font-mono-tabular font-semibold text-[#0F2D52] dark:text-slate-200">
                        {course.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{univ?.code || 'ETH'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{course.credits} Cr</span>
                      <span aria-hidden="true">·</span>
                      <span>{course.semester}</span>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white leading-snug">
                      {language === 'am' && course.titleAm ? course.titleAm : course.title}
                    </h3>
                    <p className="text-xs text-[#0D9488] mt-1">
                      {language === 'am' && dept?.nameAm ? dept.nameAm : dept?.name || 'Academic Department'} · {course.instructorName}
                    </p>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 line-clamp-3">
                      {language === 'am' && course.descriptionAm
                        ? course.descriptionAm
                        : course.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenCourse(course)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0F2D52] hover:bg-[#163d6e] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.openCourseAction}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnrollCourse(course)}
                      disabled={isEnrolled}
                      className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        isEnrolled
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                      }`}
                    >
                      {isEnrolled ? t.enrolledLabel : t.enrollAction}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Multi-Agent & Role Governance Section */}
      <section id="agents" className="scroll-mt-16 max-w-7xl mx-auto px-6 py-12 border-t border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch mb-10">
          <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[260px]">
            {!labImgFailed ? (
              <img
                src="/src/assets/images/students_engineering_lab_1796924888104.jpg"
                alt="Ethiopian engineering and computer science students collaborating in a university study hall"
                referrerPolicy="no-referrer"
                onError={() => setLabImgFailed(true)}
                className="w-full h-full lg:h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-slate-800 flex items-center justify-center p-8 text-white">
                <Building2 className="w-12 h-12" />
              </div>
            )}
          </div>
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 flex flex-col justify-center">
            <div className="flex items-center gap-2 text-xs font-medium text-[#0D9488] mb-2">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>
                {language === 'am'
                  ? '7 ልዩ AI ወኪሎች እና የተረጋገጠ RAG ሥርዓት'
                  : '7 Specialized AI Agents · Course-Scoped RAG & Evaluation'}
              </span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#0F2D52] dark:text-white mb-3">
              {language === 'am'
                ? 'በሚና የተገደበ ደህንነቱ የተጠበቀ የAI አስተዳደር'
                : 'Orchestrated Academic Intelligence with Strict Role Access'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
              {language === 'am'
                ? 'እያንዳንዱ ጥያቄ የተጠቃሚውን ሚና፣ የኮርስ መዳረሻ መብትን እና የምንጭ ማጣቀሻዎችን በAI የጥራት ማረጋገጫ ወኪል በኩል ያልፋል።'
                : 'Every student and faculty request passes through authentication, course-scoped retrieval, specialized agent routing, and factual evaluation before persisting to academic history.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">{t.roleStudent} & {t.roleTeacher}</div>
                <div className="text-slate-600 dark:text-slate-400 mt-1">
                  Course enrollment, bilingual tutoring, grounded lecture notes, and human-approved exams.
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">{t.roleAdmin} & {t.roleSuperAdmin}</div>
                <div className="text-slate-600 dark:text-slate-400 mt-1">
                  University registry, department setup, role promotion, and immutable audit logs.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {AGENTS_OVERVIEW.map((agent) => (
            <div
              key={agent.code}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
            >
              <div className="font-mono-tabular text-xs font-semibold text-[#CA8A04] mb-1.5">
                {agent.code}.
              </div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                {language === 'am' ? agent.nameAm : agent.name}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                {agent.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 mt-8">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="inline-flex items-center gap-2.5 font-medium text-slate-700 dark:text-slate-300">
            <EduTechLogoMark className="w-6 h-6 shrink-0" />
            <span>EduTech Ethiopia — Bilingual Higher Education Platform</span>
          </div>
          <span>Addis Ababa · Adama · Jimma · Bahir Dar · Hawassa</span>
        </div>
      </footer>
    </main>
  );
};

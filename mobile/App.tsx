import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MOBILE_CONFIG } from './src/config';
import { createEduTechApiClient } from './src/lib/apiClient';
import { mobileAuth } from './src/lib/firebase';
import type { Course, ExamResponse, LanguageCode, OfflineStudyPack } from './src/types/academic';

type MobileTab = 'catalog' | 'tutor' | 'exam' | 'offline';

const OFFLINE_PACKS_KEY = 'edutech_mobile_offline_packs_v1';

const LABELS = {
  en: {
    brand: 'EduTech Ethiopia',
    subtitle: 'Mobile Companion',
    tabCatalog: 'Catalog',
    tabTutor: 'AI Tutor',
    tabExam: 'Exam',
    tabOffline: 'Offline',
    signInTitle: 'University Account Sign-In',
    emailPlaceholder: 'Email address',
    passwordPlaceholder: 'Password',
    signInBtn: 'Sign In',
    signOutBtn: 'Sign Out',
    loadCoursesBtn: 'Refresh Courses',
    saveOfflineBtn: 'Save Pack Offline',
    askTutorBtn: 'Ask AI Tutor',
    generateExamBtn: 'Generate Practice Exam',
    promptPlaceholder: 'Ask a course-grounded academic question...',
    noCourses: 'Sign in and tap Refresh Courses to sync your university courses.',
    noOfflinePacks: 'No offline study packs saved yet.',
  },
  am: {
    brand: 'EduTech Ethiopia',
    subtitle: 'የሞባይል መተግበሪያ',
    tabCatalog: 'ትምህርቶች',
    tabTutor: 'AI አስተማሪ',
    tabExam: 'ፈተና',
    tabOffline: 'ከመስመር ውጭ',
    signInTitle: 'የዩኒቨርሲቲ መለያ መግቢያ',
    emailPlaceholder: 'ኢሜይል',
    passwordPlaceholder: 'የይለፍ ቃል',
    signInBtn: 'ግባ',
    signOutBtn: 'ውጣ',
    loadCoursesBtn: 'ትምህርቶችን አድስ',
    saveOfflineBtn: 'ከመስመር ውጭ አስቀምጥ',
    askTutorBtn: 'AI አስተማሪን ጠይቅ',
    generateExamBtn: 'የልምምድ ፈተና ፍጠር',
    promptPlaceholder: 'ከኮርሱ ጋር የተያያዘ ጥያቄ ይጠይቁ...',
    noCourses: 'ትምህርቶችን ለማምጣት ይግቡና ትምህርቶችን አድስ የሚለውን ይጫኑ።',
    noOfflinePacks: 'እስካሁን የተቀመጠ ከመስመር ውጭ ጥቅል የለም።',
  },
} as const;

export default function App() {
  const [lang, setLang] = useState<LanguageCode>('en');
  const [activeTab, setActiveTab] = useState<MobileTab>('catalog');
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [tutorQuestion, setTutorQuestion] = useState('');
  const [tutorAnswer, setTutorAnswer] = useState('');
  const [tutorCitations, setTutorCitations] = useState<string[]>([]);
  const [sampleExam, setSampleExam] = useState<ExamResponse | null>(null);
  const [offlinePacks, setOfflinePacks] = useState<OfflineStudyPack[]>([]);

  const t = LABELS[lang];

  const apiClient = useMemo(
    () =>
      createEduTechApiClient({
        baseUrl: MOBILE_CONFIG.apiBaseUrl,
        getIdToken: async () => (mobileAuth.currentUser ? mobileAuth.currentUser.getIdToken() : null),
      }),
    [],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(mobileAuth, (nextUser) => {
      setUser(nextUser);
    });
    apiClient
      .getHealth()
      .then((res) => setApiStatus(res.ok ? 'online' : 'offline'))
      .catch(() => setApiStatus('offline'));

    AsyncStorage.getItem(OFFLINE_PACKS_KEY)
      .then((raw) => {
        if (raw) setOfflinePacks(JSON.parse(raw) as OfflineStudyPack[]);
      })
      .catch(() => {});

    return () => unsub();
  }, [apiClient]);

  async function handleSignIn() {
    if (!email.trim() || !password) return;
    setBusy(true);
    setStatusMessage('');
    try {
      await signInWithEmailAndPassword(mobileAuth, email.trim(), password);
      setPassword('');
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadCourses() {
    setBusy(true);
    setStatusMessage('');
    try {
      const loaded = await apiClient.listCourses();
      setCourses(loaded);
      if (loaded.length > 0 && !selectedCourse) {
        setSelectedCourse(loaded[0]);
      }
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to fetch courses');
    } finally {
      setBusy(false);
    }
  }

  async function handleAskTutor() {
    if (!selectedCourse || !tutorQuestion.trim()) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const response = await apiClient.askTutor({
        courseId: selectedCourse.id,
        courseCode: selectedCourse.code,
        courseTitle: selectedCourse.title,
        language: lang,
        message: tutorQuestion.trim(),
      });
      setTutorAnswer(response.answer);
      setTutorCitations(response.citations || []);
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : 'AI Tutor unavailable');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateExam() {
    if (!selectedCourse) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const exam = await apiClient.generateExam({
        courseId: selectedCourse.id,
        courseCode: selectedCourse.code,
        courseTitle: selectedCourse.title,
        difficulty: 'intermediate',
        language: lang,
        count: 3,
      });
      setSampleExam(exam);
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : 'Exam generation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOfflinePack(course: Course) {
    setBusy(true);
    try {
      const assignments = await apiClient.listCourseAssignments(course.id).catch(() => []);
      const pack: OfflineStudyPack = {
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        savedAtIso: new Date().toISOString(),
        assignments,
        lastTutorAnswer: selectedCourse?.id === course.id ? tutorAnswer : undefined,
        sampleExam: selectedCourse?.id === course.id ? sampleExam ?? undefined : undefined,
      };
      const updated = [pack, ...offlinePacks.filter((p) => p.courseId !== course.id)];
      setOfflinePacks(updated);
      await AsyncStorage.setItem(OFFLINE_PACKS_KEY, JSON.stringify(updated));
      setStatusMessage(`Saved ${course.code} for offline study.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>{t.brand}</Text>
          <Text style={styles.subtitle}>
            {t.subtitle} · {apiStatus.toUpperCase()}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.langButton}
          onPress={() => setLang((prev) => (prev === 'en' ? 'am' : 'en'))}
        >
          <Text style={styles.langButtonText}>{lang === 'en' ? 'አማርኛ' : 'EN'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
        {!user ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t.signInTitle}</Text>
            <TextInput
              style={styles.input}
              placeholder={t.emailPlaceholder}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
            <TextInput
              style={styles.input}
              placeholder={t.passwordPlaceholder}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleSignIn} disabled={busy}>
              <Text style={styles.primaryBtnText}>{t.signInBtn}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.accountBar}>
            <Text style={styles.accountEmail}>{user.email}</Text>
            <TouchableOpacity onPress={() => signOut(mobileAuth)}>
              <Text style={styles.signOutText}>{t.signOutBtn}</Text>
            </TouchableOpacity>
          </View>
        )}

        {statusMessage ? <Text style={styles.statusBanner}>{statusMessage}</Text> : null}
        {busy ? <ActivityIndicator size="small" color="#0F2D52" style={styles.spinner} /> : null}

        {activeTab === 'catalog' && (
          <View style={styles.section}>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleLoadCourses} disabled={busy || !user}>
              <Text style={styles.primaryBtnText}>{t.loadCoursesBtn}</Text>
            </TouchableOpacity>
            {courses.length === 0 ? (
              <Text style={styles.emptyText}>{t.noCourses}</Text>
            ) : (
              courses.map((course) => (
                <TouchableOpacity
                  key={course.id}
                  style={[styles.card, selectedCourse?.id === course.id && styles.cardActive]}
                  onPress={() => setSelectedCourse(course)}
                >
                  <Text style={styles.courseCode}>{course.code}</Text>
                  <Text style={styles.courseTitle}>{course.title}</Text>
                  <Text style={styles.metaText}>{course.instructorName}</Text>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => handleSaveOfflinePack(course)}
                  >
                    <Text style={styles.secondaryBtnText}>{t.saveOfflineBtn}</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {activeTab === 'tutor' && (
          <View style={styles.section}>
            <Text style={styles.metaText}>
              {selectedCourse ? `${selectedCourse.code} — ${selectedCourse.title}` : t.noCourses}
            </Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              multiline
              placeholder={t.promptPlaceholder}
              value={tutorQuestion}
              onChangeText={setTutorQuestion}
            />
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleAskTutor}
              disabled={busy || !selectedCourse || !user}
            >
              <Text style={styles.primaryBtnText}>{t.askTutorBtn}</Text>
            </TouchableOpacity>
            {tutorAnswer ? (
              <View style={styles.card}>
                <Text style={styles.bodyText}>{tutorAnswer}</Text>
                {tutorCitations.map((cite, idx) => (
                  <Text key={idx} style={styles.citationText}>
                    • {cite}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        )}

        {activeTab === 'exam' && (
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleGenerateExam}
              disabled={busy || !selectedCourse || !user}
            >
              <Text style={styles.primaryBtnText}>{t.generateExamBtn}</Text>
            </TouchableOpacity>
            {sampleExam ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{sampleExam.title}</Text>
                {sampleExam.questions.map((q, idx) => (
                  <View key={q.id} style={styles.questionBox}>
                    <Text style={styles.courseTitle}>
                      {idx + 1}. {q.prompt}
                    </Text>
                    {q.options.map((opt, i) => (
                      <Text key={i} style={styles.metaText}>
                        - {opt}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        )}

        {activeTab === 'offline' && (
          <View style={styles.section}>
            {offlinePacks.length === 0 ? (
              <Text style={styles.emptyText}>{t.noOfflinePacks}</Text>
            ) : (
              offlinePacks.map((pack) => (
                <View key={pack.courseId} style={styles.card}>
                  <Text style={styles.courseCode}>{pack.courseCode}</Text>
                  <Text style={styles.courseTitle}>{pack.courseTitle}</Text>
                  <Text style={styles.metaText}>Saved: {pack.savedAtIso.slice(0, 10)}</Text>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        {(
          [
            ['catalog', t.tabCatalog],
            ['tutor', t.tabTutor],
            ['exam', t.tabExam],
            ['offline', t.tabOffline],
          ] as const
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.tabItem, activeTab === key && styles.tabItemActive]}
            onPress={() => setActiveTab(key)}
          >
            <Text style={[styles.tabLabel, activeTab === key && styles.tabLabelActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    backgroundColor: '#0F2D52',
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  subtitle: { color: '#99F6E4', fontSize: 12, marginTop: 2 },
  langButton: {
    borderWidth: 1,
    borderColor: '#5EEAD4',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  langButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  content: { flex: 1 },
  contentInner: { padding: 16, gap: 12 },
  section: { gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    padding: 14,
    gap: 8,
  },
  cardActive: { borderColor: '#0D9488', borderWidth: 2 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  courseCode: { fontSize: 12, fontWeight: '700', color: '#0D9488' },
  courseTitle: { fontSize: 15, fontWeight: '600', color: '#0F172A' },
  metaText: { fontSize: 13, color: '#475569' },
  bodyText: { fontSize: 14, color: '#1E293B', lineHeight: 20 },
  citationText: { fontSize: 12, color: '#0F766E' },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  textArea: { minHeight: 88, textAlignVertical: 'top' },
  primaryBtn: {
    backgroundColor: '#0F2D52',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#0D9488',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignSelf: 'flex-start',
  },
  secondaryBtnText: { color: '#0F766E', fontSize: 12, fontWeight: '600' },
  accountBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
  },
  accountEmail: { fontSize: 13, color: '#0F172A', fontWeight: '600' },
  signOutText: { fontSize: 13, color: '#B91C1C', fontWeight: '600' },
  statusBanner: {
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    padding: 10,
    borderRadius: 6,
    fontSize: 13,
  },
  spinner: { marginVertical: 4 },
  emptyText: { fontSize: 13, color: '#64748B', paddingVertical: 8 },
  questionBox: { paddingTop: 8, borderTopWidth: 1, borderTopColor: '#E2E8F0', gap: 4 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  tabItem: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  tabItemActive: { borderTopWidth: 2, borderTopColor: '#0F2D52' },
  tabLabel: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  tabLabelActive: { color: '#0F2D52' },
});

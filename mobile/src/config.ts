export const DEFAULT_API_BASE_URL = 'https://edutech-ethiopia.onrender.com';

export const MOBILE_CONFIG = {
  apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_BASE_URL,
  firebase: {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '',
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || 'gen-lang-client-0965405957.firebaseapp.com',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || 'gen-lang-client-0965405957',
    storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET || 'gen-lang-client-0965405957.firebasestorage.app',
    messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '480761002075',
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || '1:480761002075:web:e5432440a0ab706100277e',
    firestoreDatabaseId:
      process.env.EXPO_PUBLIC_FIREBASE_DATABASE_ID || 'ai-studio-e49497cb-f67e-43db-9152-cf89238f6153',
  },
} as const;

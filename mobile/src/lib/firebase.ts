import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { MOBILE_CONFIG } from '../config';

const firebaseApp = getApps().length > 0 ? getApp() : initializeApp({
  apiKey: MOBILE_CONFIG.firebase.apiKey,
  authDomain: MOBILE_CONFIG.firebase.authDomain,
  projectId: MOBILE_CONFIG.firebase.projectId,
  storageBucket: MOBILE_CONFIG.firebase.storageBucket,
  messagingSenderId: MOBILE_CONFIG.firebase.messagingSenderId,
  appId: MOBILE_CONFIG.firebase.appId,
});

export const mobileAuth = getAuth(firebaseApp);
export const mobileDb = getFirestore(firebaseApp, MOBILE_CONFIG.firebase.firestoreDatabaseId);

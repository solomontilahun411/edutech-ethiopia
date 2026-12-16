# EduTech Ethiopia — Mobile Companion (`mobile/`)

React Native + Expo TypeScript workspace sharing the Express backend REST API (`/api/health`, `/api/catalog/*`, `/api/ai/tutor`, `/api/ai/exam`, `/api/ai/grade-exam`, `/api/courses/:id/assignments`) and Firebase Authentication / Firestore project configuration.

## Setup & Run

```bash
cd mobile
cp .env.example .env
npm install
EXPO_PUBLIC_API_URL=https://edutech-ethiopia.onrender.com npx expo start
```

## Contract Verification

The REST client contract unit tests run directly from the repository root via Node's test runner without needing native mobile builds:

```bash
./node_modules/.bin/tsx --test mobile/src/lib/apiClient.test.ts
```

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || '').trim();
  if (fromEnv) return fromEnv;

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, '../../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as FirebaseAppletConfig;
      if (parsed.projectId?.trim()) {
        return parsed.projectId.trim();
      }
    }
  }

  throw new Error('Firebase projectId topilmadi (firebase-applet-config.json yoki FIREBASE_PROJECT_ID).');
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: loadFirebaseProjectId(),
    });

export const adminAuth = getAuth(adminApp);

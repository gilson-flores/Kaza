'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Explicit database ID is mandatory for Enterprise Firestore databases provisioned in AI Studio.
// Fallback preserves the provisioned database ID if OAuth setup rewrites firebase-applet-config.json without that field.
const rawConfig = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };
const firestoreDatabaseId =
  rawConfig.firestoreDatabaseId || 'ai-studio-d4e14e97-2a88-4f71-850c-f42988f9f5a9';

export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Configured Google Workspace scopes (requested incrementally only when syncing Google Sheets).
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

// Strictly in-memory OAuth access token cache (never persisted in localStorage/sessionStorage).
let cachedWorkspaceToken: string | null = null;

if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedWorkspaceToken = null;
    }
  });
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function requestSheetsAccessToken(forcePrompt = false): Promise<string> {
  if (cachedWorkspaceToken && !forcePrompt) {
    return cachedWorkspaceToken;
  }
  const sheetsProvider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    sheetsProvider.addScope(scope);
  }
  sheetsProvider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, sheetsProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Não foi possível obter autorização do Google Sheets.');
  }
  cachedWorkspaceToken = credential.accessToken;
  return cachedWorkspaceToken;
}

export function clearSheetsAccessToken() {
  cachedWorkspaceToken = null;
}

export async function logOut() {
  cachedWorkspaceToken = null;
  return signOut(auth);
}

let connectionTested = false;

export async function testConnection() {
  if (typeof window === 'undefined' || connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('the client is offline')) {
      console.error('Verifique a configuração do Firebase: cliente está offline.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

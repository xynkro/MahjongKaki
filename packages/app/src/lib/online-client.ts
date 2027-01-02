// The app's only link to Firebase. Imported lazily with the online screens.

import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, indexedDBLocalPersistence,
  initializeAuth, signInAnonymously,
} from 'firebase/auth';
import { connectFirestoreEmulator, disableNetwork, doc, enableNetwork, initializeFirestore, onSnapshot } from 'firebase/firestore';
import * as lite from 'firebase/firestore/lite';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type { GameAction } from '@mahjongkaki/game';
import type { RoomSetup, SeatView } from '@mahjongkaki/online';

// Public by design: access is controlled by firestore.rules and the Cloud Functions.
const app = initializeApp({
  apiKey: 'AIzaSyCLjugvubXs9FYNCtZNODCBEBvsxT7AWA0',
  authDomain: 'mahjongkaki-online.firebaseapp.com',
  projectId: 'mahjongkaki-online',
  appId: '1:20440280105:web:b57dba7f8add7d627e0038',
});

const EMULATOR = import.meta.env.VITE_FB_EMULATOR === '1';

// Explicit persistence and long polling: the defaults hang in an iOS WKWebView.
// Per-tab identity under the emulator, so two tabs can be two players.
const auth = initializeAuth(app, {
  persistence: EMULATOR ? browserSessionPersistence : [indexedDBLocalPersistence, browserLocalPersistence],
});
const firestore = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
const direct = lite.getFirestore(app); // plain requests, not the live connection: see watchSeat
const functions = getFunctions(app, 'asia-southeast1');

if (EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
  lite.connectFirestoreEmulator(direct, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

// Shared promise: two calls racing here would each create a user, and seat one phone twice.
let signingIn: Promise<void> | null = null;
function ensureSignedIn(): Promise<void> {
  signingIn ??= (async () => {
    await auth.authStateReady();
    if (!auth.currentUser) await signInAnonymously(auth);
  })().catch(e => { signingIn = null; throw e; });
  return signingIn;
}

// Long enough for a cold server; the default 70 s leaves a player stuck behind one lost request.
const CALL_TIMEOUT_MS = 15_000;
let lookSoon = () => {}; // set while a seat is being watched

async function call<T>(name: string, data: object): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('No answer in time.'), { code: 'functions/deadline-exceeded' })), CALL_TIMEOUT_MS);
  });
  try {
    // Signing in is inside the limit too: it can stall on the same bad line.
    const res = await Promise.race([ensureSignedIn().then(() => httpsCallable(functions, name)(data)), tooSlow]);
    return res.data as T;
  } finally {
    clearTimeout(timer);
    lookSoon(); // even a failed call may have reached the table
  }
}

export interface Seated { code: string; seat: number }

export const createRoom = (name: string, setup: RoomSetup) => call<Seated>('createRoom', { name, ...setup });
export const joinRoom = (code: string, name: string) => call<Seated>('joinRoom', { code, name });
export const setupRoom = (code: string, setup: RoomSetup) => call<{ applied: boolean }>('setupRoom', { code, setup });
export const startRoom = (code: string, setup?: RoomSetup) => call<unknown>('startRoom', { code, setup });
/** `seq` is the frame the move was made on; the server refuses it if the game has moved on. */
export const playMove = (code: string, action: GameAction, seq: number) => call<{ applied: boolean }>('playMove', { code, action, seq });
export const tickRoom = (code: string) => call<{ applied: boolean }>('tickRoom', { code });
export const readyUp = (code: string) => call<{ applied: boolean }>('readyUp', { code });
export const comeBack = (code: string) => call<{ applied: boolean }>('comeBack', { code });
export const leaveRoom = (code: string) => call<unknown>('leaveRoom', { code });
export const finishMatch = (code: string) => call<{ applied: boolean }>('finishMatch', { code });

// How long to go without news before asking. About 900 small reads an hour for each player.
const QUIET_MS = 4000;
const AFTER_CALL_MS = 1000;

/**
 * Follow one seat. null means this phone no longer has it.
 *
 * On an iPhone the live connection can die without an error, mostly after a trip out of the app
 * (firebase-js-sdk issue 10682): your taps still reach the table, but its news never reaches you.
 * So when it has been quiet, ask with a plain request, and if that knew more, restart the connection.
 */
export function watchSeat(code: string, seat: number, onView: (v: SeatView | null) => void, onError: (e: Error) => void) {
  const path = ['rooms', code, 'views', String(seat)] as const;
  let stopped = false;
  let latest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let restarting: Promise<void> | null = null;

  const askIn = (ms: number) => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void ask(), ms);
  };
  // Two sources, so either can be behind the other: only ever move forward.
  const hear = (json: string): boolean => {
    const view = JSON.parse(json) as SeatView;
    if (stopped || view.serverNow <= latest) return false;
    latest = view.serverNow;
    askIn(QUIET_MS);
    onView(view);
    return true;
  };
  const restart = () => {
    restarting ??= disableNetwork(firestore).then(() => enableNetwork(firestore)).catch(() => {}).finally(() => { restarting = null; });
  };
  const ask = async () => {
    if (document.hidden) return; // onVisible picks it up again
    askIn(QUIET_MS); // first, so one lost request can't end the checks
    try {
      const snap = await lite.getDoc(lite.doc(direct, ...path));
      if (snap.exists() && hear(snap.get('json'))) restart();
    } catch (e) {
      if (!stopped && (e as { code?: string }).code === 'permission-denied') onError(e as Error); // the seat has gone
    }
  };
  const onVisible = () => {
    if (document.hidden) return;
    restart();
    void ask();
  };

  const unsub = onSnapshot(doc(firestore, ...path), snap => {
    if (snap.exists()) hear(snap.get('json'));
    else if (!snap.metadata.fromCache) onView(null); // from cache it only means we're offline
  }, onError);
  document.addEventListener('visibilitychange', onVisible);
  lookSoon = () => askIn(AFTER_CALL_MS);
  askIn(QUIET_MS);

  return () => {
    stopped = true;
    lookSoon = () => {};
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    unsub();
  };
}

export function friendlyError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  if (err.code?.startsWith('functions/') && !['functions/internal', 'functions/unavailable', 'functions/deadline-exceeded'].includes(err.code) && err.message) {
    return err.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}

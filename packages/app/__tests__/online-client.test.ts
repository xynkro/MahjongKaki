// An iPhone's live connection can go quiet without an error while the game carries on.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  live: (_snap: unknown) => {}, stored: '', hang: false, denied: false, reads: 0, restarts: 0,
}));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({
  initializeAuth: () => ({ authStateReady: async () => {}, currentUser: {} }),
  indexedDBLocalPersistence: {}, browserLocalPersistence: {}, browserSessionPersistence: {},
  connectAuthEmulator: () => {}, signInAnonymously: async () => {},
}));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), connectFunctionsEmulator: () => {}, httpsCallable: () => async () => ({ data: { applied: true } }) }));
vi.mock('firebase/firestore', () => ({
  initializeFirestore: () => ({}), connectFirestoreEmulator: () => {}, doc: () => ({}),
  onSnapshot: (_ref: unknown, next: (s: unknown) => void) => { fake.live = next; return () => {}; },
  disableNetwork: async () => { fake.restarts++; }, enableNetwork: async () => {},
}));
vi.mock('firebase/firestore/lite', () => ({
  getFirestore: () => ({}), connectFirestoreEmulator: () => {}, doc: () => ({}),
  getDoc: () => { fake.reads++; if (fake.denied) return Promise.reject({ code: 'permission-denied' }); return fake.hang ? new Promise(() => {}) : Promise.resolve(snap(fake.stored)); },
}));

const snap = (json: string | null, fromCache = false) => ({ exists: () => json !== null, get: () => json, metadata: { fromCache } });
const at = (serverNow: number) => JSON.stringify({ serverNow });
let doc: EventTarget & { hidden: boolean };
let seen: (number | null)[], errors: unknown[], stop: () => void;

beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(fake, { stored: at(1), hang: false, denied: false, reads: 0, restarts: 0 });
  doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', doc);
  seen = []; errors = [];
  const { watchSeat } = await import('../src/lib/online-client');
  stop = watchSeat('ABCD', 0, v => seen.push(v && v.serverNow), e => errors.push(e));
  fake.live(snap(at(1)));
});
afterEach(() => { stop(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('finds news the live connection missed, and restarts it', async () => {
  fake.stored = at(2);
  await vi.advanceTimersByTimeAsync(4100);
  expect([seen, fake.restarts]).toEqual([[1, 2], 1]);
});

it('looks within a second or so of your own tap', async () => {
  const { startRoom } = await import('../src/lib/online-client');
  await startRoom('ABCD');
  fake.stored = at(2);
  await vi.advanceTimersByTimeAsync(1100);
  expect(seen).toEqual([1, 2]);
});

it('leaves a healthy connection alone and never goes back in time', async () => {
  fake.live(snap(at(3)));
  await vi.advanceTimersByTimeAsync(9000); // the plain reads still say 1
  expect([seen, fake.restarts]).toEqual([[1, 3], 0]);
});

it('keeps checking when a request hangs', async () => {
  fake.hang = true;
  await vi.advanceTimersByTimeAsync(4100);
  fake.hang = false; fake.stored = at(2);
  await vi.advanceTimersByTimeAsync(4100);
  expect(seen).toEqual([1, 2]);
});

it('rests while the app is hidden and catches up on return', async () => {
  doc.hidden = true;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fake.reads).toBe(0);
  fake.stored = at(2); doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(10);
  expect(seen).toEqual([1, 2]);
});

it('only gives up the seat when the server says so, not when offline', () => {
  fake.live(snap(null, true));
  expect(seen).toEqual([1]);
  fake.live(snap(null));
  expect(seen).toEqual([1, null]);
});

it('hears that the seat has gone even when the live connection is dead', async () => {
  fake.denied = true;
  await vi.advanceTimersByTimeAsync(4100);
  expect(errors).toEqual([{ code: 'permission-denied' }]);
});

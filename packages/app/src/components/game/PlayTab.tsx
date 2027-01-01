import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  type GameState,
  type ClaimAction,
  type Claim,
  createGame,
  applyAction,
  getAvailableActions,
  pickClaim,
} from '@mahjongkaki/game';
import { ALL_PROFILES, aiDecide } from '@mahjongkaki/ai';
import { GameSetup, type SpeedSetting, type MatchConfig } from './GameSetup';
import { GameBoard, type Taken } from './GameBoard';
import { ClaimOverlay } from './ClaimOverlay';
import { GameOptions } from './GameOptions';
import { coachClaim } from '../../lib/coach';
import { useDisplay } from '../../lib/display';
import { kakiNames } from '../../lib/kaki';
import { RoundResult } from './RoundResult';
import { STAKE_PRESETS } from '@mahjongkaki/engine';
import { Scoreboard, points } from './Scoreboard';
import { type MatchState, newMatch, advanceMatch, handDeltas } from './match';
import { db } from '../../lib/db';
import { getRules } from '../../lib/settings';
import { consumeLinkedRoom, peekLinkedRoom, savedRoom } from '../../lib/room-link';

// Lazy so Firebase only loads for people who play online; solo stays offline and light.
const OnlinePlay = lazy(() => import('../online/OnlinePlay').then(m => ({ default: m.OnlinePlay })));

const SPEED_MS: Record<SpeedSetting, number> = { slow: 2000, normal: 1000, fast: 400, instant: 50 };

type PlayView = 'setup' | 'playing' | 'result' | 'matchover' | 'online';

function startHand(match: MatchState): GameState {
  const gs = createGame(match.humanSeat, match.dealerSeat, match.prevailingWind, match.rules);
  gs.roundNumber = match.handNo;
  return gs;
}

export function PlayTab() {
  const { coach, showDeal } = useDisplay();
  const [linkedRoom] = useState(peekLinkedRoom);
  const [linkOpen, setLinkOpen] = useState(true);
  useEffect(consumeLinkedRoom, []);
  const [view, setView] = useState<PlayView>(linkedRoom || savedRoom() ? 'online' : 'setup');
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [deltas, setDeltas] = useState<number[] | null>(null);
  const [resumeChecked, setResumeChecked] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  // The deal intro is playing: hold the AI until it finishes.
  const [dealing, setDealing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const profile = match
    ? ALL_PROFILES.find(p => p.difficulty === match.difficulty) ?? ALL_PROFILES[1]
    : ALL_PROFILES[1];
  const speedMs = match ? SPEED_MS[match.speed] : SPEED_MS.normal;

  // --- Persistence (whole match + current hand) ---
  const saveIdRef = useRef<number | null>(null);
  const latestRef = useRef<{ gs: GameState | null; match: MatchState | null; view: PlayView }>({
    gs: null, match: null, view: 'setup',
  });
  const takenRef = useRef<Taken | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** `deltas` marks a finished hand: the match has already moved on, and only the result is left to show. */
  async function persistSave(gs: GameState, m: MatchState, deltas?: number[]) {
    try {
      const payload = {
        state: JSON.stringify({ game: gs, match: m, deltas, taken: takenRef.current }),
        difficulty: m.difficulty, speed: m.speed, isActive: 1 as const, updatedAt: Date.now(),
      };
      if (saveIdRef.current != null) {
        await db.gameSaves.update(saveIdRef.current, payload);
      } else {
        await db.gameSaves.where('isActive').equals(1).modify({ isActive: 0 });
        saveIdRef.current = await db.gameSaves.add({ ...payload, createdAt: Date.now() });
      }
    } catch { /* best-effort */ }
  }

  function flushSave() {
    const { gs, match: m, view: v } = latestRef.current;
    if (v === 'playing' && gs && m && gs.phase !== 'finished') void persistSave(gs, m);
  }

  async function endSave() {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const id = saveIdRef.current;
    saveIdRef.current = null;
    if (id != null) { try { await db.gameSaves.delete(id); } catch { /* ignore */ } }
  }

  // Resume on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const save = await db.gameSaves.where('isActive').equals(1).last();
        if (!cancelled && save && !linkedRoom && !savedRoom()) {
          const parsed = JSON.parse(save.state);
          const gs: GameState | undefined = parsed?.game;
          const m: MatchState | undefined = parsed?.match;
          if (gs && m && Array.isArray(gs.hands) && gs.phase && gs.phase !== 'finished') {
            saveIdRef.current = save.id ?? null;
            takenRef.current = parsed.taken ?? null;
            setMatch(m);
            setGameState(gs);
            setView('playing');
          } else if (gs && m && gs.phase === 'finished' && Array.isArray(parsed.deltas)) {
            saveIdRef.current = save.id ?? null;
            setMatch(m);
            setGameState(gs);
            setDeltas(parsed.deltas);
            setView('result');
          } else if (save.id != null) {
            await db.gameSaves.delete(save.id); // old/finished/corrupt
          }
        }
      } catch { /* start fresh */ }
      if (!cancelled) setResumeChecked(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Mirror latest + autosave (debounced) while playing.
  useEffect(() => {
    latestRef.current = { gs: gameState, match, view };
    if (view === 'playing' && gameState && match && gameState.phase !== 'finished') {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushSave, 400);
    }
  }, [gameState, match, view]);

  // Flush on hide / unmount.
  useEffect(() => {
    window.addEventListener('pagehide', flushSave);
    const onHide = () => { if (document.visibilityState === 'hidden') flushSave(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      document.removeEventListener('visibilitychange', onHide);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      flushSave();
    };
  }, []);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  async function handleStart(config: MatchConfig) {
    await endSave();
    const m = newMatch(config, getRules());
    const gs = startHand(m);
    takenRef.current = null;
    setMatch(m);
    setGameState(gs);
    setDeltas(null);
    setDealing(showDeal);
    setView('playing');
    void persistSave(gs, m);
  }

  // Game loop + end-of-hand handling.
  useEffect(() => {
    if (!gameState || !match || view !== 'playing' || confirmEnd || dealing || optionsOpen) return; // paused behind the confirm, the deal or Options
    if (timerRef.current) clearTimeout(timerRef.current);

    if (gameState.phase === 'finished') {
      const d = handDeltas(gameState, match.stakeIndex);
      const next = advanceMatch(match, d, gameState.winner);
      // Saved straight away, so closing the app on the result never loses the match.
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      void persistSave(gameState, next, d);
      // Let the winning call land on the table before the scores come up.
      timerRef.current = setTimeout(() => {
        setDeltas(d);
        setMatch(next);
        setView('result');
      }, match.speed === 'instant' ? 0 : 1500);
      return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }

    const isHumanTurn = gameState.currentPlayer === gameState.humanSeat;

    if (gameState.phase === 'draw') {
      timerRef.current = setTimeout(() => {
        setGameState(prev => (prev ? applyAction(prev, { type: 'auto_draw' }) : prev));
      }, isHumanTurn ? 100 : speedMs);
      return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }

    if (gameState.phase === 'discard' && !isHumanTurn) {
      timerRef.current = setTimeout(() => {
        setGameState(prev => (prev ? applyAction(prev, aiDecide(prev, prev.currentPlayer, profile)) : prev));
      }, speedMs);
      return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }

    if (gameState.phase === 'claim') {
      const humanClaims = gameState.pendingClaims.filter(c => c.player === gameState.humanSeat);
      if (humanClaims.length === 0) {
        timerRef.current = setTimeout(resolveAiClaims, speedMs);
        return () => { if (timerRef.current) clearTimeout(timerRef.current); };
      }
    }
  }, [gameState, match, view, confirmEnd, dealing, optionsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  function resolveAiClaims() {
    setGameState(prev => {
      if (!prev) return prev;
      const accepted: ClaimAction[] = [];
      for (let seat = 0; seat < 4; seat++) {
        if (seat === prev.humanSeat) continue;
        const action = aiDecide(prev, seat, profile);
        if (action.type === 'claim') accepted.push(action);
      }
      if (accepted.length === 0) return applyAction(prev, { type: 'skip_claim' });
      return applyAction(prev, pickClaim(accepted, prev.lastDiscard!.player)!);
    });
  }

  function handleDiscard(tile: number) {
    setGameState(prev => (prev ? applyAction(prev, { type: 'discard', tile }) : prev));
  }
  function handleDeclareKong(tile: number) {
    setGameState(prev => (prev ? applyAction(prev, { type: 'declare_kong', tile }) : prev));
  }
  function handleTsumo() {
    setGameState(prev => (prev ? applyAction(prev, { type: 'claim', claimType: 'win', player: prev.humanSeat, tilesFromHand: [] }) : prev));
  }
  function handleClaim(claim: Claim) {
    setGameState(prev => {
      if (!prev) return prev;
      const all: ClaimAction[] = [{ type: 'claim', claimType: claim.claimType, player: claim.player, tilesFromHand: claim.tilesFromHand }];
      for (let seat = 0; seat < 4; seat++) {
        if (seat === prev.humanSeat) continue;
        const action = aiDecide(prev, seat, profile);
        if (action.type === 'claim') all.push(action);
      }
      return applyAction(prev, pickClaim(all, prev.lastDiscard!.player)!);
    });
  }
  function handleSkipClaim() { resolveAiClaims(); }

  function nextHand() {
    if (!match) return;
    const gs = startHand(match);
    takenRef.current = null;
    setGameState(gs);
    setDeltas(null);
    setDealing(showDeal);
    setView('playing');
    void persistSave(gs, match);
  }

  /** Step away with the hand saved; Play offers it again. */
  function pauseGame() {
    flushSave();
    setConfirmEnd(false);
    setView('setup');
  }

  function endMatch() {
    void endSave();
    setConfirmEnd(false);
    setView('matchover');
  }

  function newMatchSetup() {
    void endSave();
    setMatch(null);
    setGameState(null);
    setDeltas(null);
    setView('setup');
  }

  if (!resumeChecked) {
    return <div className="h-full flex items-center justify-center text-slate-500 text-sm">Loading…</div>;
  }

  if (view === 'online') {
    return (
      <Suspense fallback={<div className="h-full flex items-center justify-center text-slate-500 text-sm">Loading…</div>}>
        <OnlinePlay initialCode={linkOpen ? linkedRoom : null} onExit={() => { setLinkOpen(false); setView('setup'); }} />
      </Suspense>
    );
  }

  if (view === 'setup' || !match) {
    const paused = match && gameState;
    return <div className="px-4 pt-4"><GameSetup onStart={handleStart} onOnline={() => setView('online')} onResume={paused ? () => setView('playing') : undefined} /></div>;
  }

  const names = kakiNames(match.humanSeat);
  const stakeBase = match.stakeIndex < 0 ? 1 : STAKE_PRESETS[match.stakeIndex].base;

  if (view === 'matchover') {
    const top = Math.max(...match.totals);
    const youWon = top > 0 && match.totals[match.humanSeat] === top;
    return (
      <div className="space-y-4 px-4 pt-4 pb-4">
        <section className="card anim-rise p-6 text-center">
          <h2 className={`text-2xl font-bold mb-1 ${youWon ? 'text-emerald-400' : 'text-slate-200'}`}>
            {youWon ? 'You finished on top' : 'Match over'}
          </h2>
          <p className="text-slate-400 text-xs">{match.handNo - 1} hands played</p>
        </section>
        <div className="anim-rise" style={{ animationDelay: '80ms' }}>
          <Scoreboard match={match} amount={match.stakeIndex < 0 ? points : undefined} names={names} stakeBase={stakeBase} />
        </div>
        <button
          onClick={newMatchSetup}
          className="anim-rise w-full min-h-[48px] btn-primary text-base font-semibold rounded-xl"
          style={{ animationDelay: '160ms' }}
        >
          New Match
        </button>
      </div>
    );
  }

  if (view === 'result' && gameState) {
    return (
      <div className="px-4 pt-4">
        <RoundResult
          state={gameState}
          match={match}
          deltas={deltas ?? [0, 0, 0, 0]}
          amount={match.stakeIndex < 0 ? points : undefined}
          stakeBase={stakeBase}
          names={names}
          onNextHand={nextHand}
          onEndMatch={endMatch}
        />
      </div>
    );
  }

  if (!gameState) return null;

  const fast = match.speed === 'fast' || match.speed === 'instant';
  const setFast = (on: boolean) => setMatch(m => (m ? { ...m, speed: on ? 'fast' : 'normal' } : m));

  const humanActions = getAvailableActions(gameState, gameState.humanSeat);
  const humanClaims = gameState.phase === 'claim'
    ? gameState.pendingClaims.filter(c => c.player === gameState.humanSeat)
    : [];
  const showClaimOverlay = gameState.phase === 'claim' && humanClaims.length > 0 && gameState.lastDiscard !== null;

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-hidden">
        <GameBoard
          state={gameState}
          availableActions={humanActions}
          onDiscard={handleDiscard}
          onDeclareKong={handleDeclareKong}
          onTsumo={handleTsumo}
          onQuit={() => setConfirmEnd(true)}
          instant={match.speed === 'instant'}
          purse={{ totals: match.totals, base: stakeBase, points: match.stakeIndex < 0 }}
          dealIntro={dealing}
          onDealDone={() => setDealing(false)}
          fast={fast}
          onToggleFast={() => setFast(!fast)}
          onOptions={() => setOptionsOpen(true)}
          takenRef={takenRef}
        />
      </div>
      {showClaimOverlay && (
        <ClaimOverlay
          claims={humanClaims}
          lastDiscardTile={gameState.lastDiscard!.tile}
          onClaim={handleClaim}
          onSkip={handleSkipClaim}
          tip={coach ? coachClaim(gameState.hands[gameState.humanSeat], gameState.melds[gameState.humanSeat], humanClaims) : null}
        />
      )}
      {optionsOpen && (
        <div className="app-full z-50 bg-bg flex flex-col" role="dialog" aria-modal="true" aria-label="Game options">
          <div className="flex-1 overflow-y-auto px-4" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}>
            <div className="max-w-lg mx-auto pb-4">
              <h2 className="font-display text-[26px] text-ink mb-3">Options</h2>
              <GameOptions inGame matchRules={gameState.rules} fast={fast} onFast={setFast} />
            </div>
          </div>
          <div className="border-t border-line bg-surface px-4 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
            <button autoFocus onClick={() => setOptionsOpen(false)} className="btn-primary w-full max-w-lg mx-auto block h-12 rounded-xl text-[16px] font-semibold">Back to the game</button>
          </div>
        </div>
      )}
      {confirmEnd && (
        <div className="app-full z-50 flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="end-match-title" className="card anim-pop w-full max-w-sm p-6 text-center space-y-4">
            <h2 id="end-match-title" className="font-display text-2xl text-slate-100">Leave the table?</h2>
            <p className="text-sm text-slate-300">Save it to pick up this hand later, or end the match and see the totals. Ending loses the hand in progress.</p>
            <button type="button" onClick={pauseGame} className="w-full min-h-[44px] btn-primary rounded-xl text-sm font-semibold">Save and leave</button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                className="min-h-[44px] btn-ghost rounded-xl text-sm font-medium"
              >
                Keep playing
              </button>
              <button
                type="button"
                onClick={endMatch}
                className="min-h-[44px] text-sm font-medium text-red-300 bg-red-900/40 rounded-xl active:bg-red-900/60"
              >
                End match
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

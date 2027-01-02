import { useEffect, useRef, useState } from 'react';
import type { Claim } from '@mahjongkaki/game';
import { GameBoard } from '../game/GameBoard';
import { ClaimOverlay } from '../game/ClaimOverlay';
import { RoundResult } from '../game/RoundResult';
import { Scoreboard, points } from '../game/Scoreboard';
import { HouseRules, ROOM_RULES, RulesSummary, SHOOTER_MODES } from '../game/HouseRules';
import { OptionsSheet } from '../game/OptionsSheet';
import { STAKE_PRESETS, formatCurrency as money } from '@mahjongkaki/engine';
import { ALL_PROFILES } from '@mahjongkaki/ai';
import { cleanSetup, type RoomSetup } from '@mahjongkaki/online';
import { haptics, sound } from '../../lib/haptics';
import { getRules } from '../../lib/settings';
import { consumeLinkedRoom, peekLinkedRoom, roomLink, savedRoom, saveRoom } from '../../lib/room-link';
import { createRoom, finishMatch, friendlyError, joinRoom, leaveRoom, readyUp, setupRoom, startRoom } from '../../lib/online-client';
import { useSeat } from './useSeat';

const NAME_KEY = 'mk_nick';
const SETUP_KEY = 'mk_room_setup';

/** What you hosted with last time; your own house rules the first time. */
function savedSetup(): RoomSetup {
  const mine = { rules: getRules() };
  try {
    const last = JSON.parse(localStorage.getItem(SETUP_KEY) ?? 'null');
    if (!last) return cleanSetup(mine);
    // Only what the lobby can change is remembered, so a later change in Settings still counts.
    const kept = Object.fromEntries(ROOM_RULES.filter(k => last.rules && k in last.rules).map(k => [k, last.rules[k]]));
    return cleanSetup({ ...last, rules: { ...mine.rules, ...kept } });
  } catch { return cleanSetup(mine); }
}

function savedName(): string {
  try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; }
}

function keepNick(nick: string) {
  try { localStorage.setItem(NAME_KEY, nick); } catch { /* re-typed next time */ }
}

export function OnlinePlay() {
  const [initialCode] = useState(peekLinkedRoom); // opened from a friend's invite link
  const [seated, setSeated] = useState<{ code: string; seat: number } | null>(null);
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState(initialCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async (attempt: () => Promise<{ code: string; seat: number }>) => {
    setBusy(true);
    setError(null);
    try {
      const s = await attempt();
      saveRoom(s.code);
      consumeLinkedRoom(); // kept until now, so the code survives a look at another tab
      setSeated(s);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const keepName = () => keepNick(name.trim());

  // Back into a room this phone is still in. joinRoom gives a seated player their own seat back.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const saved = savedRoom();
    const nick = savedName();
    if (saved && nick && (!initialCode || initialCode === saved)) {
      setBusy(true);
      joinRoom(saved, nick)
        .then(s => { consumeLinkedRoom(); setSeated(s); })
        .catch(e => {
          // Forget the room only if it has gone. On a bad connection, leave the code in so Join tries again.
          if (['functions/not-found', 'functions/failed-precondition'].includes((e as { code?: string }).code ?? '')) saveRoom(null);
          else { setCode(saved); setError(friendlyError(e)); }
        })
        .finally(() => setBusy(false));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (busy && !seated && savedRoom()) {
    return <div className="h-full flex items-center justify-center text-slate-500 text-sm">Finding your seat…</div>;
  }

  if (seated) {
    return <Room code={seated.code} seat={seated.seat} onLeft={() => { saveRoom(null); setSeated(null); setCode(''); }} />;
  }

  const canName = name.trim().length > 0;
  return (
    <div className="px-4 pt-4 pb-4 space-y-4">
      <div>
        <h2 className="page-title">Play with friends</h2>
        <div className="page-title-rule" />
        <p className="mt-2 text-mute">A private room for up to four. You choose the house rules and the stakes, and AI fills empty seats.</p>
      </div>

      <section className="card p-4 space-y-2">
        <label htmlFor="nick" className="section-title block">Your nickname</label>
        <input
          id="nick"
          value={name}
          maxLength={16}
          autoComplete="off"
          onChange={e => setName(e.target.value)}
          className="w-full min-h-[44px] rounded-lg bg-slate-900/60 border border-slate-700/60 px-3 text-base text-slate-100 outline-none focus:border-amber-400/60"
          placeholder="What friends call you"
        />
      </section>

      <section className="card p-4 space-y-3">
        <h3 className="section-title">Join a room</h3>
        <div className="flex gap-2">
          <input
            aria-label="Room code"
            value={code}
            maxLength={4}
            autoCapitalize="characters"
            autoComplete="off"
            onChange={e => setCode(e.target.value.toUpperCase())}
            className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-slate-900/60 border border-slate-700/60 px-3 text-lg tracking-[0.3em] text-center text-slate-100 outline-none focus:border-amber-400/60"
            placeholder="CODE"
          />
          <button
            type="button"
            disabled={busy || !canName || code.trim().length !== 4}
            onClick={() => { haptics.select(); keepName(); void enter(() => joinRoom(code.trim(), name.trim())); }}
            className="min-h-[44px] px-5 btn-primary rounded-lg text-sm font-semibold disabled:opacity-40"
          >
            Join
          </button>
        </div>
      </section>

      <button
        type="button"
        disabled={busy || !canName}
        onClick={() => { haptics.success(); keepName(); void enter(async () => createRoom(name.trim(), savedSetup())); }}
        className="w-full min-h-[52px] btn-gold rounded-xl text-base font-semibold disabled:opacity-40"
      >
        {busy ? 'One moment…' : 'Create a room'}
      </button>

      {error && <p role="alert" className="text-sm text-red-300 text-center">{error}</p>}

      <p className="text-xs text-slate-500 leading-relaxed">
        Just for fun. Scores are points or pretend money, nothing is paid, and it isn&apos;t for playing for money.
        Your nickname and moves go through our server for this game, and are deleted automatically within about two days.
      </p>
    </div>
  );
}

/** What a 1-tai win off a throw costs at this stake, as calculatePayout works it out. */
function oneTai(base: number, mode: RoomSetup['rules']['shooterMode'], inPoints: boolean): string {
  const cost = (n: number) => (inPoints ? `${n} ${n === 1 ? 'point' : 'points'}` : money(n));
  const unit = base * 2;
  if (mode === 'shooterPaysAll') return `A 1-tai win costs the shooter ${cost(unit * 4)} and the others nothing. Each extra tai doubles it.`;
  const [thrower, others] = mode === 'halfShooter' ? [3, 0.5] : [2, 1];
  return `A 1-tai win costs the shooter ${cost(unit * thrower)} and the others ${cost(unit * others)} each. Each extra tai doubles it.`;
}

const LEVEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };

function Room({ code, seat, onLeft }: { code: string; seat: number; onLeft: () => void }) {
  const s = useSeat(code, seat);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [sent, setSent] = useState(false);
  const [readyError, setReadyError] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null); // the new nickname being typed, or null
  const { view, game } = s;
  const [options, setOptions] = useState(false);
  const [editRules, setEditRules] = useState(false);
  const [setup, setSetup] = useState<RoomSetup | null>(null); // the host's choices; null until they change one
  const sending = useRef<RoomSetup | null>(null);

  // One at a time and always the latest, so quick taps can't land out of order.
  const choose = (next: RoomSetup) => {
    setSetup(next);
    try { localStorage.setItem(SETUP_KEY, JSON.stringify(next)); } catch { /* chosen again next time */ }
    const idle = sending.current === null;
    sending.current = next;
    if (!idle) return;
    void (async () => {
      for (let sent: RoomSetup | null = null; sent !== sending.current;) {
        sent = sending.current!;
        await setupRoom(code, sent).catch(() => { /* Start sends them again */ });
      }
      sending.current = null;
    })();
  };

  useEffect(() => { if (s.lost) onLeft(); }, [s.lost]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSent(false); }, [view?.progress.handNo, view?.stage]);
  const left = view?.waitingOn.includes(seat) ? s.secondsLeft : null;
  useEffect(() => { if (left !== null && left > 0 && left <= 5) sound.tick(); }, [left]);

  const leave = () => {
    setConfirmLeave(false);
    leaveRoom(code).catch(() => { /* the deadline hands the seat to the AI anyway */ });
    onLeft();
  };

  if (!view) {
    return <div className="h-full flex items-center justify-center text-slate-500 text-sm">Finding your seat…</div>;
  }

  const me = view.players[seat];
  const names = view.players.map((p, i) => (i === seat ? 'You' : p.name));
  // The room scores in points. With a stake, show them as that much pretend money.
  // Once dealt, only the server's word counts: a late change here never reached it.
  const room = (view.stage === 'lobby' ? setup : null) ?? view.setup ?? cleanSetup(null);
  const inPoints = room.stakeIndex < 0;
  const base = inPoints ? 1 : STAKE_PRESETS[room.stakeIndex].base;
  const worth = (n: number) => Math.round(n * base * 100) / 100;
  const progress = { ...view.progress, totals: view.progress.totals.map(worth) as typeof view.progress.totals, humanSeat: seat };
  const scoring = { amount: inPoints ? points : undefined, stakeBase: base, names };

  const leaveDialog = confirmLeave && (
    <div className="app-full z-50 flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="leave-title" className="card anim-pop w-full max-w-sm p-6 text-center space-y-4">
        <h2 id="leave-title" className="font-display text-2xl text-slate-100">Leave this room?</h2>
        <p className="text-sm text-slate-300">An AI takes your seat, and you can&apos;t rejoin this game.</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setConfirmLeave(false)} className="min-h-[44px] btn-ghost rounded-xl text-sm font-medium">Stay</button>
          <button type="button" onClick={leave} className="min-h-[44px] text-sm font-medium text-red-300 bg-red-900/40 rounded-xl active:bg-red-900/60">Leave</button>
        </div>
      </div>
    </div>
  );

  if (view.stage === 'lobby') {
    const humans = view.players.filter(p => !p.isAi).length;
    const rename = async () => {
      const nick = draft!.trim();
      setSent(true);
      setReadyError(null);
      try {
        await joinRoom(code, nick); // already seated: the server keeps the seat and takes the new name
        keepNick(nick);
        setDraft(null);
      } catch (e) {
        setReadyError(friendlyError(e));
      } finally {
        setSent(false);
      }
    };
    const share = async () => {
      haptics.select();
      const url = roomLink(code);
      try {
        if (navigator.share) await navigator.share({ title: 'MahjongKaki', text: `Join my mahjong room: ${code}`, url });
        else await navigator.clipboard.writeText(url);
      } catch { /* cancelled the share sheet */ }
    };
    return (
      <div className="px-4 pt-4 pb-4 space-y-4">
        <section className="card anim-rise p-6 text-center">
          <p className="section-title">Room code</p>
          <p className="font-display text-5xl tracking-[0.2em] text-slate-50 mt-2 pl-[0.2em]">{code}</p>
          <button type="button" onClick={() => void share()} className="mt-4 min-h-[44px] px-6 btn-ghost rounded-xl text-sm font-medium">Invite friends</button>
        </section>
        <section className="card p-4">
          <h3 className="section-title mb-2">At the table</h3>
          <ul className="space-y-2">
            {view.players.map((p, i) => (
              <li key={i} className="flex items-center justify-between text-sm min-h-[28px]">
                <span className={`min-w-0 truncate ${p.isAi ? 'text-slate-500' : 'text-slate-100'}`}>{i === seat ? `${p.name} (you)` : p.isAi ? 'Empty: AI plays' : p.name}</span>
                {p.isHost && <span className="text-xs text-amber-400">Host</span>}
              </li>
            ))}
          </ul>
          {draft === null ? (
            <button type="button" onClick={() => setDraft(me.name)} className="mt-3 min-h-[44px] w-full btn-ghost rounded-xl text-sm font-medium">Change my name</button>
          ) : (
            <form onSubmit={e => { e.preventDefault(); void rename(); }} className="mt-3 flex gap-2">
              <input
                aria-label="Your nickname"
                autoFocus
                value={draft}
                maxLength={16}
                autoComplete="off"
                onChange={e => setDraft(e.target.value)}
                className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-slate-900/60 border border-slate-700/60 px-3 text-base text-slate-100 outline-none focus:border-amber-400/60"
              />
              <button type="submit" disabled={sent || !draft.trim()} className="min-h-[44px] px-5 btn-primary rounded-lg text-sm font-semibold disabled:opacity-40">Save</button>
            </form>
          )}
        </section>
        {me.isHost ? (
          <fieldset disabled={sent} className="card min-w-0 p-4">
            <h3 className="section-title mb-1">What are you playing?</h3>
            <div className="py-2">
              <div className="text-sm text-slate-200">Stakes</div>
              <div className="mb-2 text-xs leading-snug text-slate-500">Pretend money, to see who is up. Nothing is ever paid.</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[{ label: 'Points' }, ...STAKE_PRESETS].map((p, i) => (
                  <button key={p.label} type="button" aria-pressed={room.stakeIndex === i - 1} onClick={() => { haptics.select(); choose({ ...room, stakeIndex: i - 1 }); }}
                    className={`seg min-h-[44px] px-1 text-[13px] ${room.stakeIndex === i - 1 ? 'seg-on' : 'seg-off'}`}>{p.label}</button>
                ))}
              </div>
            </div>
            <div className="py-2">
              <div className="text-sm text-slate-200">Shooter pays</div>
              <div className="mb-2 text-xs leading-snug text-slate-500">The shooter is whoever threw the winning tile. Half: the others pay half.</div>
              <div className="grid grid-cols-3 gap-1.5">
                {SHOOTER_MODES.map(m => (
                  <button key={m.value} type="button" aria-pressed={room.rules.shooterMode === m.value} onClick={() => { haptics.select(); choose({ ...room, rules: { ...room.rules, shooterMode: m.value } }); }}
                    className={`seg min-h-[44px] px-1 text-[13px] ${room.rules.shooterMode === m.value ? 'seg-on' : 'seg-off'}`}>{m.label}</button>
                ))}
              </div>
              <p className="mt-2 text-xs leading-snug text-slate-400" aria-live="polite">{oneTai(base, room.rules.shooterMode, inPoints)}</p>
            </div>
            {humans < 4 && (
              <div className="py-2">
                <div className="mb-2 text-sm text-slate-200">How strong is the AI?</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ALL_PROFILES.map(p => (
                    <button key={p.difficulty} type="button" aria-pressed={room.difficulty === p.difficulty} onClick={() => { haptics.select(); choose({ ...room, difficulty: p.difficulty }); }}
                      className={`seg min-h-[44px] px-1 text-[13px] ${room.difficulty === p.difficulty ? 'seg-on' : 'seg-off'}`}>{LEVEL[p.difficulty]}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="pt-2 text-sm text-slate-200">House rules</div>
            {editRules ? <HouseRules shooter={false} rules={room.rules} set={change => choose({ ...room, rules: { ...room.rules, ...change } })} /> : <RulesSummary rules={room.rules} />}
            <button type="button" aria-expanded={editRules} onClick={() => { haptics.tap(); setEditRules(e => !e); }} className="mt-2 min-h-[44px] w-full btn-ghost rounded-xl text-sm font-medium">{editRules ? 'Done' : 'Change the house rules'}</button>
          </fieldset>
        ) : (
          <section className="card p-4">
            <h3 className="section-title mb-1">What you&apos;re playing</h3>
            <p className="text-sm font-semibold text-slate-100">{inPoints ? 'Points' : `${STAKE_PRESETS[room.stakeIndex].label}, in pretend money`}</p>
            <p className="text-xs text-slate-400">{oneTai(base, room.rules.shooterMode, inPoints)}</p>
            <RulesSummary rules={room.rules} />
            <p className="text-xs text-slate-500">The host can change these until the game starts.</p>
          </section>
        )}
        {s.error && <p role="alert" className="text-sm text-red-300 text-center">{s.error}</p>}
        {me.isHost ? (
          <button
            type="button"
            disabled={sent}
            onClick={() => { haptics.success(); setSent(true); setReadyError(null); startRoom(code, setup ?? undefined).catch(e => { setSent(false); setReadyError(friendlyError(e)); }); }}
            className="w-full min-h-[52px] btn-primary rounded-xl text-base font-semibold disabled:opacity-40"
          >
            {sent ? 'One moment…' : humans === 4 ? 'Start' : `Start with ${4 - humans} AI`}
          </button>
        ) : (
          <p className="text-sm text-slate-300 text-center">Waiting for the host to start…</p>
        )}
        {readyError && <p role="alert" className="text-sm text-red-300 text-center">{readyError}</p>}
        <button type="button" onClick={leave} className="w-full min-h-[44px] text-sm text-slate-400 active:text-slate-200">Leave room</button>
      </div>
    );
  }

  if (view.stage === 'over') {
    const leader = view.progress.totals.indexOf(Math.max(...view.progress.totals));
    return (
      <div className="space-y-4 px-4 pt-4 pb-4">
        <section className="card anim-rise p-6 text-center">
          <h2 className={`text-2xl font-bold mb-1 ${leader === seat ? 'text-emerald-400' : 'text-slate-200'}`}>
            {leader === seat ? 'You came out ahead!' : `${names[leader]} came out ahead`}
          </h2>
          <p className="text-slate-400 text-xs">{view.progress.handNo - 1} {view.progress.handNo === 2 ? 'hand' : 'hands'} played</p>
        </section>
        <Scoreboard match={progress} {...scoring} />
        <button type="button" onClick={onLeft} className="w-full min-h-[48px] btn-primary text-base font-semibold rounded-xl">Done</button>
      </div>
    );
  }

  if (!game) return null;

  if (view.stage === 'result') {
    const others = view.players.filter((p, i) => i !== seat && !p.isAi && !p.ready && !p.away).map(p => p.name);
    return (
      <div className="px-4 pt-4">
        {/* key: a new hand is a new result screen, with its own sounds and chips */}
        <RoundResult
          key={view.progress.handNo}
          reveal={!me.ready && (s.secondsLeft ?? 99) > 12}
          state={game}
          match={progress}
          deltas={(view.deltas ?? [0, 0, 0, 0]).map(worth)}
          {...scoring}
          waitingNote={sent || me.ready ? `Waiting for ${others.join(', ') || 'the deal'}…` : undefined}
          endLabel={me.isHost ? 'End match' : 'Leave'}
          onNextHand={() => {
            setSent(true);
            readyUp(code).catch(e => { setSent(false); setReadyError(friendlyError(e)); });
          }}
          onEndMatch={() => {
            if (me.isHost) finishMatch(code).catch(e => setReadyError(friendlyError(e)));
            else setConfirmLeave(true);
          }}
        />
        {readyError && <p role="alert" className="text-sm text-red-300 text-center pb-4">{readyError}</p>}
        {leaveDialog}
      </div>
    );
  }

  const myClaims = game.phase === 'claim' ? game.pendingClaims.filter(c => c.player === seat) : [];
  const myTurn = game.phase === 'discard' && game.currentPlayer === seat;
  const waitingFor = view.waitingOn.filter(w => w !== seat).map(w => view.players[w].name);
  const clock = s.secondsLeft !== null && (myTurn || myClaims.length > 0) ? ` · ${s.secondsLeft}s` : '';
  const statusText = myTurn
    ? `Your turn${clock}`
    : myClaims.length > 0
      ? `Claim?${clock}`
      : waitingFor.length > 0 ? `Waiting for ${waitingFor[0]}…` : `${names[game.currentPlayer]} playing…`;

  return (
    <div className="flex flex-col h-full">
      {me.away && (
        <button type="button" onClick={s.back} className="min-h-[44px] bg-amber-600/90 text-white text-sm font-semibold active:bg-amber-500">
          The AI is playing for you. Tap when you&apos;re back.
        </button>
      )}
      {s.error && (
        <button type="button" onClick={s.clearError} role="alert" className="min-h-[36px] bg-red-900/80 text-red-100 text-xs px-3">{s.error}</button>
      )}
      <div className="flex-1 overflow-hidden">
        <GameBoard
          key={view.progress.handNo}
          allowCoach={false}
          dealIntro={s.dealing}
          onDealDone={s.endDeal}
          dice={view.dice}
          onOptions={() => setOptions(true)}
          state={game}
          availableActions={s.actions}
          onDiscard={tile => s.move({ type: 'discard', tile })}
          onDeclareKong={tile => s.move({ type: 'declare_kong', tile })}
          onTsumo={() => s.move({ type: 'claim', claimType: 'win', player: seat, tilesFromHand: [] })}
          onQuit={() => setConfirmLeave(true)}
          seatNames={names}
          purse={{ totals: progress.totals, base, points: inPoints }}
          statusText={statusText}
        />
      </div>
      {myClaims.length > 0 && game.lastDiscard && s.actions.length > 0 && (
        <ClaimOverlay
          claims={myClaims}
          lastDiscardTile={game.lastDiscard.tile}
          onClaim={(c: Claim) => s.move({ type: 'claim', claimType: c.claimType, player: seat, tilesFromHand: c.tilesFromHand })}
          onSkip={() => s.move({ type: 'skip_claim' })}
        />
      )}
      {options && <OptionsSheet online onClose={() => setOptions(false)} matchRules={game.rules} />}
      {leaveDialog}
    </div>
  );
}

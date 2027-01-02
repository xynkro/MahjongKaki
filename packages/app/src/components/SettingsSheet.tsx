import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { type RulesConfig } from '@mahjongkaki/engine';
import { useRules, setRule, resetRules } from '../lib/settings';
import { SoundOptions } from './SoundOptions';
import { useDisplay, setDisplay, type TileMode } from '../lib/display';
import { haptics, sound, setHapticsEnabled, hapticsEnabled } from '../lib/haptics';
import { useTheme, setTheme } from '../lib/theme';

const RowLabel = createContext<string | undefined>(undefined);

export function Row({ label, desc, children }: { label: string; desc?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <div id={id} className="text-sm text-slate-200">{label}</div>
        {desc && <div className="text-xs text-slate-500 leading-snug">{desc}</div>}
      </div>
      <div className="shrink-0"><RowLabel.Provider value={id}>{children}</RowLabel.Provider></div>
    </div>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={value}
      aria-labelledby={useContext(RowLabel)}
      onClick={() => { haptics.select(); onChange(!value); }}
      className={`relative h-7 w-12 rounded-full transition-colors ${value ? 'bg-emerald-600' : 'bg-slate-700'}`}
    >
      <span
        className={`absolute left-0 top-0.5 h-6 w-6 rounded-full bg-slate-100 transition-transform ${value ? 'translate-x-[22px]' : 'translate-x-0.5'}`}
      />
    </button>
  );
}

/** What is printed on the tiles besides the Chinese. Shared with the game options. */
export function TileLabels() {
  const { tileMode } = useDisplay();
  const what: Record<TileMode, string> = {
    beginner: 'English names on winds and dragons, small numbers on the rest.',
    numbers: 'No English words. Small numbers stay on the suit tiles.',
    classic: 'Just the tiles, as in a real set.',
  };
  return (
    <Row label="Words on the tiles" desc={what[tileMode]}>
      <Segmented options={[{ value: 'beginner', label: 'English' }, { value: 'numbers', label: 'Numbers' }, { value: 'classic', label: 'None' }]} value={tileMode} onChange={v => setDisplay('tileMode', v)} />
    </Row>
  );
}

export function Segmented<T extends string | number | null>({
  options, value, onChange,
}: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1">
      {options.map(o => (
        <button
          key={String(o.value)}
          aria-pressed={value === o.value}
          onClick={() => { haptics.select(); onChange(o.value); }}
          className={`min-h-[36px] px-3 rounded-lg text-sm font-medium transition-colors ${
            value === o.value ? 'seg-on' : 'seg-off'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  const step = (d: number) => { const n = Math.max(min, Math.min(max, value + d)); if (n !== value) { haptics.tap(); onChange(n); } };
  return (
    <div className="flex items-center gap-3">
      <button aria-label="Less" onClick={() => step(-1)} className="h-9 w-9 rounded-lg bg-slate-700 text-slate-200 text-lg active:bg-slate-600">−</button>
      <span className="w-6 text-center text-base font-semibold text-amber-400">{value}</span>
      <button aria-label="More" onClick={() => step(1)} className="h-9 w-9 rounded-lg bg-slate-700 text-slate-200 text-lg active:bg-slate-600">+</button>
    </div>
  );
}

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rules = useRules();
  const display = useDisplay();
  const theme = useTheme();
  const [hap, setHap] = useState(hapticsEnabled());
  if (!open) return null;

  const set = <K extends keyof RulesConfig>(k: K, v: RulesConfig[K]) => setRule(k, v);

  return (
    <div className="app-full z-50 bg-slate-950 flex flex-col">
      <header
        className="shrink-0 px-4 pb-3 bg-slate-900/95 border-b border-amber-400/15"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.85rem)' }}
      >
        <h2 className="font-display text-2xl text-slate-100 max-w-lg mx-auto">Settings</h2>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain">
        <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
          <p className="text-sm text-slate-400">
            These apply to AI matches, Count My Tais and No Chips. Set them to match how your table plays.
          </p>

          <section className="card p-4">
            <h3 className="section-title mb-1">Scoring</h3>
            <Row label="Minimum tai to win" desc="A hand below this can't win (SG: usually 1).">
              <Stepper value={rules.minTai} min={0} max={4} onChange={v => set('minTai', v)} />
            </Row>
            <Row label="Tai cap (limit)" desc="Maximum tai paid out.">
              <Segmented
                value={rules.taiCap}
                options={[{ value: 5, label: '5' }, { value: 7, label: '7' }, { value: 10, label: '10' }, { value: null, label: 'None' }]}
                onChange={v => set('taiCap', v)}
              />
            </Row>
            <Row label="Concealed hand (門清)" desc="Bonus tai for a fully concealed win. Not a Singapore rule, so 0 by default.">
              <Stepper value={rules.concealedHandTai} min={0} max={2} onChange={v => set('concealedHandTai', v)} />
            </Row>
            <Row label="Zimo counts as a tai" desc="Self-draw adds one tai.">
              <Toggle value={rules.zimoAsTai} onChange={v => set('zimoAsTai', v)} />
            </Row>
          </section>

          <section className="card p-4">
            <h3 className="section-title mb-1">Payout</h3>
            <Row label="Shooter (放铳) pays" desc="Who pays on a discard win.">
              <Segmented
                value={rules.shooterMode}
                options={[{ value: 'standard', label: 'Double' }, { value: 'halfShooter', label: 'Half' }, { value: 'shooterPaysAll', label: 'All' }]}
                onChange={v => set('shooterMode', v as RulesConfig['shooterMode'])}
              />
            </Row>
            <Row label="Dealer pays/wins double" desc="Banker (庄) settles at 2×.">
              <Toggle value={rules.dealerDouble} onChange={v => set('dealerDouble', v)} />
            </Row>
          </section>

          <section className="card p-4">
            <h3 className="section-title mb-1">Bonus tiles</h3>
            <Row label="Animals in play" desc="Use the cat / rat / rooster / centipede tiles.">
              <Toggle value={rules.animalsEnabled} onChange={v => set('animalsEnabled', v)} />
            </Row>
            <Row label="Any flower scores" desc="Off = only your own seat's flower/season scores.">
              <Toggle value={rules.anyFlowerScores} onChange={v => set('anyFlowerScores', v)} />
            </Row>
            <Row label="No-flower bonus" desc="Tai for finishing with zero bonus tiles.">
              <Toggle value={rules.noFlowerBonus} onChange={v => set('noFlowerBonus', v)} />
            </Row>
          </section>

          <section className="card p-4">
            <h3 className="section-title mb-1">Advanced</h3>
            <Row label="Ping hu (平胡) tai" desc="Four chows, a plain pair, a two-sided wait and no flowers or animals. With bonus tiles it is small ping hu, 1 tai.">
              <Stepper value={rules.pingWuTai} min={0} max={6} onChange={v => set('pingWuTai', v)} />
            </Row>
            <Row label="Instant kong payment" desc="Everyone pays a kong straight away: 2 base exposed, 4 concealed.">
              <Toggle value={rules.instantKongPayments} onChange={v => set('instantKongPayments', v)} />
            </Row>
            <Row label="Instant flower payment" desc="Everyone pays straight away for cat + rat, rooster + centipede or both your seat flowers (2 base), and for a full set of four (4 base).">
              <Toggle value={rules.instantFlowerPayments} onChange={v => set('instantFlowerPayments', v)} />
            </Row>
          </section>

          <section className="card p-4">
            <h3 className="section-title mb-1">Display</h3>
            <Row label="Look" desc="Jade Night is easy on the eyes; Daylight is bright and clear outdoors.">
              <Segmented
                options={[{ value: 'jade', label: 'Jade Night' }, { value: 'daylight', label: 'Daylight' }]}
                value={theme}
                onChange={v => setTheme(v)}
              />
            </Row>
            <TileLabels />
            <Row label="3D table" desc="Play on a real table with the wall, flying tiles and everyone's throws. Off: a flat list of who threw what.">
              <Toggle value={display.table3d} onChange={v => setDisplay('table3d', v)} />
            </Row>
            <Row label="Turn guide" desc="One line in games saying whose turn it is and what you can do.">
              <Toggle value={display.turnGuide} onChange={v => setDisplay('turnGuide', v)} />
            </Row>
            <Row label="Coach in games" desc="On your turn against the AI, suggests a tile to throw and says why.">
              <Toggle value={display.coach} onChange={v => setDisplay('coach', v)} />
            </Row>
            <Row label="Draw tiles yourself" desc="On your turn, tap the wall to take your tile, as you would at a real table.">
              <Toggle value={display.drawYourself} onChange={v => setDisplay('drawYourself', v)} />
            </Row>
            <Row label="Show the deal" desc="At the start of each hand: the wall being built, the dice roll, and the tiles dealt out.">
              <Toggle value={display.showDeal} onChange={v => setDisplay('showDeal', v)} />
            </Row>
            <Row label="Play money" desc="Games against the AI use pretend money, so you can see who is winning and losing. Off: points. Nothing real is ever paid.">
              <Toggle value={display.money} onChange={v => setDisplay('money', v)} />
            </Row>
            <Row label="Term tooltips" desc="Tap underlined terms (Tai, Shooter…) anywhere for a quick definition.">
              <Toggle value={display.tooltips} onChange={v => setDisplay('tooltips', v)} />
            </Row>
          </section>

          <section className="card p-4">
            <h3 className="section-title mb-1">Feedback</h3>
            <SoundOptions />
            <Row label="Haptics" desc="Vibration on Android devices.">
              <Toggle value={hap} onChange={v => { setHapticsEnabled(v); setHap(v); }} />
            </Row>
          </section>

          <button
            onClick={() => { haptics.error(); resetRules(); }}
            className="w-full min-h-[44px] text-sm font-medium btn-ghost rounded-xl active:scale-95"
          >
            Reset to Singapore defaults
          </button>
        </div>
      </div>

      <div
        className="shrink-0 border-t border-slate-800 bg-slate-900/95 px-4 pt-3"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}
      >
        <button
          onClick={() => { haptics.success(); onClose(); }}
          className="max-w-lg mx-auto block w-full min-h-[50px] btn-primary text-base font-semibold rounded-xl"
        >
          Save &amp; Close
        </button>
      </div>
    </div>
  );
}

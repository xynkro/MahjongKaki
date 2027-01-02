// Game options with plain on/off switches: how the table looks, how much help you get, and
// (before a match) the house rules. Shown on the Play setup screen and from Options in a game.
import { useState } from 'react';
import { type RulesConfig } from '@mahjongkaki/engine';
import { useDisplay, setDisplay } from '../../lib/display';
import { useRules, setRule } from '../../lib/settings';
import { NumbersCard } from './NumbersCard';
import { SoundOptions } from '../SoundOptions';
import { Row, Toggle } from '../SettingsSheet';
import { HouseRules, RulesSummary } from './HouseRules';

interface Props {
  /** Mid-match the house rules are fixed; they show as a summary instead. */
  inGame?: boolean;
  /** Rules in force for the match being played (inGame only). */
  matchRules?: RulesConfig;
  /** In a room with friends: no coach or guide, and the rules are the host's. */
  online?: boolean;
  fast?: boolean;
  onFast?: (v: boolean) => void;
}

export function GameOptions({ inGame, matchRules, online, fast, onFast }: Props) {
  const d = useDisplay();
  const [numbers, setNumbers] = useState(false);
  const saved = useRules();
  const rules = inGame && matchRules ? matchRules : saved;

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h3 className="section-title mb-1">Table and help</h3>
        <Row label="3D table" desc="A real table with the wall, flying tiles and everyone's throws. Off: a flat list of who threw what.">
          <Toggle value={d.table3d} onChange={v => setDisplay('table3d', v)} />
        </Row>
        {!online && <><Row label="Turn guide" desc="Says whose turn it is and what you can do: draw, throw, call or skip.">
          <Toggle value={d.turnGuide} onChange={v => setDisplay('turnGuide', v)} />
        </Row>
        <Row label="Coach" desc="Suggests a tile to throw, and whether to call, with a reason.">
          <Toggle value={d.coach} onChange={v => setDisplay('coach', v)} />
        </Row></>}
        <Row label="Draw tiles yourself" desc="Tap the wall to take your tile, as at a real table.">
          <Toggle value={d.drawYourself} onChange={v => setDisplay('drawYourself', v)} />
        </Row>
        <Row label="Show the deal" desc="The wall being built, the dice, and who takes tiles first.">
          <Toggle value={d.showDeal} onChange={v => setDisplay('showDeal', v)} />
        </Row>
        <Row label="Beginner tile labels" desc="Numbers on suit tiles, English names on winds and dragons.">
          <Toggle value={d.tileMode === 'beginner'} onChange={v => setDisplay('tileMode', v ? 'beginner' : 'classic')} />
        </Row>
        {!inGame && (
          <Row label="Play money" desc="Everyone starts with the same pretend money and it moves as you play. Off: points.">
            <Toggle value={d.money} onChange={v => setDisplay('money', v)} />
          </Row>
        )}
        <button type="button" onClick={() => setNumbers(true)} className="w-full min-h-[44px] text-left text-[15px] font-medium text-accent">Chinese numbers 1 to 9 →</button>
        {numbers && <NumbersCard onClose={() => setNumbers(false)} />}
        {onFast && (
          <Row label="Faster AI" desc="The other players move quicker. Your own turns are never timed.">
            <Toggle value={Boolean(fast)} onChange={onFast} />
          </Row>
        )}
      </section>

      <section className="card p-4">
        <h3 className="section-title mb-1">Sound</h3>
        <SoundOptions />
      </section>

      <section className="card p-4">
        <h3 className="section-title mb-1">House rules</h3>
        {inGame ? (
          <>
            <RulesSummary rules={rules} />
            <p className="text-xs text-slate-500 leading-snug">{online ? 'The host chose these for the room. They can be changed before the first hand of a new room.' : 'These are fixed for this match. Change them before your next one, on the Play screen.'}</p>
          </>
        ) : (
          <>
            <HouseRules rules={rules} set={change => (Object.keys(change) as (keyof RulesConfig)[]).forEach(k => setRule(k, change[k]!))} />
            <p className="text-xs text-slate-500 leading-snug pt-1">More rules (ping hu, zimo) are in Settings, under the gear.</p>
          </>
        )}
      </section>
    </div>
  );
}

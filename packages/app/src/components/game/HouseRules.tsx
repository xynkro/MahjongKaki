// The Singapore house rules people argue about before a game, as switches. The Play screen saves
// them as your own; an online room's host sets them for the room.
import { type RulesConfig } from '@mahjongkaki/engine';
import { Row, Toggle, Segmented, Stepper } from '../SettingsSheet';

/** The rules these switches set. Everything else follows your own settings. */
export const ROOM_RULES = ['minTai', 'taiCap', 'shooterMode', 'anyFlowerScores', 'noFlowerBonus', 'animalsEnabled', 'instantKongPayments', 'instantFlowerPayments'] as const;

export const SHOOTER_MODES = [{ value: 'standard', label: 'Double' }, { value: 'shooterPaysAll', label: 'All' }, { value: 'halfShooter', label: 'Half' }] as const;

/** `shooter={false}` leaves that row out, for a screen that already shows it. */
export function HouseRules({ rules, set, shooter = true }: { rules: RulesConfig; set: (change: Partial<RulesConfig>) => void; shooter?: boolean }) {
  return (
    <>
      <Row label="Minimum tai" desc="A hand below this can't win.">
        <Stepper value={rules.minTai} min={0} max={4} onChange={v => set({ minTai: v })} />
      </Row>
      <Row label="Maximum tai" desc="The most a hand is paid.">
        <Segmented
          value={rules.taiCap}
          options={[{ value: 5, label: '5' }, { value: 7, label: '7' }, { value: 10, label: '10' }, { value: null, label: 'None' }]}
          onChange={v => set({ taiCap: v })}
        />
      </Row>
      {shooter && <Row label="Shooter pays" desc="When someone wins off a tile you threw.">
        <Segmented
          value={rules.shooterMode}
          options={[...SHOOTER_MODES]}
          onChange={v => set({ shooterMode: v })}
        />
      </Row>}
      <Row label="Flowers that give a tai" desc="Own: only the ones with your seat's number. Any: every flower you draw.">
        <Segmented
          value={rules.anyFlowerScores ? 'any' : 'own'}
          options={[{ value: 'own', label: 'Own' }, { value: 'any', label: 'Any' }]}
          onChange={v => set({ anyFlowerScores: v === 'any' })}
        />
      </Row>
      <Row label="Tai for no flowers" desc="One tai if you win without a single flower or animal.">
        <Toggle value={rules.noFlowerBonus} onChange={v => set({ noFlowerBonus: v })} />
      </Row>
      <Row label="Animals" desc="Cat, rat, rooster and centipede tiles.">
        <Toggle value={rules.animalsEnabled} onChange={v => set({ animalsEnabled: v })} />
      </Row>
      <Row label="Instant payments" desc="Kongs, flower pairs and animal pairs are paid as soon as they're shown.">
        <Toggle
          value={rules.instantKongPayments || rules.instantFlowerPayments}
          onChange={v => set({ instantKongPayments: v, instantFlowerPayments: v })}
        />
      </Row>
    </>
  );
}

const SHOOTER = { standard: 'The shooter pays double, the others pay single', halfShooter: 'The shooter pays most, the others pay half', shooterPaysAll: 'The shooter pays for everyone' };

/** The same rules in words, for anyone who can't change them. */
export function RulesSummary({ rules }: { rules: RulesConfig }) {
  return (
    <ul className="space-y-1 py-1 text-sm text-slate-300">
      <li>Win with at least {rules.minTai} tai{rules.taiCap ? `, paid up to ${rules.taiCap}` : ', no limit'}.</li>
      <li>{SHOOTER[rules.shooterMode]}.</li>
      <li>{rules.anyFlowerScores ? 'Any flower gives a tai' : 'Only your own flowers give a tai'}.{rules.noFlowerBonus ? ' So does having none.' : ''}</li>
      <li>Animals {rules.animalsEnabled ? 'in play' : 'out'}. Instant payments {rules.instantKongPayments || rules.instantFlowerPayments ? 'on' : 'off'}.</li>
      <li>Ping hu is {rules.pingWuTai} tai.{rules.concealedHandTai ? ` A concealed hand adds ${rules.concealedHandTai}.` : ''}{rules.zimoAsTai ? ' Zimo adds one.' : ''}{rules.limitHandsExceedCap ? ' Limit hands can go over the maximum.' : ''}</li>
    </ul>
  );
}

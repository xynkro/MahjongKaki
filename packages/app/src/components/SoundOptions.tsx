// Sound switches, shared by Settings and the game options.
import { useState } from 'react';
import { sound, useSoundOn } from '../lib/sound';
import { Row, Toggle } from './SettingsSheet';

export function SoundOptions() {
  const on = useSoundOn();
  const [loud, setLoud] = useState(sound.playsOnSilent);
  const [music, setMusic] = useState(sound.music);
  return (
    <>
      <Row label="Sounds" desc="Tiles knocking, dice, chips, music, and the players calling Chow, Pung, Kong and Hu.">
        <Toggle value={on} onChange={v => { sound.setEnabled(v); if (v) void sound.test(); }} />
      </Row>
      {on && (
        <>
          <Row label="Music" desc="Quiet guzheng and flute while you are at the table.">
            <Toggle value={music} onChange={v => { sound.setMusic(v); setMusic(v); }} />
          </Row>
          <Row label="Play when the phone is on silent" desc="iPhone only. Turn this off if you want your own music to keep playing.">
            <Toggle value={loud} onChange={v => { sound.setPlaysOnSilent(v); setLoud(v); void sound.test(); }} />
          </Row>
          <button type="button" onClick={() => void sound.test()} className="w-full min-h-[44px] text-left text-[15px] font-medium text-accent">Test the sound</button>
        </>
      )}
    </>
  );
}

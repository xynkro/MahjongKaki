// The playing table in WebGL: real tiles on felt with one lamp above. It draws whatever
// table-layout.ts says and glides tiles from where they were to where they are now. No loop runs
// while nothing moves. Lazy chunk only.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CanvasTexture, CylinderGeometry, DirectionalLight, DynamicDrawUsage, HemisphereLight, InstancedBufferAttribute, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry,
  Quaternion, Euler, MirroredRepeatWrapping, SRGBColorSpace, TextureLoader, Vector2, Vector3, type ShaderMaterial,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createStage, clamp01, easeOutCubic } from './stage';
import { contact, tooSlow } from './look';
import { feltShader, goldInlay, lampRoom, MIRRORED, particles, plainShader, surfaceMaps, tileShader } from './surfaces';
import { drawTileFace } from './tileArt';
import { AnimalArt, FlowerArt } from '../BonusArt';
import type { TileMode } from '../../lib/display';
import { BONUS_FACES, CAM_DIST, FLIGHT_MS, HOLD_MS, LONG, THICK, TILT, type Marker, type Piece, type Pose } from '../game/table-layout';
import feltUrl from '../../assets/felt.jpg';
import medallionUrl from '../../assets/medallion.png';

const MAX = 220;             // 148 tiles in play, with room to spare
const COLS = 8, ROWS = 6, CELL_W = 256, CELL_H = 340;

export interface TableHandle {
  update(pieces: Piece[], markers: Marker[], opts: { animate: boolean }): void;
  /** A blow on the table, `delay` ms from now: the view dips towards it and settles. strength 1 = a pung. */
  hit(strength: number, delay: number): void;
  dispose(): void;
}

let cuts = 0; // what this phone has already had to give up, kept for the next table

interface Live { slot: number; to: Piece; from: Pose; start: number; ms: number; arc: number; now: Pose }

/** Throws if WebGL2 is unavailable: the board then shows the flat rows. */
export async function createTable(host: HTMLElement, o: { labels: TileMode; lost: () => void }): Promise<TableHandle> {
  const atlas = await faceAtlas(o.labels);
  const stage = createStage(host, {
    fov: 20, direction: [0, 1, 0], target: [0, 0, 0], fit: [1, 1], envIntensity: 0.55, room: lampRoom, onLost: o.lost,
    place: (camera, w, h) => {
      // One world unit is one CSS pixel at the middle of the table, whatever the screen.
      camera.fov = (2 * Math.atan(h / 2 / CAM_DIST) * 180) / Math.PI;
      camera.aspect = w / h;
      camera.near = CAM_DIST * 0.4;
      camera.far = CAM_DIST * 2;
      camera.position.set(0, Math.cos(TILT) * CAM_DIST, Math.sin(TILT) * CAM_DIST);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
    },
  });
  const { scene, render, renderer } = stage;
  renderer.shadowMap.enabled = true;

  const key = new DirectionalLight(0xfff4e6, 3.4);
  key.position.set(-330, 560, -290);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const cam = key.shadow.camera;
  cam.left = cam.bottom = -560; cam.right = cam.top = 560; cam.near = 100; cam.far = 1500;
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.6;
  const sky = new HemisphereLight(0xfff4e0, 0x1c3a2c, 0.85);
  key.layers.enable(MIRRORED);
  sky.layers.enable(MIRRORED);
  scene.add(key, sky);
  const maps = surfaceMaps();

  // Felt, far bigger than any screen, with the gold medallion let into it.
  const loader = new TextureLoader();
  const feltMap = loader.load(feltUrl, render);
  feltMap.colorSpace = SRGBColorSpace;
  feltMap.wrapS = feltMap.wrapT = MirroredRepeatWrapping;
  feltMap.repeat.set(5, 5);
  const felt = new Mesh(new PlaneGeometry(2400, 2400), new MeshStandardMaterial({
    map: feltMap, color: 0x9df0cc, roughness: 1, dithering: true,
    normalMap: maps.feltNormal, normalScale: new Vector2(0.42, 0.42), roughnessMap: maps.feltOrm, aoMap: maps.feltOrm,
  }));
  feltShader(felt.material);
  felt.rotation.x = -Math.PI / 2;
  felt.receiveShadow = true;
  const medallionMap = loader.load(medallionUrl, render);
  medallionMap.colorSpace = SRGBColorSpace;
  const medallion = goldInlay(250, medallionMap, maps.grainOrm);
  medallion.rotation.x = -Math.PI / 2;
  medallion.position.y = 0.3;
  medallion.getReflectionCamera(stage.camera).layers.set(MIRRORED);
  scene.add(felt, medallion);

  // A tile is an ivory slab on a jade back; the face is a print just above the ivory.
  const ivoryH = THICK * 0.64, backH = THICK - ivoryH;
  const mesh = (h: number, y: number, material: MeshPhysicalMaterial) => {
    const g = new RoundedBoxGeometry(1, h, LONG, 3, 0.075);
    g.translate(0, y, 0);
    const m = new InstancedMesh(g, material, MAX);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    m.layers.enable(MIRRORED);
    return m;
  };
  const ivory = mesh(ivoryH, THICK / 2 - ivoryH / 2, new MeshPhysicalMaterial({
    color: 0xfefaf0, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.22,
    normalMap: maps.grainNormal, normalScale: new Vector2(0.12, 0.12), roughnessMap: maps.grainOrm,
  }));
  const seam = THICK / 2 - ivoryH;
  tileShader(ivory.material as MeshPhysicalMaterial, { name: 'ivory', top: THICK / 2, seam, veins: 0.07, through: [1, 0.66, 0.36], reach: 3.2 });
  const jade = mesh(backH, -THICK / 2 + backH / 2, new MeshPhysicalMaterial({
    color: 0x147a4c, roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.2,
    normalMap: maps.grainNormal, normalScale: new Vector2(0.2, 0.2), roughnessMap: maps.grainOrm,
  }));
  tileShader(jade.material as MeshPhysicalMaterial, { name: 'jade', top: seam, seam, veins: 0.5, through: [0.05, 0.5, 0.24], reach: 4.5 });

  const faceGeo = new PlaneGeometry(0.9, LONG * 0.91);
  faceGeo.rotateX(-Math.PI / 2);
  faceGeo.translate(0, THICK / 2 + 0.004, 0);
  const cell = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  faceGeo.setAttribute('cell', cell);
  const faceMat = new MeshStandardMaterial({ map: atlas, transparent: true, roughness: 1, envMapIntensity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  faceMat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 cell;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = (vMapUv + cell) / vec2(${COLS}.0, ${ROWS}.0);`);
  };
  faceMat.envMap = scene.environment; // named, or the room's light is added whatever envMapIntensity says
  const faces = new InstancedMesh(faceGeo, faceMat, MAX);
  faces.instanceMatrix.setUsage(DynamicDrawUsage);
  faces.receiveShadow = true;
  faces.frustumCulled = false;

  const matGeo = new PlaneGeometry(1.48, LONG * 1.36);
  matGeo.rotateX(-Math.PI / 2);
  const glow = new InstancedMesh(matGeo, new MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false }), 24);
  glow.frustumCulled = false;

  // Where each tile meets the felt, the felt goes dark: fainter and wider as the tile lifts off.
  const padGeo = new PlaneGeometry(1, 1);
  padGeo.rotateX(-Math.PI / 2);
  const shade = new InstancedBufferAttribute(new Float32Array(MAX), 1);
  padGeo.setAttribute('shade', shade);
  const padMat = new MeshBasicMaterial({ map: padTexture(), transparent: true, depthWrite: false });
  padMat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float shade;\nvarying float vShade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShade;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vShade;');
  };
  const pads = new InstancedMesh(padGeo, padMat, MAX);
  pads.instanceMatrix.setUsage(DynamicDrawUsage);
  pads.frustumCulled = false;
  const dust = particles(renderer.getPixelRatio());
  // Flat see-through layers, bottom to top.
  [medallion, pads, glow, faces, dust.points].forEach((m, i) => { m.renderOrder = i + 1; });
  scene.add(ivory, jade, pads, glow, faces, dust.points);

  // The round's wind, a red lacquer block, and the banker's disc. Each is a body with a print on top.
  const marker = (body: RoundedBoxGeometry | CylinderGeometry, h: number, color: number) => {
    const m = new Mesh(body, new MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
    m.castShadow = true;
    plainShader(m.material as MeshPhysicalMaterial);
    const top = new Mesh(new PlaneGeometry(0.94, 0.94), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = h / 2 + 0.01;
    top.renderOrder = 6;
    m.add(top);
    m.visible = false;
    scene.add(m);
    return { m, h, top: top.material, label: '' };
  };
  const windBlock = marker(new RoundedBoxGeometry(1, 0.62, 1, 3, 0.1), 0.62, 0x5c0804);
  const bankerDisc = marker(new CylinderGeometry(0.5, 0.5, 0.2, 40), 0.2, 0xd9a531);

  // --- Pieces and motion ---
  const live = new Map<string, Live>();
  const free = Array.from({ length: MAX }, (_, i) => MAX - 1 - i);
  const m4 = new Matrix4(), q = new Quaternion(), e = new Euler(0, 0, 0, 'YXZ'), p = new Vector3(), sc = new Vector3();
  const NONE = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX; i++) for (const m of [ivory, jade, faces, pads]) m.setMatrixAt(i, NONE);
  let raf = 0, backstop = 0, disposed = false;

  const write = (l: Live) => {
    const n = l.now;
    m4.compose(p.set(n.x, n.y, n.z), q.setFromEuler(e.set(n.rx, n.ry, 0)), sc.setScalar(n.s));
    ivory.setMatrixAt(l.slot, m4);
    jade.setMatrixAt(l.slot, m4);
    faces.setMatrixAt(l.slot, l.to.face === undefined ? NONE : m4);
    const c = contact(n);
    shade.setX(l.slot, l.to.upper ? 0 : c.shade);
    m4.compose(p.set(n.x, 0.5, n.z), q.setFromEuler(e.set(0, n.ry, 0)), sc.set(c.w * 1.42, 1, c.d * 1.34));
    pads.setMatrixAt(l.slot, m4);
  };

  // --- Impact: the camera, pushed in and let go ---
  let blow = { at: 0, strength: 0 };
  const shake = (t: number): boolean => {
    if (!blow.strength) return false;
    const s = (t - blow.at) / 1000, k = s < 0 ? 0 : blow.strength * Math.exp(-s * 12) * Math.cos(s * 34);
    const dist = CAM_DIST * (1 - 0.014 * k), drop = 3.5 * k;
    stage.camera.position.set(0, Math.cos(TILT) * dist - drop * Math.sin(TILT), Math.sin(TILT) * dist + drop * Math.cos(TILT));
    if (s < 0.4) return true;
    stage.camera.position.set(0, Math.cos(TILT) * CAM_DIST, Math.sin(TILT) * CAM_DIST);
    blow = { at: 0, strength: 0 };
    return false;
  };

  const frame = (t: number): boolean => {
    let moving = false;
    for (const l of live.values()) {
      if (l.ms === 0) continue;
      const k = clamp01((t - l.start) / l.ms);
      const a = easeOutCubic(k), { from: f, to } = l;
      const mix = (x: number, y: number) => x + (y - x) * a;
      l.now = { x: mix(f.x, to.x), y: mix(f.y, to.y) + l.arc * 4 * k * (1 - k), z: mix(f.z, to.z), rx: mix(f.rx, to.rx), ry: mix(f.ry, to.ry), s: mix(f.s, to.s) };
      if (k >= 1) {
        l.ms = 0;
        // Only a tile that flew in: one that just settles or shuffles along raises nothing.
        if (l.arc && (to.spark || to.key[0] === 'd' || to.key[0] === 'm')) dust.burst(to, to.s, to.s * LONG, Boolean(to.spark), t);
      } else moving = true;
      write(l);
    }
    let g = 0;
    for (const l of live.values()) {
      if (!l.to.glow || g >= 24) continue;
      const big = l.to.glow === 'last' ? 1 : 0.9;
      m4.compose(p.set(l.now.x, Math.max(0.6, l.now.y - (THICK * l.now.s) / 2 - 1), l.now.z), q.identity(), sc.setScalar(l.now.s * big));
      glow.setMatrixAt(g++, m4);
    }
    glow.count = g;
    for (const m of [ivory, jade, faces, glow, pads]) m.instanceMatrix.needsUpdate = true;
    shade.needsUpdate = true;
    const shaking = shake(t);
    const flying = dust.busy(t);
    dust.points.visible = flying;
    render();
    return moving || flying || shaking;
  };

  // A phone that can't keep up gives things up one at a time, sharpness last.
  const cut = () => {
    if (cuts > 0) {
      const { mirror, tDiffuse } = (medallion.material as ShaderMaterial).uniforms;
      mirror.value = 0;
      tDiffuse.value = maps.grainOrm; // anything valid: it counts for nothing now
      medallion.onBeforeRender = () => {};
      medallion.getRenderTarget().dispose();
    }
    if (cuts > 1 && key.shadow.mapSize.x > 1024) { key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 2.5; key.shadow.map?.dispose(); key.shadow.map = null; }
    if (cuts > 2 && renderer.getPixelRatio() > 1.5) { stage.sharpness(1.5); dust.ratio(1.5); }
  };
  cut();
  let times: number[] = [], last = 0, slow = 0;

  const run = () => {
    cancelAnimationFrame(raf);
    clearTimeout(backstop);
    if (disposed) return;
    last = 0;
    const tick = () => {
      if (disposed) return;
      const t = performance.now();
      // One throw is over too soon to judge by, so the times carry on from one to the next.
      if (last && t - last > 400) times = []; // the page was asleep: judge afresh
      else if (last) times.push(t - last);
      last = t;
      if (times.length >= 20) {
        slow = tooSlow(times) ? slow + 1 : 0;
        if (cuts < 3 && slow > 1) { cuts++; slow = 0; cut(); } // slow twice running
        times = [];
      }
      if (frame(t)) raf = requestAnimationFrame(tick);
    };
    tick();
    // A hidden or throttled page may never get its frames: make sure tiles still end up in place.
    backstop = window.setTimeout(() => { if (!disposed) frame(performance.now()); }, 900);
  };

  return {
    update(pieces, markers, { animate }) {
      for (const k of markers) {
        const it = k.kind === 'wind' ? windBlock : bankerDisc;
        const label = k.kind === 'wind' ? WIND_CHARS[k.wind] : '庄';
        if (it.label !== label) {
          it.top.map?.dispose();
          it.top.map = printed(label, k.kind === 'wind' ? '#ffe7ad' : '#7d130b');
          it.top.needsUpdate = true;
          it.label = label;
        }
        it.m.visible = true;
        it.m.position.set(k.x, (it.h * k.s) / 2, k.z);
        it.m.scale.setScalar(k.s);
      }
      const t = performance.now();
      const seen = new Set(pieces.map(x => x.key));
      for (const [k, l] of live) {
        if (seen.has(k)) continue;
        for (const m of [ivory, jade, faces, pads]) m.setMatrixAt(l.slot, NONE);
        free.push(l.slot);
        live.delete(k);
      }
      let fresh = 0;
      for (const piece of pieces) {
        let l = live.get(piece.key);
        if (!l) {
          const slot = free.pop();
          if (slot === undefined) continue;
          const from = piece.from ?? piece;
          const flies = animate && piece.from !== undefined;
          const own = piece.key[0];
          l = { slot, to: piece, from, start: t + (own === 'd' ? 0 : own === 'm' ? HOLD_MS : fresh++ * 18), ms: flies ? FLIGHT_MS : 0, arc: flies && own !== 'w' ? 34 : 0, now: flies ? from : piece };
          live.set(piece.key, l);
          write(l);
        } else {
          const n = l.now;
          const moved = Math.abs(n.x - piece.x) + Math.abs(n.y - piece.y) + Math.abs(n.z - piece.z) + Math.abs(n.s - piece.s) > 0.5;
          if (moved && l.ms === 0) Object.assign(l, { from: n, start: t, ms: animate ? 180 : 0, arc: 0 });
          if (!animate) { l.ms = 0; l.now = piece; }
          l.to = piece;
          write(l);
        }
        if (piece.face !== undefined) cell.setXY(l.slot, piece.face % COLS, ROWS - 1 - Math.floor(piece.face / COLS));
      }
      cell.needsUpdate = true;
      run();
    },
    hit(strength, delay) {
      if (disposed) return;
      blow = { at: performance.now() + delay, strength };
      run();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(backstop);
      // What the stage's own sweep of geometries and materials doesn't reach.
      for (const x of [ivory, jade, faces, glow, pads, medallion, medallionMap, key.shadow]) x.dispose();
      stage.dispose();
    },
  };
}

const WIND_CHARS = { east: '東', south: '南', west: '西', north: '北' } as const;

/** One character, ready to lie on a marker. */
function printed(text: string, color: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.font = `800 92px ${getComputedStyle(document.body).fontFamily}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, 64, 69);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Every tile face on one sheet, so all the faces draw in a single call. */
async function faceAtlas(labels: TileMode): Promise<CanvasTexture> {
  const c = document.createElement('canvas');
  c.width = COLS * CELL_W;
  c.height = ROWS * CELL_H;
  const g = c.getContext('2d')!;
  await Promise.all([...Array(34).keys(), ...BONUS_FACES.map((_, i) => 34 + i)].map(async i => {
    const x = (i % COLS) * CELL_W, y = Math.floor(i / COLS) * CELL_H;
    if (i >= 34) {
      const b = BONUS_FACES[i - 34];
      const el = b.kind === 'animal' ? createElement(AnimalArt, { animal: b.animal })
        : createElement(FlowerArt, { tile: b.kind === 'flower' ? { kind: 'flower', name: b.flower } : { kind: 'season', name: b.season } });
      g.drawImage(await svgImage(renderToStaticMarkup(el)), x + 6, y + 2, CELL_W - 12, CELL_H - 4);
      return;
    }
    g.drawImage(await drawTileFace(i, labels), x, y, CELL_W, CELL_H);
  }));
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

async function svgImage(svg: string): Promise<HTMLImageElement> {
  const img = new Image();
  const sized = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="672" ');
  await new Promise<void>((ok, no) => {
    img.onload = () => ok();
    img.onerror = () => no(new Error('bonus art failed to load'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  });
  return img;
}

/** A soft dark patch, darkest under the tile and gone by the edge. */
function padTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  // Drawn off the canvas so only its blurred shadow shows: Safari has no canvas blur filter.
  g.shadowColor = 'rgba(0, 12, 7, 0.85)';
  g.shadowBlur = 15;
  g.shadowOffsetX = 200;
  g.beginPath();
  g.roundRect(-200 + 17, 17, 62, 62, 8);
  g.fill();
  return new CanvasTexture(c);
}

/** A rounded gold mat with a soft edge. */
function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 164;
  const g = c.getContext('2d')!;
  g.shadowColor = '#ffcf5c';
  g.shadowBlur = 14;
  g.fillStyle = '#ffd25e';
  g.beginPath();
  g.roundRect(13, 13, 102, 138, 12);
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

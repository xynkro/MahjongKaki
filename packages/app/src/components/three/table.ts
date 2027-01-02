// The playing table in WebGL: real tiles on felt with one lamp above. It draws whatever
// table-layout.ts says and glides tiles from where they were to where they are now. No loop runs
// while nothing moves. Lazy chunk only.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CanvasTexture, CylinderGeometry, DirectionalLight, DynamicDrawUsage, HemisphereLight, InstancedBufferAttribute, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry,
  Quaternion, Euler, MirroredRepeatWrapping, SRGBColorSpace, TextureLoader, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { indexToTile } from '@mahjongkaki/engine';
import { createStage, clamp01, easeOutCubic } from './stage';
import { drawTileFace, FACE_H, FACE_W } from './tileArt';
import { AnimalArt, FlowerArt } from '../BonusArt';
import { honourName, beginnerTag } from '../game/TileFace';
import { BONUS_FACES, CAM_DIST, FLIGHT_MS, LONG, THICK, TILT, type Marker, type Piece, type Pose } from '../game/table-layout';
import feltUrl from '../../assets/felt.jpg';
import medallionUrl from '../../assets/medallion.png';

const MAX = 220;             // 148 tiles in play, with room to spare
const COLS = 8, ROWS = 6, CELL_W = 256, CELL_H = 340;

export interface TableHandle {
  update(pieces: Piece[], markers: Marker[], opts: { animate: boolean }): void;
  dispose(): void;
}

interface Live { slot: number; to: Piece; from: Pose; start: number; ms: number; arc: number; now: Pose }

/** Throws if WebGL2 is unavailable: the board then shows the flat rows. */
export async function createTable(host: HTMLElement, o: { beginner: boolean; lost: () => void }): Promise<TableHandle> {
  const atlas = await faceAtlas(o.beginner);
  const stage = createStage(host, {
    fov: 20, direction: [0, 1, 0], target: [0, 0, 0], fit: [1, 1], envIntensity: 0.4, onLost: o.lost,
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

  const key = new DirectionalLight(0xffecd0, 2.5);
  key.position.set(-260, 620, -240);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const cam = key.shadow.camera;
  cam.left = cam.bottom = -560; cam.right = cam.top = 560; cam.near = 100; cam.far = 1500;
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.6;
  scene.add(key, new HemisphereLight(0xfff4e0, 0x1c3a2c, 1.15));

  // Felt, far bigger than any screen, with the lamp's pool of light and the gold medallion on it.
  const loader = new TextureLoader();
  const feltMap = loader.load(feltUrl, render);
  feltMap.colorSpace = SRGBColorSpace;
  feltMap.wrapS = feltMap.wrapT = MirroredRepeatWrapping;
  feltMap.repeat.set(5, 5);
  const felt = new Mesh(new PlaneGeometry(2400, 2400), new MeshStandardMaterial({ map: feltMap, color: 0xb9e6cf, roughness: 1 }));
  felt.rotation.x = -Math.PI / 2;
  felt.receiveShadow = true;
  const medallionMap = loader.load(medallionUrl, render);
  medallionMap.colorSpace = SRGBColorSpace;
  const medallion = new Mesh(new PlaneGeometry(250, 250), new MeshBasicMaterial({ map: medallionMap, transparent: true, opacity: 0.16, depthWrite: false }));
  medallion.rotation.x = -Math.PI / 2;
  medallion.position.y = 0.3;
  const lamp = new Mesh(new PlaneGeometry(2400, 2400), new MeshBasicMaterial({ map: vignette(), transparent: true, depthWrite: false }));
  lamp.rotation.x = -Math.PI / 2;
  lamp.position.y = 0.2;
  scene.add(felt, lamp, medallion);

  // A tile is an ivory slab on a jade back; the face is a print just above the ivory.
  const ivoryH = THICK * 0.64, backH = THICK - ivoryH;
  const mesh = (h: number, y: number, material: MeshPhysicalMaterial) => {
    const g = new RoundedBoxGeometry(1, h, LONG, 3, 0.075);
    g.translate(0, y, 0);
    const m = new InstancedMesh(g, material, MAX);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  };
  const ivory = mesh(ivoryH, THICK / 2 - ivoryH / 2, new MeshPhysicalMaterial({ color: 0xfbf1dc, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
  const jade = mesh(backH, -THICK / 2 + backH / 2, new MeshPhysicalMaterial({ color: 0x1f8a5b, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 }));

  const faceGeo = new PlaneGeometry(0.9, LONG * 0.91);
  faceGeo.rotateX(-Math.PI / 2);
  faceGeo.translate(0, THICK / 2 + 0.004, 0);
  const cell = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  faceGeo.setAttribute('cell', cell);
  const faceMat = new MeshStandardMaterial({ map: atlas, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  faceMat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 cell;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = (vMapUv + cell) / vec2(${COLS}.0, ${ROWS}.0);`);
  };
  const faces = new InstancedMesh(faceGeo, faceMat, MAX);
  faces.instanceMatrix.setUsage(DynamicDrawUsage);
  faces.receiveShadow = true;
  faces.frustumCulled = false;

  const matGeo = new PlaneGeometry(1.34, LONG * 1.27);
  matGeo.rotateX(-Math.PI / 2);
  const glow = new InstancedMesh(matGeo, new MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false }), 24);
  glow.frustumCulled = false;
  scene.add(ivory, jade, glow, faces);

  // The round's wind, a red lacquer block, and the banker's disc. Each is a body with a print on top.
  const marker = (body: RoundedBoxGeometry | CylinderGeometry, h: number, color: number) => {
    const m = new Mesh(body, new MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
    m.castShadow = true;
    const top = new Mesh(new PlaneGeometry(0.94, 0.94), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = h / 2 + 0.01;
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
  for (let i = 0; i < MAX; i++) for (const m of [ivory, jade, faces]) m.setMatrixAt(i, NONE);
  let raf = 0, backstop = 0, disposed = false;

  const write = (l: Live) => {
    const n = l.now;
    m4.compose(p.set(n.x, n.y, n.z), q.setFromEuler(e.set(n.rx, n.ry, 0)), sc.setScalar(n.s));
    ivory.setMatrixAt(l.slot, m4);
    jade.setMatrixAt(l.slot, m4);
    faces.setMatrixAt(l.slot, l.to.face === undefined ? NONE : m4);
  };

  const frame = (t: number): boolean => {
    let moving = false;
    for (const l of live.values()) {
      if (l.ms === 0) continue;
      const k = clamp01((t - l.start) / l.ms);
      const a = easeOutCubic(k), { from: f, to } = l;
      const mix = (x: number, y: number) => x + (y - x) * a;
      l.now = { x: mix(f.x, to.x), y: mix(f.y, to.y) + l.arc * 4 * k * (1 - k), z: mix(f.z, to.z), rx: mix(f.rx, to.rx), ry: mix(f.ry, to.ry), s: mix(f.s, to.s) };
      if (k >= 1) l.ms = 0; else moving = true;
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
    for (const m of [ivory, jade, faces, glow]) m.instanceMatrix.needsUpdate = true;
    render();
    return moving;
  };

  const run = () => {
    cancelAnimationFrame(raf);
    clearTimeout(backstop);
    if (disposed) return;
    const tick = () => { if (!disposed && frame(performance.now())) raf = requestAnimationFrame(tick); };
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
        for (const m of [ivory, jade, faces]) m.setMatrixAt(l.slot, NONE);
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
          l = { slot, to: piece, from, start: t + (own === 'd' ? 0 : fresh++ * 18), ms: flies ? FLIGHT_MS : 0, arc: flies && own !== 'w' ? 34 : 0, now: flies ? from : piece };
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
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(backstop);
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
async function faceAtlas(beginner: boolean): Promise<CanvasTexture> {
  const c = document.createElement('canvas');
  c.width = COLS * CELL_W;
  c.height = ROWS * CELL_H;
  const g = c.getContext('2d')!;
  const family = getComputedStyle(document.body).fontFamily;
  await Promise.all([...Array(34).keys(), ...BONUS_FACES.map((_, i) => 34 + i)].map(async i => {
    const x = (i % COLS) * CELL_W, y = Math.floor(i / COLS) * CELL_H;
    if (i >= 34) {
      const b = BONUS_FACES[i - 34];
      const el = b.kind === 'animal' ? createElement(AnimalArt, { animal: b.animal })
        : createElement(FlowerArt, { tile: b.kind === 'flower' ? { kind: 'flower', name: b.flower } : { kind: 'season', name: b.season } });
      g.drawImage(await svgImage(renderToStaticMarkup(el)), x + 6, y + 2, CELL_W - 12, CELL_H - 4);
      return;
    }
    const face = await drawTileFace(i);
    const t = indexToTile(i);
    const honour = beginner ? honourName(t) : null;
    const label = (text: string, color: string, size: number, lx: number, ly: number, align: CanvasTextAlign) => {
      g.font = `800 ${size}px ${family}`;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.fillText(text, lx, ly);
    };
    if (honour) {
      const k = 0.78; // make room for the English name on top
      g.drawImage(face, x + (CELL_W * (1 - k)) / 2, y + CELL_H * (1 - k), CELL_W * k, CELL_H * k);
      label(honour.en, honour.color, 82, x + CELL_W / 2, y + 48, 'center');
      return;
    }
    g.drawImage(face, 0, 0, FACE_W, FACE_H, x, y, CELL_W, CELL_H);
    if (!beginner || t.kind !== 'suit') return;
    // The same corner number TileFace shows, large enough to read on a small tile.
    const tag = beginnerTag(t), low = t.suit === 'character';
    const bx = low ? x + CELL_W - 92 : x, by = low ? y + CELL_H - 112 : y;
    g.fillStyle = '#fbf1dc';
    g.fillRect(bx, by, 92, 112);
    label(tag.label, tag.color, 118, bx + 46, by + 60, 'center');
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

function radial(stops: [number, string][]): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new CanvasTexture(c);
}
const vignette = () => radial([[0, 'rgba(255,236,190,0.10)'], [0.14, 'rgba(255,236,190,0.03)'], [0.3, 'rgba(0,20,12,0.28)'], [0.5, 'rgba(0,14,8,0.62)'], [1, 'rgba(0,10,6,0.8)']]);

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

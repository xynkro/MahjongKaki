// What the table is made of: procedural felt, ivory and jade, the lamp-lit room they reflect, the
// gold inlay and the dust. Every texture is worked out here at start; nothing is downloaded.
// Lazy chunk only.
import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter,
  Mesh, MeshBasicMaterial, PlaneGeometry, Points, RepeatWrapping, Scene, ShaderChunk, ShaderMaterial,
  type MeshPhysicalMaterial, type MeshStandardMaterial, type Texture, type Vector3,
} from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { rng } from '../../lib/rng';
import { fibres, noise, relief } from './look';

type Relief = ReturnType<typeof relief>;
const SIZE = 256;
let made: { felt: Relief; grain: Relief } | null = null;

/** Normal and roughness maps. The sums run once per visit; each renderer gets its own textures. */
export function surfaceMaps() {
  made ??= {
    felt: relief(fibres(SIZE, 11), SIZE, 2.6, [1, 0.78]),
    grain: relief(noise(SIZE, 9, 3, 5, 5), SIZE, 4, [0.72, 1]), // drawn-out clouds, like bone or jade
  };
  const tex = (data: Uint8Array, repeat = 1): DataTexture => {
    const t = new DataTexture(data, SIZE, SIZE);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  const FELT = 16; // one patch of fibres every 150 px
  return {
    feltNormal: tex(made.felt.normal, FELT), feltOrm: tex(made.felt.orm, FELT),
    grainNormal: tex(made.grain.normal), grainOrm: tex(made.grain.orm),
  };
}

/** The room the tiles reflect, in high dynamic range: a hot lamp, two windows, dark green walls.
 *  Nothing bright sits where a tile lying flat would mirror it at you, so faces never glare. */
export function lampRoom(): Scene {
  const room = new Scene();
  const walls = new Mesh(new BoxGeometry(20, 12, 20), new MeshBasicMaterial({ color: new Color(0.16, 0.19, 0.17), side: BackSide }));
  room.add(walls);
  const panel = (w: number, h: number, at: [number, number, number], r: number, g: number, b: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(r, g, b) }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(5, 3, [-7, 4.5, -3], 24, 20, 15); // the lamp
  panel(2, 6, [9, 1.5, -4], 7, 9, 12);    // windows
  panel(2, 6, [9, 1.5, 3], 4, 5, 6);
  panel(8, 1.2, [0, 1.2, 9], 5, 4.2, 3);  // a low glow from your side, for the front edges
  return room;
}

// Colour grade, in linear light: bright light rolls off instead of clipping, shade leans to green,
// light leans to warm. Done inside each surface's shader, so the printed inks stay exactly as drawn.
const GRADE = /* glsl */`
vec3 grade( vec3 c ) {
  c = max( c, 0.0 );
  float peak = max( c.r, max( c.g, c.b ) );
  const float knee = 0.8;
  if ( peak > knee ) {
    float to = 1.0 - ( 1.0 - knee ) * ( 1.0 - knee ) / ( peak + 1.0 - 2.0 * knee );
    c = mix( c * to / peak, vec3( to ), 1.0 - 1.0 / ( 0.12 * ( peak - to ) + 1.0 ) );
  }
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, 1.1 );
  c *= mix( vec3( 0.9, 1.02, 1.0 ), vec3( 1.0, 1.0, 0.99 ), smoothstep( 0.02, 0.55, l ) );
  return clamp( c, 0.0, 1.0 );
}`;
const graded = (src: string) => src
  .replace('#include <common>', `#include <common>\n${GRADE}`)
  .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = grade( gl_FragColor.rgb );');

// Soft shadows on the felt. The comparison shadow map can't say how high the blocker is, but asking
// again from HIGH above the felt finds only blockers higher than that: those get the wide, faint edge.
const SOFT = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
float softShadow( sampler2DShadow map, vec2 size, float intensity, float bias, float radius, vec4 coord ) {
  vec3 p = coord.xyz / coord.w;
  p.z += bias;
  if ( p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0 ) return 1.0;
  float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
  vec2 r = radius / size;
  const float HIGH = 0.019;
  float all = 0.0, high = 0.0, wide = 0.0;
  for ( int i = 0; i < 6; i ++ ) {
    vec2 at = p.xy + vogelDiskSample( i, 6, phi ) * r;
    all += texture( map, vec3( at, p.z ) );
    high += texture( map, vec3( at, p.z - HIGH ) );
  }
  for ( int i = 0; i < 10; i ++ ) wide += texture( map, vec3( p.xy + vogelDiskSample( i, 10, phi ) * r * 4.5, p.z - HIGH ) );
  float low = clamp( ( high - all ) / 6.0, 0.0, 1.0 );
  return mix( 1.0, 1.0 - max( low, 1.0 - wide / 10.0 ), intensity );
}
#endif`;

/** Felt: soft shadows, and the lamp's pool of light falling away to the edges. */
export function feltShader(m: MeshStandardMaterial): void {
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xy;');
    s.fragmentShader = graded(s.fragmentShader)
      .replace('#include <common>', '#include <common>\nvarying vec2 vAt;')
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SOFT}`)
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace('getShadow( directionalShadowMap', 'softShadow( directionalShadowMap'))
      .replace('#include <opaque_fragment>', `
        float pool = 1.0 - smoothstep( 40.0, 640.0, length( vAt * vec2( 1.0, 1.15 ) ) );
        outgoingLight *= mix( vec3( 0.24, 0.31, 0.33 ), vec3( 1.72, 1.62, 1.42 ), pool );
        #include <opaque_fragment>`);
  };
}

/** Ivory or jade: grain in the colour, shade in the seam and at the foot, and light that soaks in
 *  and comes out of the thin side facing you. `top` and `seam` are heights in tile widths. */
export function tileShader(m: MeshPhysicalMaterial, o: { name: string; top: number; seam: number; veins: number; through: [number, number, number]; reach: number }): void {
  const f = (n: number) => n.toFixed(4);
  m.customProgramCacheKey = () => `tile-${o.name}`; // same patch, different numbers: never share a program
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nvarying float vHigh;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec2 cut = fract( float( gl_InstanceID ) * vec2( 0.618, 0.381 ) ); // each tile is cut from a different place
        vNormalMapUv = vNormalMapUv * 0.6 + cut;
        vRoughnessMapUv = vRoughnessMapUv * 0.6 + cut;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLocal = position;
        vHigh = ( instanceMatrix * vec4( position, 1.0 ) ).y / length( instanceMatrix[ 0 ].xyz );`);
    s.fragmentShader = graded(s.fragmentShader)
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nvarying float vHigh;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        diffuseColor.rgb *= 1.0 + ( texture2D( roughnessMap, vRoughnessMapUv ).b - 0.5 ) * ${f(o.veins)};`)
      .replace('#include <aomap_fragment>', `
        vec3 toLamp = directionalLights[ 0 ].direction;
        float facing = dot( normal, toLamp );
        float wrapped = saturate( ( facing + 0.45 ) / 1.45 ) - saturate( facing );
        float soaked = saturate( - facing + 0.25 ) * exp( - ${f(o.reach)} * max( 0.0, ${f(o.top)} - vLocal.y ) );
        reflectedLight.directDiffuse += directionalLights[ 0 ].color * vec3( ${o.through.map(f).join(', ')} ) * ( wrapped * 0.14 + soaked * 0.2 );
        float shade = mix( 0.42, 1.0, smoothstep( 0.0, 0.34, vHigh ) ) * mix( 0.45, 1.0, smoothstep( 0.0, 0.045, abs( vLocal.y - ${f(o.seam)} ) ) );
        reflectedLight.indirectDiffuse *= shade;
        reflectedLight.indirectSpecular *= shade;
        reflectedLight.directDiffuse *= mix( 1.0, shade, 0.5 );`);
  };
}

/** Any other solid thing on the table. */
export const plainShader = (m: MeshPhysicalMaterial): void => { m.onBeforeCompile = s => { s.fragmentShader = graded(s.fragmentShader); }; };

export const MIRRORED = 1; // layer: what the inlay reflects

/** The medallion as burnished gold let into the felt: the one polished flat thing on the table, so
 *  the one real mirror. It sees the sides of the tiles on it, never their faces. */
export function goldInlay(size: number, art: Texture, wear: Texture): Reflector {
  const mirror = new Reflector(new PlaneGeometry(size, size), {
    textureWidth: 512, textureHeight: 512, multisample: 0,
    shader: {
      name: 'GoldInlay',
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, art: { value: null }, wear: { value: null }, mirror: { value: 1 } },
      vertexShader: /* glsl */`
        uniform mat4 textureMatrix; varying vec4 vRef; varying vec2 vUv; varying vec3 vPos;
        void main() {
          vUv = uv; vRef = textureMatrix * vec4( position, 1.0 ); vPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse, art, wear; uniform float mirror; varying vec4 vRef; varying vec2 vUv; varying vec3 vPos;
        void main() {
          vec4 a = texture2D( art, vUv );
          vec3 w = texture2D( wear, vUv * 2.0 ).rgb;
          vec2 at = vRef.xy / vRef.w, blur = vec2( 0.004 ) * ( 0.6 + w.b );
          vec4 r = ( texture2D( tDiffuse, at ) + texture2D( tDiffuse, at + blur ) + texture2D( tDiffuse, at - blur ) + texture2D( tDiffuse, at + vec2( blur.x, - blur.y ) ) ) * 0.25;
          vec3 v = normalize( cameraPosition - vPos );
          float sheen = pow( max( 0.0, dot( reflect( - v, normalize( vec3( ( w.g - 0.8 ) * 0.5, 1.0, ( w.b - 0.5 ) * 0.25 ) ) ), normalize( vec3( -0.3, 0.9, -0.5 ) ) ) ), 14.0 );
          vec3 gold = vec3( 0.66, 0.43, 0.15 );
          vec3 c = a.rgb * 0.35 + gold * ( 0.16 + sheen * 0.5 ) + r.rgb * r.a * gold * 1.5 * mirror;
          gl_FragColor = vec4( c, a.a * ( 0.3 + 0.3 * r.a * mirror ) );
          #include <colorspace_fragment>
        }`,
    },
  });
  const m = mirror.material as ShaderMaterial;
  // Set after the fact: Reflector clones its uniforms, and a cloned texture misses the image arriving.
  m.uniforms.art.value = art;
  m.uniforms.wear.value = wear;
  m.transparent = true;
  m.depthWrite = false;
  return mirror;
}

const POOL = 192;
/** Felt dust and gold sparks, flown by the graphics chip. `busy` says when the last one has gone. */
export function particles(pixelRatio: number) {
  const g = new BufferGeometry();
  const attr = (name: string, n: number) => { const a = new BufferAttribute(new Float32Array(POOL * n), n); g.setAttribute(name, a); return a; };
  const position = attr('position', 3), velocity = attr('velocity', 3), life = attr('life', 4); // born, lasts, size, gold?
  const material = new ShaderMaterial({
    uniforms: { now: { value: 0 }, ratio: { value: pixelRatio } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 velocity; attribute vec4 life; uniform float now, ratio; varying float vFade, vGold;
      void main() {
        float age = now - life.x, k = age / max( life.y, 0.001 );
        vGold = life.w;
        vFade = k < 0.0 || k >= 1.0 ? 0.0 : ( 1.0 - k ) * ( 1.0 - k );
        float slow = ( 1.0 - exp( - 3.5 * age ) ) / 3.5; // air drag
        vec3 p = position + velocity * slow - vec3( 0.0, vGold * 90.0 * age * age, 0.0 );
        p.y = max( p.y, 1.0 );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
        gl_PointSize = vFade > 0.0 ? life.z * ratio * mix( 1.0 + 1.6 * k, 1.0 - 0.6 * k, vGold ) : 0.0;
      }`,
    fragmentShader: /* glsl */`
      varying float vFade, vGold;
      void main() {
        float d = length( gl_PointCoord - 0.5 ) * 2.0;
        float soft = mix( pow( max( 0.0, 1.0 - d ), 1.5 ), pow( max( 0.0, 1.0 - d ), 3.0 ) * 2.5, vGold );
        vec3 c = mix( vec3( 0.5, 0.62, 0.54 ) * 0.6, vec3( 1.0, 0.72, 0.26 ), vGold );
        gl_FragColor = vec4( c, soft * vFade );
      }`,
  });
  const points = new Points(g, material);
  points.frustumCulled = false;
  const rand = rng(3), from = performance.now();
  let next = 0, until = 0;
  const secs = (t: number) => (t - from) / 1000;
  return {
    points,
    ratio(r: number) { material.uniforms.ratio.value = r; },
    /** Thrown out from around a footprint w × d at this spot. */
    burst(at: Pick<Vector3, 'x' | 'y' | 'z'>, w: number, d: number, gold: boolean, t: number) {
      const n = gold ? 30 : 14;
      for (let k = 0; k < n; k++, next = (next + 1) % POOL) {
        const a = ((k + rand()) / n) * Math.PI * 2, lasts = gold ? 0.6 + rand() * 0.5 : 0.45 + rand() * 0.35, out = gold ? 50 + rand() * 90 : 45 + rand() * 60;
        position.setXYZ(next, at.x + (Math.cos(a) * w) / 2, gold ? at.y : 2, at.z + (Math.sin(a) * d) / 2);
        velocity.setXYZ(next, Math.cos(a) * out, gold ? 60 + rand() * 120 : 8 + rand() * 14, Math.sin(a) * out);
        life.setXYZW(next, secs(t), lasts, gold ? 4 + rand() * 4 : 7 + rand() * 8, gold ? 1 : 0);
        until = Math.max(until, t + lasts * 1000);
      }
      for (const b of [position, velocity, life]) b.needsUpdate = true;
    },
    busy(t: number): boolean { material.uniforms.now.value = secs(t); return t < until; },
  };
}

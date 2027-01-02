// 3D 화면(1인칭): three.js로 저택·가구·캐릭터를 그리고, 시점 조작과 클릭 판정을 맡는다.
// 게임 상태(M, st, my, others, path, sel …)는 client.js의 전역 변수를 그대로 읽는다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const cv = document.querySelector('#cv'), labels = document.querySelector('#labels');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#070b16');
scene.fog = new THREE.Fog(0x0b0806, 1.5, 42); // 멀수록 어둠에 잠긴다
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; // 금속·유리의 은은한 반사용
scene.environmentIntensity = 0.22;
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 300);
camera.rotation.order = 'YXZ';
const hemi = new THREE.HemisphereLight(0x8fa3c8, 0x2a2018, 0.35);
scene.add(hemi);

const WALL_H = 2.6, EYE = 1.5;
let yaw = 0, pitch = -0.08; // yaw 0 = 북쪽을 봄, 양수 = 왼쪽으로 돎
window.camYaw = 0;

// ───────── 절차적 질감 (이미지 파일 없이 캔버스로 그린다) ─────────
const rnd = (a, b) => a + Math.random() * (b - a);
function texture(w, h, paint, srgb) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 색 질감과 요철(bump) 질감을 한 쌍으로 만든다. paint(ctx, w, h, bump) 에서 bump=true 면 높이를 회색조로 그린다.
const pair = (w, h, paint) => ({ map: texture(w, h, (x, W, H) => paint(x, W, H, false), true), bumpMap: texture(w, h, (x, W, H) => paint(x, W, H, true), false) });
function speckle(x, w, h, n, a, size = 2) {
  for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * a})`; x.fillRect(Math.random() * w, Math.random() * h, rnd(1, size), rnd(1, size)); }
}
function shade(x, X, Y, W, H, a) { x.fillStyle = a > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${-a})`; x.fillRect(X, Y, W, H); }
function grain(x, X, Y, W, H, n, a, vertical) {
  for (let i = 0; i < n; i++) {
    x.strokeStyle = `rgba(${Math.random() < 0.7 ? '30,15,5' : '255,230,200'},${Math.random() * a})`;
    x.lineWidth = rnd(0.5, 1.6);
    x.beginPath();
    if (vertical) { const px = X + Math.random() * W; x.moveTo(px, Y); x.bezierCurveTo(px + rnd(-3, 3), Y + H / 3, px + rnd(-3, 3), Y + (H * 2) / 3, px + rnd(-2, 2), Y + H); }
    else { const py = Y + Math.random() * H; x.moveTo(X, py); x.bezierCurveTo(X + W / 3, py + rnd(-3, 3), X + (W * 2) / 3, py + rnd(-3, 3), X + W, py + rnd(-2, 2)); }
    x.stroke();
  }
}
const paintPlanks = (base) => (x, w, h, b) => {
  x.fillStyle = b ? '#999' : base; x.fillRect(0, 0, w, h);
  const rows = 8, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r * 0.37 * w) % w;
    for (const sx of [off - w, off]) {
      const len = w * 0.62;
      for (const [px, pw] of [[sx, len], [sx + len, w - len]]) {
        shade(x, px, r * rh, pw, rh, rnd(-0.16, 0.1) * (b ? 0.3 : 1));
        if (!b) { x.save(); x.beginPath(); x.rect(px, r * rh, pw, rh); x.clip(); grain(x, px, r * rh, pw, rh, 14, 0.28); x.restore(); }
        x.fillStyle = b ? '#000' : 'rgba(15,8,3,.75)'; x.fillRect(px, r * rh, 2, rh);
      }
    }
    x.fillStyle = b ? '#000' : 'rgba(15,8,3,.8)'; x.fillRect(0, r * rh, w, 2);
  }
};
const paintTiles = (c1, c2, n = 4) => (x, w, h, b) => {
  const s = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    x.fillStyle = b ? '#aaa' : (i + j) % 2 ? c1 : c2; x.fillRect(i * s, j * s, s, s);
    shade(x, i * s, j * s, s, s, rnd(-0.06, 0.06));
  }
  if (!b) speckle(x, w, h, 900, 0.07);
  x.fillStyle = b ? '#000' : '#2a2a28';
  for (let i = 0; i <= n; i++) { x.fillRect(i * s - 1.5, 0, 3, h); x.fillRect(0, i * s - 1.5, w, 3); }
};
const paintBricks = (base, mortar, rows = 8, cols = 3) => (x, w, h, b) => {
  x.fillStyle = b ? '#111' : mortar; x.fillRect(0, 0, w, h);
  const bh = h / rows, bw = w / cols;
  for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
    const X = c * bw + (r % 2 ? bw / 2 : 0) + 2, Y = r * bh + 2;
    x.fillStyle = b ? '#bbb' : base; x.fillRect(X, Y, bw - 4, bh - 4);
    shade(x, X, Y, bw - 4, bh - 4, rnd(-0.22, 0.12) * (b ? 0.4 : 1));
  }
  speckle(x, w, h, 2500, b ? 0.12 : 0.1, 3);
};
const paintConcrete = (base, cracks = 3, rough = 1) => (x, w, h, b) => {
  x.fillStyle = b ? '#888' : base; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 5000 * rough, 0.1 * Math.min(1, rough * 2), 4);
  for (let i = 0; i < 14; i++) shade(x, Math.random() * w, Math.random() * h, rnd(20, 90), rnd(20, 90), rnd(-0.05, 0.04));
  x.strokeStyle = b ? '#000' : 'rgba(0,0,0,.35)'; x.lineWidth = 1;
  for (let i = 0; i < cracks; i++) { let px = Math.random() * w, py = Math.random() * h; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += rnd(-25, 25); py += rnd(5, 30); x.lineTo(px, py); } x.stroke(); }
};
// 벽 한 칸(폭 1m × 높이 2.6m): 벽지 + 허리 높이 징두리(나무/타일) + 걸레받이 + 몰딩
const paintWall = (paper, wain) => (x, w, h, b) => {
  x.fillStyle = b ? '#888' : paper; x.fillRect(0, 0, w, h);
  if (!b) { for (let i = 0; i < 8; i++) shade(x, (i * w) / 8, 0, w / 16, h, -0.045); speckle(x, w, h, 3000, 0.05); }
  if (wain !== 'glass') {                // 다마스크 무늬: 색은 은은하게, 요철은 살짝 도드라지게
    const step = w / 2, col = b ? 'rgba(255,255,255,.22)' : 'rgba(255,240,210,.075)';
    for (let r = 0; r * step * 0.8 < h * 0.63; r++) for (let c = -1; c < 3; c++) {
      const cx = c * step + (r % 2 ? step / 2 : 0) + step / 2, cy = r * step * 0.8 + step * 0.45;
      x.fillStyle = col;
      x.beginPath(); x.ellipse(cx, cy, step * 0.11, step * 0.24, 0, 0, 6.3); x.fill();
      for (const sgn of [-1, 1]) { x.beginPath(); x.ellipse(cx + sgn * step * 0.17, cy + step * 0.05, step * 0.06, step * 0.15, sgn * 0.6, 0, 6.3); x.fill(); }
      x.beginPath(); x.arc(cx, cy - step * 0.31, step * 0.04, 0, 6.3); x.fill();
      x.beginPath(); x.arc(cx, cy + step * 0.31, step * 0.03, 0, 6.3); x.fill();
    }
  }
  shade(x, 0, 0, w, h * 0.035, b ? 0.5 : 0.12); shade(x, 0, h * 0.035, w, 3, -0.4);          // 천장 몰딩
  const top = h * 0.63;
  if (wain === 'wood') {
    x.fillStyle = b ? '#aaa' : '#6b4528'; x.fillRect(0, top, w, h - top);
    if (!b) grain(x, 0, top, w, h - top, 60, 0.3, true);
    const m = w * 0.12;
    x.fillStyle = b ? '#555' : 'rgba(0,0,0,.35)'; x.fillRect(m, top + m, w - 2 * m, h - top - 2.3 * m);
    if (!b) { x.fillStyle = '#7a5232'; x.fillRect(m + 4, top + m + 4, w - 2 * m - 8, h - top - 2.3 * m - 8); grain(x, m + 4, top + m + 4, w - 2 * m - 8, h - top - 2.3 * m - 8, 30, 0.3, true); }
    x.fillStyle = b ? '#fff' : '#8a5c36'; x.fillRect(0, top - 8, w, 10);                     // 허리 몰딩
    shade(x, 0, top + 2, w, 3, -0.5);
    x.fillStyle = b ? '#fff' : '#3a2415'; x.fillRect(0, h * 0.95, w, h * 0.05);
  } else if (wain === 'tile') {
    const n = 4, s = w / n, rowsN = Math.ceil((h - top) / s);
    for (let i = 0; i < n; i++) for (let j = 0; j < rowsN; j++) { x.fillStyle = b ? '#ccc' : '#e9e6dc'; x.fillRect(i * s + 1.5, top + j * s + 1.5, s - 3, s - 3); shade(x, i * s + 1.5, top + j * s + 1.5, s - 3, s - 3, rnd(-0.05, 0.03)); }
    x.fillStyle = b ? '#000' : '#8a8a82';
    for (let i = 0; i <= n; i++) x.fillRect(i * s - 1.5, top, 3, h - top);
    for (let j = 0; j <= rowsN; j++) x.fillRect(0, top + j * s - 1.5, w, 3);
  } else if (wain === 'glass') {       // 온실: 돌 기단 위에 녹색 창틀과 밤하늘이 비치는 유리
    const gr = x.createLinearGradient(0, 0, 0, top);
    gr.addColorStop(0, b ? '#777' : '#0a1226'); gr.addColorStop(1, b ? '#777' : '#1b2c40');
    x.fillStyle = gr; x.fillRect(0, 0, w, top + 30);
    if (!b) { for (let i = 0; i < 25; i++) { x.fillStyle = `rgba(255,255,255,${rnd(0.2, 0.8)})`; x.fillRect(Math.random() * w, Math.random() * top * 0.7, 1.5, 1.5); } shade(x, w * 0.15, 0, w * 0.12, top, 0.05); }
    x.fillStyle = b ? '#fff' : '#2f4a36';
    x.fillRect(0, 0, 7, top + 30); x.fillRect(w - 7, 0, 7, top + 30); x.fillRect(0, 0, w, 10); x.fillRect(0, top * 0.45, w, 7); x.fillRect(0, top + 22, w, 10);
    x.save(); x.translate(0, top + 32); x.beginPath(); x.rect(0, 0, w, h - top - 32); x.clip(); paintBricks('#7d7a72', '#4a4a46', 3, 2)(x, w, h - top - 32, b); x.restore();
  }
};
// 벽 위아래 구석에 그늘을 깔고(가짜 앰비언트 오클루전) 세월의 얼룩을 입힌다
const aged = (paint) => (x, w, h, b) => {
  paint(x, w, h, b);
  if (b) return;
  let g = x.createLinearGradient(0, 0, 0, h * 0.16); g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, w, h * 0.16);
  g = x.createLinearGradient(0, h * 0.86, 0, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.5)');
  x.fillStyle = g; x.fillRect(0, h * 0.86, w, h * 0.14);
  for (let i = 0; i < 5; i++) { const cx = Math.random() * w, cy = Math.random() * h, r = rnd(30, 90); g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(20,12,4,${rnd(0.03, 0.09)})`); g.addColorStop(1, 'rgba(20,12,4,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); }
};
// 빛무리(전구·불꽃·달 둘레의 번짐)용 질감
const glowTex = texture(128, 128, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }, true);
function glow(parent, color, size, x, y, z) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
  sp.scale.set(size, size, 1); sp.position.set(x, y, z);
  parent.add(sp);
  return sp;
}
const paintRug = (main, edge) => (x, w, h) => {
  x.fillStyle = main; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 6000, 0.12, 3);
  x.strokeStyle = edge; x.lineWidth = 10; x.strokeRect(14, 14, w - 28, h - 28);
  x.lineWidth = 3; x.strokeRect(34, 34, w - 68, h - 68);
  x.fillStyle = edge;
  for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) { const cx = 70 + (i * (w - 140)) / 8, cy = 70 + (j * (h - 140)) / 4; x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4); x.globalAlpha = (i + j) % 2 ? 0.75 : 0.35; x.fillRect(-9, -9, 18, 18); x.restore(); }
};

// ───────── 재질 ─────────
const grainTex = pair(256, 256, (x, w, h, b) => { x.fillStyle = b ? '#999' : '#fff'; x.fillRect(0, 0, w, h); if (b) speckle(x, w, h, 500, 0.1); grain(x, 0, 0, w, h, 120, b ? 0.25 : 0.32, true); });
const stoneTex = pair(256, 256, paintConcrete('#ffffff'));
const WOODS = new Set([0x7a5232, 0x4a2f1c, 0x6b3f22, 0x7a4a26, 0x5e381c, 0xb08a5a, 0x8f6c42, 0x9a7144, 0x6f4f2c, 0x5e3b1e, 0x6b4526, 0xb5894f, 0x553622]);
const METALS = new Set([0xa9b0b6, 0xc9a24a, 0x2a2e33, 0x333333, 0x222222, 0x4d5560, 0x6b7076, 0x9aa3aa, 0x777777, 0xb87333, 0x8a5a2a, 0x2f3a44, 0x6f8fa8, 0x1b1b1b, 0x22262a, 0x111111]);
const STONES = new Set([0x8a8680, 0x5c5852]);
const mats = {};
function mat(c, o) {
  if (!o && mats[c]) return mats[c];
  const p = { color: c, roughness: 0.75, metalness: 0 };
  if (WOODS.has(c)) Object.assign(p, grainTex, { roughness: 0.55, bumpScale: 0.6 });
  else if (METALS.has(c)) Object.assign(p, { roughness: 0.38, metalness: 0.85 });
  else if (STONES.has(c)) Object.assign(p, stoneTex, { roughness: 0.95, bumpScale: 1.2 });
  else if (c === 0xe8ecef) Object.assign(p, { roughness: 0.25 }); // 냉장고 법랑
  const m = new THREE.MeshStandardMaterial({ ...p, ...o });
  if (o && o.emissive != null) m.emissiveIntensity = 2.2;
  if (!o) mats[c] = m;
  return m;
}
const geos = {};
function add(g, geo, c, x, y, z, o) {
  const material = typeof c === 'object' ? c : mat(c, o);
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = !material.transparent && !(o && o.emissive != null);
  m.receiveShadow = true;
  g.add(m);
  return m;
}
// 상자: (x, z)는 타일 중심 기준, y는 바닥면 높이. 모서리를 살짝 둥글려 빛이 맺히게 한다.
function box(g, w, h, d, c, x = 0, y = 0, z = 0, o) {
  const k = w + '|' + h + '|' + d, r = Math.min(0.025, Math.min(w, h, d) * 0.3);
  const geo = geos[k] || (geos[k] = Math.min(w, h, d) >= 0.05 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d));
  return add(g, geo, c, x, y + h / 2, z, o);
}
const cyl = (g, rt, rb, h, c, x = 0, y = 0, z = 0, o) => add(g, new THREE.CylinderGeometry(rt, rb, h, 28), c, x, y + h / 2, z, o);
const ball = (g, r, c, x = 0, y = 0, z = 0, o) => add(g, new THREE.SphereGeometry(r, 24, 16), c, x, y, z, o);
const flames = [];
function flame(g, x, y, z, s = 1) {
  const f = new THREE.Group();
  add(f, new THREE.ConeGeometry(0.16 * s, 0.45 * s, 12), 0xff7a1a, 0, 0.22 * s, 0, { emissive: 0xff5500, transparent: true, opacity: 0.9 });
  add(f, new THREE.ConeGeometry(0.08 * s, 0.28 * s, 12), 0xffe066, 0, 0.16 * s, 0, { emissive: 0xffcc00 });
  const l = new THREE.PointLight(0xff8833, 5 * s, 9, 1.6);
  l.position.y = 0.45;
  f.add(l);
  f.userData.light = l; f.userData.base = 5 * s;
  f.userData.glow = glow(f, 0xff8a3a, 1.5 * s, 0, 0.28 * s, 0);
  f.position.set(x, y, z);
  g.add(f);
  flames.push(f);
  return f;
}
const WOOD = 0x7a5232, DARKWOOD = 0x4a2f1c, STONE = 0x8a8680, STEEL = 0xa9b0b6, GOLD = 0xc9a24a;

// 물건별 모델. 반환값이 함수면 상태가 바뀔 때마다 (v = 서버가 준 겉모습 플래그, t = 시간) 호출된다.
const models = {
  letter(g) { cyl(g, 0.45, 0.45, 0.06, WOOD, 0, 0.55); cyl(g, 0.07, 0.12, 0.55, DARKWOOD); box(g, 0.34, 0.02, 0.22, 0xf3ead6, 0.05, 0.61, 0).rotation.y = 0.4; },
  clock(g) { box(g, 0.55, 1.9, 0.4, DARKWOOD); const f = cyl(g, 0.19, 0.19, 0.03, 0xf5efe0, 0, 1.36, 0.21); f.rotation.x = Math.PI / 2; box(g, 0.02, 0.14, 0.02, 0x111111, 0.03, 1.36, 0.24).rotation.z = -0.6; cyl(g, 0.07, 0.07, 0.03, GOLD, 0, 0.6, 0.21).rotation.x = Math.PI / 2; },
  portrait(g) { box(g, 0.9, 1.0, 0.08, GOLD, 0, 0.5, -0.4); box(g, 0.72, 0.82, 0.04, 0x3b4a5a, 0, 0.59, -0.36); ball(g, 0.16, 0xe0b890, 0, 1.12, -0.33); box(g, 0.34, 0.3, 0.04, 0x2a2a2a, 0, 0.62, -0.33); box(g, 0.5, 0.1, 0.04, 0x8a6a2a, 0, 0.3, -0.36); },
  stand(g) { cyl(g, 0.22, 0.18, 0.5, 0x2f3a44); cyl(g, 0.025, 0.025, 0.9, 0x222222, 0.05, 0.1, 0).rotation.z = 0.15; },
  front(g) {
    box(g, 0.12, 1.7, 0.5, DARKWOOD, -0.5); box(g, 0.12, 1.7, 0.5, DARKWOOD, 0.5); box(g, 1.1, 0.14, 0.5, DARKWOOD, 0, 1.6);
    const d = box(g, 0.9, 1.6, 0.14, 0x6b3f22); ball(d, 0.05, GOLD, 0.3, 0, -0.1);
    const pad = box(g, 0.14, 0.2, 0.06, 0x222222, 0.62, 0.9, -0.28), led = ball(pad, 0.03, 0x550000, 0, 0.05, -0.04, { emissive: 0x330000 });
    return (v, t, s) => { d.visible = !v.open; led.material.emissive.set(v.open ? 0x00ff44 : s.power ? 0xff2200 : 0x110000); };
  },
  desk(g) { box(g, 0.95, 0.08, 0.7, WOOD, 0, 0.6); box(g, 0.08, 0.6, 0.65, DARKWOOD, -0.42); box(g, 0.08, 0.6, 0.65, DARKWOOD, 0.42); box(g, 0.25, 0.02, 0.32, 0xf3ead6, 0.1, 0.68, 0.05).rotation.y = -0.3; },
  drawer(g) {
    box(g, 0.8, 0.75, 0.65, DARKWOOD);
    const d = [0.08, 0.3, 0.52].map((y) => box(g, 0.68, 0.18, 0.06, WOOD, 0, y, 0.33));
    d.forEach((m) => ball(m, 0.03, GOLD, 0, 0, 0.05));
    return (v) => { d[2].position.z = v.open ? 0.55 : 0.33; };
  },
  telescope(g) { for (const a of [0, 2.1, 4.2]) { const l = cyl(g, 0.02, 0.02, 1.0, 0x222222, Math.sin(a) * 0.18, 0, Math.cos(a) * 0.18); l.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35); } const t = cyl(g, 0.07, 0.11, 0.9, GOLD, 0, 0.75, 0); t.rotation.x = -0.9; },
  fireplace(g) {
    box(g, 1.0, 1.3, 0.5, STONE, 0, 0, -0.2); box(g, 0.6, 0.65, 0.3, 0x15100c, 0, 0, 0.0); box(g, 1.1, 0.1, 0.6, 0x5c5852, 0, 1.3, -0.2);
    cyl(g, 0.06, 0.06, 0.5, DARKWOOD, 0, 0.02, 0.05).rotation.z = Math.PI / 2; cyl(g, 0.06, 0.06, 0.5, WOOD, 0, 0.1, 0.1).rotation.set(0, 0.5, Math.PI / 2);
    const f = flame(g, 0, 0.12, 0.08, 1.1);
    const two = box(g, 0.2, 0.2, 0.02, 0xff3300, 0, 0.42, -0.13, { emissive: 0xff2200 });
    return (v, t) => { f.visible = two.visible = !!v.lit; f.scale.y = 1 + Math.sin(t * 9) * 0.12; };
  },
  bookshelf(g) { box(g, 0.5, 1.7, 0.95, DARKWOOD, -0.2); [0xa83232, 0x2f6f9f, 0x3f8f4f, 0xc9a24a].forEach((c, i) => box(g, 0.12, 0.3, 0.8, c, 0.08, 0.12 + i * 0.4, 0)); },
  fridge(g) { box(g, 0.8, 1.7, 0.75, 0xe8ecef); box(g, 0.78, 0.02, 0.02, 0x9aa3aa, 0, 1.15, 0.38); box(g, 0.04, 0.3, 0.04, STEEL, -0.3, 1.25, 0.4); box(g, 0.04, 0.5, 0.04, STEEL, -0.3, 0.5, 0.4); box(g, 0.22, 0.26, 0.01, 0xfff3a0, 0.15, 0.7, 0.38); },
  cabinet(g) { box(g, 0.95, 0.85, 0.55, 0xb08a5a, 0, 0, -0.15); box(g, 0.44, 0.7, 0.03, 0x8f6c42, -0.23, 0.08, 0.13); box(g, 0.44, 0.7, 0.03, 0x8f6c42, 0.23, 0.08, 0.13); ball(g, 0.03, GOLD, -0.05, 0.5, 0.16); ball(g, 0.03, GOLD, 0.05, 0.5, 0.16); },
  stove(g) {
    box(g, 0.9, 0.8, 0.75, STEEL); box(g, 0.6, 0.35, 0.02, 0x22262a, 0, 0.2, 0.38);
    cyl(g, 0.14, 0.14, 0.03, 0x1b1b1b, -0.2, 0.8, 0); cyl(g, 0.14, 0.14, 0.03, 0x1b1b1b, 0.2, 0.8, 0);
    const f = flame(g, -0.2, 0.82, 0, 0.6);
    f.children[0].material.color.set(0x3a8bff); f.children[0].material.emissive.set(0x1144ff);
    return (v) => { f.visible = !!v.lit; };
  },
  sink(g) { box(g, 0.9, 0.8, 0.7, 0xb08a5a); box(g, 0.6, 0.06, 0.45, 0x55606a, 0, 0.78, 0); cyl(g, 0.03, 0.03, 0.3, STEEL, 0, 0.8, 0.28); box(g, 0.04, 0.04, 0.2, STEEL, 0, 1.08, 0.2); },
  wsdoor(g) {
    box(g, 0.12, 1.6, 1.0, DARKWOOD, -0.5); box(g, 0.12, 1.6, 1.0, DARKWOOD, 0.5);
    const d = box(g, 0.9, 1.5, 0.14, 0x7a4a26); ball(d, 0.05, GOLD, 0.3, 0, 0.1); box(d, 0.5, 0.5, 0.03, 0x5e381c, 0, 0.1, 0.07);
    return (v) => { d.visible = !v.open; };
  },
  ghdoor(g) {
    box(g, 0.12, 1.6, 1.0, 0x3e5c44, -0.5); box(g, 0.12, 1.6, 1.0, 0x3e5c44, 0.5);
    const d = box(g, 0.9, 1.5, 0.08, 0x9fd8e8, 0, 0, 0, { transparent: true, opacity: 0.45 }); box(d, 0.9, 0.06, 0.1, 0x3e5c44, 0, -0.03, 0); ball(d, 0.05, GOLD, 0.3, 0, 0.08);
    return (v) => { d.visible = !v.open; };
  },
  bench(g) { box(g, 1.0, 0.1, 0.7, WOOD, 0, 0.62); for (const [x, z] of [[-0.42, -0.28], [0.42, -0.28], [-0.42, 0.28], [0.42, 0.28]]) box(g, 0.08, 0.62, 0.08, DARKWOOD, x, 0, z); box(g, 0.3, 0.14, 0.2, 0x8a2a2a, -0.2, 0.72, 0); box(g, 0.05, 0.04, 0.35, 0x333333, 0.2, 0.72, 0).rotation.y = 0.6; },
  shelf(g) { box(g, 0.95, 0.06, 0.4, WOOD, 0, 0.5, -0.2); box(g, 0.95, 0.06, 0.4, WOOD, 0, 1.0, -0.2); box(g, 0.06, 1.3, 0.4, DARKWOOD, -0.46, 0, -0.2); box(g, 0.06, 1.3, 0.4, DARKWOOD, 0.46, 0, -0.2); box(g, 0.4, 0.22, 0.25, 0xc0392b, -0.15, 0.56, -0.2); cyl(g, 0.09, 0.09, 0.22, 0x2e6b8a, 0.25, 1.06, -0.2); cyl(g, 0.07, 0.07, 0.16, 0x777777, 0.05, 1.06, -0.2); },
  machine(g) {
    box(g, 0.95, 0.7, 0.8, 0x4d5560); box(g, 0.4, 0.25, 0.04, 0x111111, 0, 0.3, 0.41);
    const num = box(g, 0.12, 0.16, 0.02, 0x333333, 0, 0.35, 0.44, { emissive: 0x000000 });
    const gears = [[-0.22, 0.95, 0.24, 0xc9a24a], [0.14, 1.05, 0.18, 0xa9b0b6], [0.34, 0.8, 0.13, 0xb87333]].map(([x, y, r, c]) => { const m = add(g, new THREE.CylinderGeometry(r, r, 0.08, 8), c, x, y, 0); m.rotation.x = Math.PI / 2; return m; });
    return (v, t, s) => { num.material.emissive.set(s.power ? 0xff8800 : 0); if (s.power) gears.forEach((m, i) => { m.rotation.y = t * (i % 2 ? -2 : 2); }); };
  },
  board(g) { box(g, 0.06, 1.2, 0.06, DARKWOOD, -0.35); box(g, 0.06, 1.2, 0.06, DARKWOOD, 0.35); box(g, 0.9, 0.6, 0.05, 0xb5894f, 0, 0.6, 0); box(g, 0.22, 0.26, 0.02, 0xf3ead6, -0.15, 0.78, 0.04); box(g, 0.2, 0.2, 0.02, 0xfff3a0, 0.2, 0.7, 0.04); },
  fountain(g) {
    cyl(g, 0.5, 0.5, 0.35, STONE); cyl(g, 0.42, 0.42, 0.02, 0x3f8fc4, 0, 0.3, 0, { transparent: true, opacity: 0.75 }); cyl(g, 0.07, 0.1, 0.8, STONE); ball(g, 0.12, STONE, 0, 0.85, 0);
    const h = add(g, new THREE.TorusGeometry(0.1, 0.025, 8, 16), 0x8a5a2a, 0.22, 0.2, 0.1); h.rotation.x = Math.PI / 2;
    return (v) => { h.visible = !v.empty; };
  },
  pot(g) {
    cyl(g, 0.24, 0.17, 0.35, 0xa0522d); cyl(g, 0.02, 0.02, 0.4, 0x556b2f, 0, 0.35, 0);
    const dead = ball(g, 0.07, 0x6b4f2a, 0.05, 0.72, 0);
    const fl = new THREE.Group(); g.add(fl);
    [[0, 0.8, 0], [-0.14, 0.68, 0.06], [0.14, 0.7, -0.05]].forEach(([x, y, z]) => { ball(fl, 0.09, 0x4d7cff, x, y, z, { emissive: 0x1a2f88 }); ball(fl, 0.035, 0xffe066, x, y + 0.07, z); });
    return (v) => { fl.visible = !!v.bloom; dead.visible = !v.bloom; };
  },
  wcan(g) { box(g, 0.8, 0.4, 0.55, WOOD); cyl(g, 0.16, 0.13, 0.26, 0x6f8fa8, 0.1, 0.4, 0); box(g, 0.25, 0.03, 0.03, 0x6f8fa8, 0.3, 0.55, 0).rotation.z = 0.5; },
  planter(g) { cyl(g, 0.36, 0.26, 0.5, 0x8f4a2a); ball(g, 0.36, 0x2f7f3f, 0, 0.8, 0); ball(g, 0.24, 0x3f9f4f, 0.18, 1.08, 0.05); ball(g, 0.2, 0x3f9f4f, -0.2, 1.0, -0.08); },
  glass(g) {
    box(g, 0.5, 1.6, 0.1, 0x3e5c44, 0, 0, -0.5); box(g, 0.5, 1.6, 0.1, 0x3e5c44, 0, 0, 0.5);
    const p = box(g, 0.1, 1.5, 0.92, 0x9fd8e8, 0, 0, 0, { transparent: true, opacity: 0.4 });
    const cr = new THREE.Group(); g.add(cr);
    [0.4, -0.7, 1.3, 2.2].forEach((a, i) => { box(cr, 0.02, 0.5 + i * 0.1, 0.02, 0xffffff, -0.07, 0.45, 0, { emissive: 0xffffff }).rotation.x = a; });
    return (v) => { p.visible = !v.open; cr.visible = !!v.cracked && !v.open; };
  },
  fusebox(g) {
    box(g, 0.08, 0.9, 0.08, 0x333333, 0, 0, -0.3); box(g, 0.6, 0.6, 0.2, 0x6b7076, 0, 0.75, -0.3);
    const lid = box(g, 0.56, 0.56, 0.03, 0x8a5a3a, 0, 0.77, -0.19), led = ball(g, 0.05, 0x330000, 0.2, 1.42, -0.3, { emissive: 0x440000 });
    return (v) => { lid.visible = !v.open; led.material.emissive.set(v.on ? 0x33ff66 : 0x440000); };
  },
  crate(g) { box(g, 0.75, 0.7, 0.75, 0x9a7144); box(g, 0.78, 0.08, 0.78, 0x6f4f2c, 0, 0.3, 0); },
  chest(g) { box(g, 0.85, 0.4, 0.55, 0x5e3b1e); const l = cyl(g, 0.275, 0.275, 0.85, 0x6b4526, 0, 0.26, 0); l.rotation.z = Math.PI / 2; box(g, 0.1, 0.16, 0.03, GOLD, 0, 0.3, 0.28); },
  gate(g) {
    box(g, 0.12, 1.6, 0.5, STONE, -0.5); box(g, 0.12, 1.6, 0.5, STONE, 0.5); box(g, 1.1, 0.14, 0.5, STONE, 0, 1.5);
    const bars = new THREE.Group(); g.add(bars);
    for (let i = -2; i <= 2; i++) cyl(bars, 0.035, 0.035, 1.5, 0x2a2e33, i * 0.18, 0, 0);
    box(bars, 0.9, 0.05, 0.05, 0x2a2e33, 0, 0.9, 0);
    const lock = box(g, 0.14, 0.18, 0.08, GOLD, 0.3, 0.75, 0.08);
    const wheel = add(g, new THREE.TorusGeometry(0.16, 0.03, 8, 18), 0x8a5a2a, -0.25, 0.9, 0.12);
    const water = box(g, 0.9, 0.02, 0.4, 0x3f8fc4, 0, 0, 0, { emissive: 0x113355 });
    return (v, t) => { bars.visible = lock.visible = !v.open; wheel.visible = !!v.valve; water.visible = !!v.open; if (v.open) wheel.rotation.z = t; };
  },
};


// Tripo로 만든 3D 모델(public/models/*.glb). 불러오면 코드로 그린 기본 도형 중 앞쪽 몇 개를 감추고 대신 놓는다.
// 파일을 못 읽으면 기본 도형이 그대로 남는다. [목표 높이(m), 감출 기본 도형 수, y회전, x이동, z이동, 최대 폭]
const GLB = {
  clock: [2.15, 5, 0, 0, 0, 0.8],
  // 벽난로: 모델 안쪽에 그려진 불을 그을음 판으로 가리고(불은 퍼즐로 붙인다), 장작과 불꽃을 화실 안으로 옮긴다
  fireplace: [1.5, 3, 0, 0, -0.12, 1.25, (g) => {
    box(g, 0.56, 0.5, 0.02, 0x0d0a08, 0, 0.1, -0.24).castShadow = false;
    for (const i of [3, 4]) { g.children[i].scale.setScalar(0.62); g.children[i].position.z -= 0.13; }
    g.children[5].position.z = -0.06;
  }],
  bookshelf: [1.9, 5, Math.PI / 2, -0.3, 0, 1.0],
  chest: [0.62, 3, 0, 0, 0, 0.9],
  fountain: [0.95, 4, 0, 0, 0, 1.05],
};
const gltfLoader = new GLTFLoader();
function upgrade(o, g) {
  const c = GLB[o.id];
  if (!c) return;
  const [height, nHide, ry, dx, dz, maxW, after] = c, prim = g.children.slice(0, nHide);
  gltfLoader.load('models/' + o.id + '.glb', (res) => {
    const m = res.scene, b = new THREE.Box3().setFromObject(m), size = b.getSize(new THREE.Vector3()), ctr = b.getCenter(new THREE.Vector3());
    const k = Math.min(height / size.y, maxW / size.x);
    m.scale.setScalar(k);
    m.position.set(-ctr.x * k, -b.min.y * k, -ctr.z * k);
    const w = new THREE.Group();
    w.add(m); w.rotation.y = ry; w.position.set(dx, 0, dz);
    w.traverse((n) => { n.userData.obj = o; if (n.isMesh) { n.castShadow = n.receiveShadow = true; if (n.material.map) n.material.map.anisotropy = 8; } });
    for (const p of prim) p.visible = false;
    g.add(w);
    if (after) { after(g); g.traverse((n) => { n.userData.obj = o; }); }
  }, undefined, () => {});
}

// ───────── 월드 만들기 ─────────
const rep = (p, u, v) => { p.map.repeat.set(u, v); p.bumpMap.repeat.set(u, v); return p; };
const STYLE = {
  lobby:      { floor: () => pair(512, 512, paintPlanks('#7a5535')), wall: paintWall('#74826e', 'wood'), light: 0xffd9a8, rug: ['#6b1f24', '#c9a24a'], beams: true, rough: 0.5 },
  study:      { floor: () => pair(512, 512, paintPlanks('#5a3c26')), wall: paintWall('#8a4a44', 'wood'), light: 0xffd2a0, rug: ['#1f3a4a', '#c9a24a'], beams: true, rough: 0.5 },
  kitchen:    { floor: () => pair(512, 512, paintTiles('#d8d4c8', '#4a5658')), wall: paintWall('#d6cfba', 'tile'), light: 0xf4f1e6, rough: 0.3 },
  workshop:   { floor: () => pair(512, 512, paintConcrete('#7a756c')), wall: paintBricks('#8a4a3a', '#3a2a24', 10, 2), light: 0xffe2b8, beams: true, rough: 0.9 },
  basement:   { floor: () => pair(512, 512, paintConcrete('#4f5054')), wall: paintBricks('#6a6d70', '#2a2b2d', 7, 2), light: 0xc8d6ff, rough: 0.95 },
  greenhouse: { floor: () => pair(512, 512, paintBricks('#8a8578', '#3f4a3a', 4, 3)), wall: paintWall('#000', 'glass'), light: 0xa8c4ff, rough: 0.9 },
};
const LINTEL = { wsdoor: 0x4a2f1c, ghdoor: 0x3e5c44, front: 0x4a2f1c, gate: 0x8a8680, glass: 0x3e5c44 };
let built = false, objG = {}, walls, curtain, players = {}, marker, ring, spot, candle, roomLights = {}, bulbs = [], halos = [], dust, powerK = 0;
const DUST_N = 220, dustV = new Float32Array(DUST_N * 3);
function build() {
  built = true;
  const flat = (w, h, m, x, y, z, up) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.rotation.x = up ? -Math.PI / 2 : Math.PI / 2; p.position.set(x, y, z); p.receiveShadow = true; scene.add(p); return p; };
  const ceilTex = rep(pair(256, 256, paintConcrete('#cfc7b6', 0, 0.2)), 3, 3);
  const CEIL = new THREE.MeshStandardMaterial({ ...ceilTex, roughness: 0.95, bumpScale: 0.8 });
  const PLASTER = mat(0x9a8f80), TRIM = mat(0x4a2f1c);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  const isWall = (x, y) => !floor.has(x + ',' + y) && !objAt[x + ',' + y];

  for (const [id, r] of Object.entries(M.rooms)) {
    const s = STYLE[id], cx = r.x + r.w / 2, cz = r.y + r.h / 2;
    flat(r.w, r.h, new THREE.MeshStandardMaterial({ ...rep(s.floor(), r.w / 2, r.h / 2), roughness: s.rough, bumpScale: 1.2 }), cx, 0, cz, true);
    if (id === 'greenhouse') {           // 유리 지붕과 창살
      flat(r.w, r.h, mat(0x9fd8e8, { transparent: true, opacity: 0.12, roughness: 0.05, side: THREE.DoubleSide }), cx, WALL_H, cz, false).receiveShadow = false;
      for (let x = r.x; x <= r.x + r.w; x += 2.2) box(scene, 0.07, 0.07, r.h, 0x3e5c44, x, WALL_H - 0.07, cz).castShadow = false;
      for (let z = r.y; z <= r.y + r.h; z += 3) box(scene, r.w, 0.07, 0.07, 0x3e5c44, cx, WALL_H - 0.07, z).castShadow = false;
    } else {
      flat(r.w, r.h, CEIL, cx, WALL_H, cz, false);
      if (s.beams) for (let x = r.x + 1.5; x < r.x + r.w; x += 2.7) box(scene, 0.22, 0.2, r.h, 0x4a2f1c, x, WALL_H - 0.2, cz).castShadow = false;
    }
    // 방 안쪽을 향한 벽면 (방마다 다른 벽지)
    const wallMat = new THREE.MeshStandardMaterial({ ...pair(256, 640, aged(s.wall)), roughness: 0.88, bumpScale: 1.6 }), faces = [];
    for (let x = r.x; x < r.x + r.w; x++) {
      if (isWall(x, r.y - 1)) faces.push([x + 0.5, r.y + 0.004, 0]);
      if (isWall(x, r.y + r.h)) faces.push([x + 0.5, r.y + r.h - 0.004, Math.PI]);
    }
    for (let y = r.y; y < r.y + r.h; y++) {
      if (isWall(r.x - 1, y)) faces.push([r.x + 0.004, y + 0.5, Math.PI / 2]);
      if (isWall(r.x + r.w, y)) faces.push([r.x + r.w - 0.004, y + 0.5, -Math.PI / 2]);
    }
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, WALL_H), wallMat, faces.length);
    faces.forEach(([x, z, a], i) => im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, WALL_H / 2, z), q.setFromAxisAngle(UP, a), one)));
    im.receiveShadow = true;
    scene.add(im);
    if (s.rug) flat(5, 3, new THREE.MeshStandardMaterial({ map: texture(512, 308, paintRug(...s.rug), true), roughness: 1 }), cx, 0.006, cz, true);
    // 천장 등
    const cord = id === 'greenhouse' ? 0.5 : 0.32;
    cyl(scene, 0.008, 0.008, cord, 0x222222, cx, WALL_H - cord, cz).castShadow = false;
    const sh = add(scene, new THREE.ConeGeometry(0.24, 0.16, 24, 1, true), mat(0x2f3a44, { side: THREE.DoubleSide, metalness: 0.7, roughness: 0.4 }), cx, WALL_H - cord - 0.05, cz); sh.castShadow = false;
    const bulb = ball(scene, 0.055, 0xfff2cc, cx, WALL_H - cord - 0.1, cz, { emissive: s.light }); bulbs.push(bulb.material);
    halos.push(glow(scene, s.light, 1.1, cx, WALL_H - cord - 0.1, cz));
    const l = new THREE.PointLight(s.light, 0, 16, 1.7);
    l.position.set(cx, 2.05, cz);
    scene.add(l); roomLights[id] = l;
  }
  // 통로와 문턱
  const passage = (x, y, c) => {
    flat(1, 1, mat(0x553622), x + 0.5, 0.001, y + 0.5, true); flat(1, 1, CEIL, x + 0.5, WALL_H, y + 0.5, false);
    if (c == null) {                     // 문 없는 통로: 양옆에 문설주
      const alongX = floor.has(x - 1 + ',' + y) && floor.has(x + 1 + ',' + y);
      for (const d of [0.03, 0.97]) alongX ? box(scene, 1, WALL_H, 0.06, 0x4a2f1c, x + 0.5, 0, y + d) : box(scene, 0.06, WALL_H, 1, 0x4a2f1c, x + d, 0, y + 0.5);
    } else box(scene, 1, WALL_H - 1.6, 1, c, x + 0.5, 1.6, y + 0.5);
  };
  for (const [x, y] of M.gaps) passage(x, y);
  for (const o of M.objs) if (o.door || o.exit) passage(o.x, o.y, LINTEL[o.id] || 0x9a8f80);
  // 벽 몸체 (시야 가림·클릭 판정에도 쓴다)
  const cells = [];
  for (let y = 0; y < M.H; y++) for (let x = 0; x < M.W; x++) if (isWall(x, y)) cells.push([x, y]);
  walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, WALL_H, 1), PLASTER, cells.length);
  cells.forEach(([x, y], i) => walls.setMatrixAt(i, m4.makeTranslation(x + 0.5, WALL_H / 2, y + 0.5)));
  scene.add(walls);
  // 불빛이 없을 때 지하실 입구를 가리는 어둠
  curtain = new THREE.Mesh(new THREE.PlaneGeometry(1, WALL_H), new THREE.MeshBasicMaterial({ color: 0x020204, side: THREE.DoubleSide, fog: false }));
  curtain.position.set(18.5, WALL_H / 2, 10.05);
  scene.add(curtain);
  // 물건
  for (const o of M.objs) {
    const g = new THREE.Group();
    g.position.set(o.x + 0.5, 0, o.y + 0.5);
    if (o.id === 'front') g.rotation.y = Math.PI;       // 남쪽 벽: 방 안쪽(북)을 향하게
    g.userData.update = models[o.id] ? models[o.id](g) : void box(g, 0.7, 0.7, 0.7, 0x888888);
    g.traverse((n) => { n.userData.obj = o; });
    scene.add(g); objG[o.id] = g;
    upgrade(o, g);
  }
  // 조명: 지금 있는 방을 비추는 그림자 조명 하나 + 들고 다니는 촛불
  spot = new THREE.SpotLight(0xffe6c4, 0, 0, 1.25, 0.6, 1.7);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.radius = 5;
  spot.shadow.camera.near = 0.3; spot.shadow.camera.far = 9;
  spot.shadow.bias = -0.0008; spot.shadow.normalBias = 0.02;
  candle = new THREE.PointLight(0xffb366, 0, 11, 1.5);
  scene.add(spot, spot.target, candle);
  // 밤하늘의 별 (온실 유리 너머로 보인다)
  const sp = [];
  for (let i = 0; i < 700; i++) { const a = Math.random() * 6.283, e = Math.random() * 1.4 + 0.1; sp.push(Math.cos(a) * Math.cos(e) * 200, Math.sin(e) * 200, Math.sin(a) * Math.cos(e) * 200); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdde6ff, size: 1.6, sizeAttenuation: false, fog: false })));
  // 달: 온실 유리 지붕 너머에 떠 있다
  const moon = new THREE.Mesh(new THREE.CircleGeometry(7, 40), new THREE.MeshBasicMaterial({ color: 0xf2f4ff, fog: false }));
  const gh = M.rooms.greenhouse, mp = new THREE.Vector3(gh.x + gh.w / 2 + 30, 170, gh.y + gh.h / 2 - 60);
  moon.position.copy(mp); moon.lookAt(gh.x + gh.w / 2, 0, gh.y + gh.h / 2);
  scene.add(moon);
  glow(scene, 0x9fb4ff, 70, mp.x, mp.y, mp.z).material.fog = false;
  // 빛 속을 떠다니는 먼지
  const dp = new Float32Array(DUST_N * 3);
  for (let i = 0; i < DUST_N; i++) { dp[i * 3] = rnd(-4, 4); dp[i * 3 + 1] = rnd(0.15, 2.5); dp[i * 3 + 2] = rnd(-4, 4); dustV[i * 3] = rnd(-0.05, 0.05); dustV[i * 3 + 1] = rnd(-0.03, 0.012); dustV[i * 3 + 2] = rnd(-0.05, 0.05); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  dust = new THREE.Points(dg, new THREE.PointsMaterial({ map: glowTex, color: 0xffe2b8, size: 0.035, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
  dust.frustumCulled = false;
  scene.add(dust);
  marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 }));
  marker.rotation.x = -Math.PI / 2;
  ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.7, 40), new THREE.MeshBasicMaterial({ color: 0xf0b651, transparent: true, opacity: 0.8 }));
  ring.rotation.x = -Math.PI / 2;
  scene.add(marker, ring);
}
// 사람 모양 캐릭터: 옷 색 = 플레이어 색, 걸을 때 팔다리를 흔든다
function playerMesh(p) {
  const g = new THREE.Group();
  const M3 = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r, transparent: true });
  const cloth = M3(p.color, 0.85), skin = M3(0xe2b48c, 0.6), dark = M3(0x2a2420, 0.8);
  const part = (parent, geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = true; parent.add(me); return me; };
  const limb = (x, y, len, r, m) => { const piv = new THREE.Group(); piv.position.set(x, y, 0); part(piv, new THREE.CapsuleGeometry(r, len - 2 * r, 6, 14), m, 0, -len / 2, 0); g.add(piv); return piv; };
  const legs = [limb(-0.09, 0.84, 0.84, 0.075, dark), limb(0.09, 0.84, 0.84, 0.075, dark)];
  part(g, new THREE.CapsuleGeometry(0.17, 0.34, 6, 16), cloth, 0, 1.12, 0).scale.z = 0.75;
  const arms = [limb(-0.24, 1.38, 0.58, 0.052, cloth), limb(0.24, 1.38, 0.58, 0.052, cloth)];
  arms.forEach((a) => part(a, new THREE.SphereGeometry(0.055, 12, 10), skin, 0, -0.6, 0));
  part(g, new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), skin, 0, 1.45, 0);
  part(g, new THREE.SphereGeometry(0.125, 24, 18), skin, 0, 1.6, 0);
  const hair = part(g, new THREE.SphereGeometry(0.133, 24, 18, 0, 6.3, 0, 1.75), dark, 0, 1.615, -0.015); hair.rotation.x = -0.35;
  for (const x of [-0.045, 0.045]) part(g, new THREE.SphereGeometry(0.016, 8, 8), dark, x, 1.615, 0.116);
  const el = document.createElement('div');
  el.className = 'plabel'; el.style.color = p.color;
  labels.appendChild(el);
  scene.add(g);
  return { g, mats: [cloth, skin, dark], legs, arms, el, lx: 0, lz: 0, phase: 0, amp: 0 };
}

// ───────── 매 프레임 ─────────
const v3 = new THREE.Vector3(), ray = new THREE.Raycaster();
function place(el, x, y, z) {
  v3.set(x, y, z).project(camera);
  const on = v3.z < 1 && Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.1;
  el.style.display = on ? '' : 'none';
  if (on) el.style.transform = `translate(-50%,-100%) translate(${((v3.x + 1) / 2) * cv.clientWidth}px,${((1 - v3.y) / 2) * cv.clientHeight}px)`;
}
// 벽에 가려 보이지 않는 지점인지
function hidden(x, y, z) {
  v3.set(x, y, z).sub(camera.position);
  const d = v3.length();
  ray.set(camera.position, v3.normalize());
  ray.far = d;
  const blocked = ray.intersectObject(walls).length > 0;
  ray.far = Infinity;
  return blocked;
}
// 화면의 한 점이 가리키는 물건 (없으면 null)
function objUnder(nx, ny) {
  ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const hit = ray.intersectObjects([walls, ...Object.values(objG).filter((g) => g.visible)], true).find((h) => h.object.visible);
  const o = hit && hit.object.userData.obj;
  return o && visible(o) && !(o.door && st.objs[o.id].open) ? o : null;
}
// 화면 한가운데(조준점)로 바라보고 있는, 손이 닿는 물건 — E 키가 우선 이것을 쓴다
window.aimed = () => { const o = built ? objUnder(0, 0) : null; return o && near(o) ? o : null; };

const hotEl = document.createElement('div');
hotEl.className = 'plabel hot';
labels.appendChild(hotEl);

window.resize3d = () => {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
};
addEventListener('resize', window.resize3d);

const objById = {};
const turnTo = (target, k) => { let d = target - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * k; };
let lastT = 0, prevX = 0, prevY = 0, face = null, drag = null, walked = 0, lastRoom = 'lobby';
window.render3d = () => {
  if (!built) { build(); window.resize3d(); prevX = my.x; prevY = my.y; for (const o of M.objs) objById[o.id] = o; }
  const t = performance.now() / 1000, dt = Math.min(0.1, t - lastT);
  lastT = t;
  const here = roomOf(my.x, my.y), blind = here === 'basement' && !st.light;
  if (here) lastRoom = here;
  // 조명: 전기가 들어오기 전에는 어둑하고, 들어오면 환해진다
  // 켜질 때는 서서히 밝아지고, 그 전에는 낡은 전구가 이따금 깜빡인다
  powerK += ((st.power ? 1 : 0) - powerK) * Math.min(1, dt * 1.4);
  const buzz = 1 - (1 - powerK) * (Math.sin(t * 3.1) + Math.sin(t * 7.3) + Math.sin(t * 13.7) > 2.15 ? 0.5 + 0.3 * Math.sin(t * 61) : 0);
  const pw = (0.6 + 0.4 * powerK) * buzz;
  hemi.intensity = blind ? 0 : 0.45 + 0.25 * powerK;
  scene.environmentIntensity = blind ? 0 : 0.22 * (0.6 + 0.4 * powerK);
  for (const id in roomLights) roomLights[id].intensity = (id === 'basement' ? powerK : 1) * 7 * pw * (id === lastRoom ? 0.45 : 1);
  for (const m of bulbs) m.emissiveIntensity = (0.5 + 3.5 * powerK) * buzz;
  for (const h of halos) h.material.opacity = blind ? 0 : (0.16 + 0.4 * powerK) * buzz;
  const R = M.rooms[lastRoom];
  spot.position.set(R.x + R.w / 2, 2.1, R.y + R.h / 2);
  spot.target.position.set(R.x + R.w / 2, 0, R.y + R.h / 2);
  spot.intensity = (lastRoom === 'basement' ? powerK : 1) * 26 * pw;
  const flick = 0.85 + 0.1 * Math.sin(t * 11) + 0.08 * Math.sin(t * 23.7) + 0.05 * Math.sin(t * 37.3);
  candle.intensity = st.inv.includes('litcandle') ? 4.5 * flick : 0;
  for (const f of flames) if (f.visible) { f.userData.light.intensity = f.userData.base * flick; f.userData.glow.material.opacity = 0.45 * flick; f.scale.y = 0.9 + 0.25 * flick * Math.abs(Math.sin(t * 7 + f.position.x)); }
  scene.fog.far = blind ? 2.2 : 42;
  curtain.visible = !st.light;
  for (const o of M.objs) {
    const g = objG[o.id];
    g.visible = o.room !== 'basement' || st.light || o.exit;
    if (g.userData.update) g.userData.update(st.objs[o.id] || {}, t, st);
  }
  // 시점: 방향키로 돌기, 길 따라 걸을 때는 가는 방향을 자동으로 바라본다
  if (!/INPUT|TEXTAREA/.test(document.activeElement.tagName)) yaw += ((keys.arrowleft ? 1 : 0) - (keys.arrowright ? 1 : 0)) * 2.4 * dt;
  const mx = my.x - prevX, mz = my.y - prevY, moved = Math.hypot(mx, mz);
  prevX = my.x; prevY = my.y;
  if (moved < 1) walked += moved;
  if (pending) face = pending;
  if (!drag) {
    if (path.length > 0 && moved > 0.002) turnTo(Math.atan2(-mx, -mz), Math.min(1, dt * 7));
    else if (face && !path.length) {
      const want = Math.atan2(-(face.x + 0.5 - my.x), -(face.y + 0.5 - my.y));
      turnTo(want, Math.min(1, dt * 9));
      if (Math.abs(Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw))) < 0.03) face = null;
    }
  } else face = null;
  if (!path.length && !pending && face && Math.hypot(face.x + 0.5 - my.x, face.y + 0.5 - my.y) > 2.5) face = null;
  window.camYaw = yaw;
  camera.position.set(my.x, EYE + Math.sin(walked * 3.4) * 0.028, my.y); // 걸음에 맞춰 살짝 흔들린다
  camera.rotation.set(pitch, yaw, 0);
  camera.updateMatrixWorld();
  candle.position.set(my.x - Math.sin(yaw) * 0.25, 1.25, my.y - Math.cos(yaw) * 0.25);
  // 먼지: 천천히 떠다니며, 시야를 벗어나면 반대편에서 다시 나타난다
  dust.visible = !blind;
  const dpos = dust.geometry.attributes.position, da = dpos.array;
  for (let i = 0; i < DUST_N * 3; i += 3) {
    da[i] += (dustV[i] + Math.sin(t * 0.5 + i) * 0.02) * dt; da[i + 1] += dustV[i + 1] * dt; da[i + 2] += (dustV[i + 2] + Math.cos(t * 0.4 + i) * 0.02) * dt;
    if (da[i] - my.x > 4) da[i] -= 8; else if (da[i] - my.x < -4) da[i] += 8;
    if (da[i + 2] - my.y > 4) da[i + 2] -= 8; else if (da[i + 2] - my.y < -4) da[i + 2] += 8;
    if (da[i + 1] < 0.1) da[i + 1] = 2.5; else if (da[i + 1] > 2.55) da[i + 1] = 0.15;
  }
  dpos.needsUpdate = true;
  // 공간음: 벽난로·괘종시계·기계는 가까울수록 크게, 다른 방에서는 벽 너머로 희미하게
  const vol = (id, on) => { const o = on && objById[id]; if (!o) return 0; const k = Math.max(0, 1 - Math.hypot(o.x + 0.5 - my.x, o.y + 0.5 - my.y) / 11); return k * k * (o.room === lastRoom ? 1 : 0.3); };
  Snd.ambient({ room: lastRoom, power: !!st.power, fire: vol('fireplace', (st.objs.fireplace || {}).lit), clock: vol('clock', true), machine: vol('machine', st.power) });
  // 다른 플레이어 (내 모습은 그리지 않는다)
  const seen = {};
  for (const p of st.players) {
    const pos = others[p.id];
    if (p.id === pid || !pos) continue;
    seen[p.id] = 1;
    const P = players[p.id] || (players[p.id] = playerMesh(p));
    const dx = pos.x - P.lx, dz = pos.y - P.lz, sp = Math.hypot(dx, dz);
    if (sp > 0.004) P.g.rotation.y = Math.atan2(dx, dz);
    P.lx = pos.x; P.lz = pos.y;
    P.phase += Math.min(sp, 0.5) * 4.2;
    P.amp += ((sp > 0.004 ? 1 : 0) - P.amp) * Math.min(1, dt * 8);
    const sw = Math.sin(P.phase) * 0.65 * P.amp;
    P.legs[0].rotation.x = sw; P.legs[1].rotation.x = -sw;
    P.arms[0].rotation.x = -sw * 0.8; P.arms[1].rotation.x = sw * 0.8;
    P.g.position.set(pos.x, Math.abs(Math.cos(P.phase)) * 0.025 * P.amp, pos.y);
    for (const m of P.mats) m.opacity = p.online ? 1 : 0.3;
    const dark = !st.light && roomOf(pos.x, pos.y) === 'basement';
    P.g.visible = !dark || blind;
    P.el.textContent = p.name;
    if (blind ? Math.hypot(pos.x - my.x, pos.y - my.y) > 2 : dark || hidden(pos.x, 1.5, pos.y)) P.el.style.display = 'none';
    else place(P.el, pos.x, 1.92, pos.y);
  }
  for (const id in players) if (!seen[id]) { scene.remove(players[id].g); players[id].el.remove(); delete players[id]; }
  // 강조 표시: 바라보는 물건 우선, 없으면 가장 가까운 물건
  const hot = st.phase === 'playing' ? window.aimed() || nearest() : null;
  ring.visible = !!hot && !blind;
  hotEl.style.display = 'none';
  if (hot) {
    ring.position.set(hot.x + 0.5, 0.012, hot.y + 0.5);
    if (visible(hot)) { hotEl.textContent = (sel ? M.items[sel].icon + ' → ' : '') + hot.name + ' [E]'; place(hotEl, hot.x + 0.5, 1.85, hot.y + 0.5); }
  }
  marker.visible = path.length > 0;
  if (path.length) marker.position.set(path[path.length - 1].x, 0.012, path[path.length - 1].y);
  renderer.render(scene, camera);
};

// ───────── 입력: 드래그 = 둘러보기, 짧게 누르기 = 그곳으로 이동/물건 조사 ─────────
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pick(cx, cy) {
  const r = cv.getBoundingClientRect();
  const nx = ((cx - r.left) / r.width) * 2 - 1, ny = -((cy - r.top) / r.height) * 2 + 1;
  const o = objUnder(nx, ny);
  if (o) return clickTile(o.x, o.y);
  ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const wall = ray.intersectObject(walls)[0];
  if (ray.ray.intersectPlane(ground, v3) && !(wall && wall.distance < v3.distanceTo(camera.position))) clickTile(Math.floor(v3.x), Math.floor(v3.z));
}
cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 7) return;
  drag.moved = true; drag.x = e.clientX; drag.y = e.clientY;
  yaw += dx * 0.005;
  pitch = Math.max(-1.2, Math.min(1.2, pitch + dy * 0.004));
});
cv.addEventListener('pointerup', (e) => { if (drag && !drag.moved) pick(e.clientX, e.clientY); drag = null; });
cv.addEventListener('pointercancel', () => { drag = null; });
cv.addEventListener('contextmenu', (e) => e.preventDefault());

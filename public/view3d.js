// 3D 화면(1인칭): three.js로 저택·가구·캐릭터를 그리고, 시점 조작과 클릭 판정을 맡는다.
// 게임 상태(M, st, my, others, path, sel …)는 client.js의 전역 변수를 그대로 읽는다.
import * as THREE from './vendor/three.module.min.js';

const cv = document.querySelector('#cv'), labels = document.querySelector('#labels');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a1020');
scene.fog = new THREE.Fog(0x000000, 0.5, 90);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 200);
const ambient = new THREE.AmbientLight(0xfff1dd, 1.4);
const sun = new THREE.DirectionalLight(0xffffff, 1.3);
sun.position.set(8, 20, 12);
scene.add(ambient, sun);

const WALL_H = 2.6, EYE = 1.45;
let yaw = 0, pitch = -0.12; // yaw 0 = 북쪽을 봄, 양수 = 왼쪽으로 돎
camera.rotation.order = 'YXZ';
window.camYaw = 0;

// ───────── 모델 조립 도구 ─────────
const mats = {};
const mat = (c, o) => o ? new THREE.MeshLambertMaterial({ color: c, ...o }) : (mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: c })));
function add(g, geo, c, x, y, z, o) {
  const m = new THREE.Mesh(geo, typeof c === 'object' ? c : mat(c, o));
  m.position.set(x, y, z);
  g.add(m);
  return m;
}
// 상자: (x, z)는 타일 중심 기준, y는 바닥면 높이
const box = (g, w, h, d, c, x = 0, y = 0, z = 0, o) => add(g, new THREE.BoxGeometry(w, h, d), c, x, y + h / 2, z, o);
const cyl = (g, rt, rb, h, c, x = 0, y = 0, z = 0, o) => add(g, new THREE.CylinderGeometry(rt, rb, h, 18), c, x, y + h / 2, z, o);
const ball = (g, r, c, x = 0, y = 0, z = 0, o) => add(g, new THREE.SphereGeometry(r, 16, 12), c, x, y, z, o);
function flame(g, x, y, z, s = 1) {
  const f = new THREE.Group();
  add(f, new THREE.ConeGeometry(0.16 * s, 0.45 * s, 10), 0xff7a1a, 0, 0.22 * s, 0, { emissive: 0xff5500 });
  add(f, new THREE.ConeGeometry(0.08 * s, 0.28 * s, 10), 0xffe066, 0, 0.16 * s, 0, { emissive: 0xffcc00 });
  const l = new THREE.PointLight(0xff8833, 6, 7);
  l.position.y = 0.5;
  f.add(l);
  f.position.set(x, y, z);
  g.add(f);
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

// ───────── 월드 만들기 ─────────
let built = false, objG = {}, walls, curtain, players = {}, marker, ring;
function build() {
  built = true;
  const cc = document.createElement('canvas'); cc.width = cc.height = 2;
  const x2 = cc.getContext('2d'); x2.fillStyle = '#fff'; x2.fillRect(0, 0, 2, 2); x2.fillStyle = '#dcdcdc'; x2.fillRect(0, 0, 1, 1); x2.fillRect(1, 1, 1, 1);
  const tex = (w, h) => { const t = new THREE.CanvasTexture(cc); t.magFilter = THREE.NearestFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 2, h / 2); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const slab = (x, y, w, h, m, top) => { const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, h), m); p.position.set(x + w / 2, top - 0.1, y + h / 2); scene.add(p); return p; };
  const PASS = mat(0x4a3a2c), CEIL = mat(0x3a322b);
  for (const [id, r] of Object.entries(M.rooms)) {
    slab(r.x, r.y, r.w, r.h, new THREE.MeshLambertMaterial({ color: r.floor, map: tex(r.w, r.h) }), 0);
    // 온실은 유리 지붕
    slab(r.x, r.y, r.w, r.h, id === 'greenhouse' ? mat(0x9fd8e8, { transparent: true, opacity: 0.25 }) : CEIL, WALL_H + 0.2);
  }
  for (const [x, y] of M.gaps) { slab(x, y, 1, 1, PASS, 0); slab(x, y, 1, 1, CEIL, WALL_H + 0.2); }
  const WALL = mat(0xa89a86);
  for (const o of M.objs) if (o.door || o.exit) {
    slab(o.x, o.y, 1, 1, PASS, 0);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1, WALL_H - 1.6, 1), WALL); // 문 위쪽 벽
    lintel.position.set(o.x + 0.5, (WALL_H + 1.6) / 2, o.y + 0.5);
    scene.add(lintel);
  }
  // 벽
  const cells = [];
  for (let y = 0; y < M.H; y++) for (let x = 0; x < M.W; x++) if (!floor.has(x + ',' + y) && !objAt[x + ',' + y]) cells.push([x, y]);
  walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, WALL_H, 1), WALL, cells.length);
  const m4 = new THREE.Matrix4();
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
  }
  marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 }));
  marker.rotation.x = -Math.PI / 2;
  ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 32), new THREE.MeshBasicMaterial({ color: 0xf0b651 }));
  ring.rotation.x = -Math.PI / 2;
  scene.add(marker, ring);
}
function playerMesh(p) {
  const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color: p.color, transparent: true });
  cyl(g, 0.16, 0.24, 0.55, m);
  ball(g, 0.2, m, 0, 0.78, 0);
  ball(g, 0.035, 0x1b1408, -0.08, 0.82, 0.17); ball(g, 0.035, 0x1b1408, 0.08, 0.82, 0.17);
  g.scale.setScalar(1.6); // 사람 키에 맞춘다
  const el = document.createElement('div');
  el.className = 'plabel'; el.style.color = p.color;
  labels.appendChild(el);
  scene.add(g);
  return { g, m, el, lx: 0, lz: 0 };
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

const turnTo = (target, k) => { let d = target - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * k; };
let lastT = 0, prevX = 0, prevY = 0, face = null, drag = null;
window.render3d = () => {
  if (!built) { build(); window.resize3d(); prevX = my.x; prevY = my.y; }
  const t = performance.now() / 1000, dt = Math.min(0.1, t - lastT);
  lastT = t;
  const here = roomOf(my.x, my.y), blind = here === 'basement' && !st.light;
  ambient.intensity = st.power ? 2.1 : 1.4;
  sun.intensity = st.power ? 1.6 : 1.0;
  scene.fog.far = blind ? 2.2 : 90;
  curtain.visible = !st.light;
  for (const o of M.objs) {
    const g = objG[o.id];
    g.visible = o.room !== 'basement' || st.light || o.exit;
    if (g.userData.update) g.userData.update(st.objs[o.id] || {}, t, st);
  }
  // 시점: 방향키로 돌기, 길 따라 걸을 때는 가는 방향을 자동으로 바라본다
  if (!/INPUT|TEXTAREA/.test(document.activeElement.tagName)) yaw += ((keys.arrowleft ? 1 : 0) - (keys.arrowright ? 1 : 0)) * 2.4 * dt;
  const mx = my.x - prevX, my_ = my.y - prevY;
  prevX = my.x; prevY = my.y;
  if (pending) face = pending;
  if (!drag) {
    if (path.length > 0 && Math.hypot(mx, my_) > 0.002) turnTo(Math.atan2(-mx, -my_), Math.min(1, dt * 7));
    else if (face && !path.length) {
      const want = Math.atan2(-(face.x + 0.5 - my.x), -(face.y + 0.5 - my.y));
      turnTo(want, Math.min(1, dt * 9));
      if (Math.abs(Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw))) < 0.03) face = null;
    }
  } else face = null;
  if (!path.length && !pending && face && Math.hypot(face.x + 0.5 - my.x, face.y + 0.5 - my.y) > 2.5) face = null;
  window.camYaw = yaw;
  camera.position.set(my.x, EYE, my.y);
  camera.rotation.set(pitch, yaw, 0);
  camera.updateMatrixWorld();
  // 다른 플레이어 (내 모습은 그리지 않는다)
  const seen = {};
  for (const p of st.players) {
    const pos = others[p.id];
    if (p.id === pid || !pos) continue;
    seen[p.id] = 1;
    const P = players[p.id] || (players[p.id] = playerMesh(p));
    const dx = pos.x - P.lx, dz = pos.y - P.lz;
    if (Math.hypot(dx, dz) > 0.004) P.g.rotation.y = Math.atan2(dx, dz);
    P.lx = pos.x; P.lz = pos.y;
    P.g.position.set(pos.x, 0, pos.y);
    P.m.opacity = p.online ? 1 : 0.35;
    const dark = !st.light && roomOf(pos.x, pos.y) === 'basement';
    P.g.visible = !dark || blind;
    P.el.textContent = p.name;
    if (blind ? Math.hypot(pos.x - my.x, pos.y - my.y) > 2 : dark || hidden(pos.x, 1.2, pos.y)) P.el.style.display = 'none';
    else place(P.el, pos.x, 1.75, pos.y);
  }
  for (const id in players) if (!seen[id]) { scene.remove(players[id].g); players[id].el.remove(); delete players[id]; }
  // 강조 표시: 바라보는 물건 우선, 없으면 가장 가까운 물건
  const hot = st.phase === 'playing' ? window.aimed() || nearest() : null;
  ring.visible = !!hot && !blind;
  hotEl.style.display = 'none';
  if (hot) {
    ring.position.set(hot.x + 0.5, 0.03, hot.y + 0.5);
    if (visible(hot)) { hotEl.textContent = (sel ? M.items[sel].icon + ' → ' : '') + hot.name + ' [E]'; place(hotEl, hot.x + 0.5, 1.75, hot.y + 0.5); }
  }
  marker.visible = path.length > 0;
  if (path.length) marker.position.set(path[path.length - 1].x, 0.03, path[path.length - 1].y);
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

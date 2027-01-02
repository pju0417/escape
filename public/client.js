'use strict';
const $ = (s) => document.querySelector(s);
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const pid = sessionStorage.pid || (sessionStorage.pid = Math.random().toString(36).slice(2, 12));
let sess = JSON.parse(sessionStorage.sess || 'null'); // {room, name}
let ws = null, wantJoin = null;
let M = null, st = null;           // 정적 맵, 최신 서버 상태
let floor = new Set(), objAt = {}; // 타일 조회용
let others = {};                   // id -> {x,y,tx,ty}
const my = { x: 18.5, y: 16.5 };
let path = [], pending = null, sel = null, lastEpoch = null, clockOff = 0, askObj = null;
const keys = {};
const SPEED = 4.2, RANGE = 1.6;

// ───────── 네트워크 ─────────
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => {
    const j = wantJoin || sess;
    if (j) send({ t: 'join', room: j.room, name: j.name, pid });
  };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (on[m.t]) on[m.t](m); };
  ws.onclose = () => setTimeout(connect, 1500);
}
function join(room) {
  const name = $('#name').value.trim();
  if (!name) { $('#homeErr').textContent = '닉네임을 입력해 주세요.'; return; }
  localStorage.name = name;
  wantJoin = { room, name };
  $('#homeErr').textContent = '';
  send({ t: 'join', room, name, pid });
}

const on = {
  err(m) {
    wantJoin = null; sess = null; delete sessionStorage.sess;
    show('home');
    $('#homeErr').textContent = m.text;
  },
  joined(m) {
    M = m.map;
    sess = { room: m.room, name: (wantJoin || sess).name };
    sessionStorage.sess = JSON.stringify(sess);
    wantJoin = null; lastEpoch = null;
    history.replaceState(null, '', '?room=' + m.room);
    floor = new Set(); objAt = {};
    for (const r of Object.values(M.rooms)) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) floor.add(x + ',' + y);
    for (const [x, y] of M.gaps) floor.add(x + ',' + y);
    for (const o of M.objs) objAt[o.x + ',' + o.y] = o;
    $('#feed').innerHTML = '';
    m.feed.forEach(addFeed);
  },
  state(m) {
    if (st && st.phase === 'playing' && m.phase === 'ended') (m.ending.id === 'timeout' ? Snd.lose : Snd.win)();
    st = m;
    clockOff = m.now - Date.now();
    const meP = m.players.find((p) => p.id === pid);
    if (meP && m.epoch !== lastEpoch) { lastEpoch = m.epoch; my.x = meP.x; my.y = meP.y; path = []; pending = null; sel = null; }
    const seen = {};
    for (const p of m.players) {
      if (p.id === pid) continue;
      seen[p.id] = 1;
      if (!others[p.id]) others[p.id] = { x: p.x, y: p.y };
      others[p.id].tx = p.x; others[p.id].ty = p.y;
    }
    for (const id in others) if (!seen[id]) delete others[id];
    if (sel && !m.inv.includes(sel)) sel = null;
    renderUI();
  },
  pos(m) { const o = others[m.id]; if (o) { o.tx = m.x; o.ty = m.y; } },
  msg(m) { narrate(m.title, m.text); if (/틀렸다|열리지 않는다|잠겨 있다|꿈쩍도|너무 어두워서|너무 멀다/.test(m.text)) Snd.deny(); },
  ask(m) {
    askObj = m.obj;
    $('#modalTitle').textContent = m.title;
    $('#modalPrompt').textContent = m.prompt;
    const inp = $('#codeInput');
    inp.value = ''; inp.maxLength = m.digits; inp.placeholder = '•'.repeat(m.digits);
    $('#modal').classList.remove('hidden');
    inp.focus();
  },
  feed(m) {
    addFeed(m.entry);
    const x = m.entry.text;
    if (m.entry.kind === 'chat') Snd.click();
    else if (x.startsWith('🎒')) Snd.pickup();
    else if (x.startsWith('📓')) Snd.clue();
    else if (x.startsWith('💡 저택')) Snd.power();
    else if (/^(💥|🚨)/.test(x)) Snd.smash();
    else if (/^(🔓|🗄️)/.test(x)) Snd.unlock();
  },
};

// ───────── 화면 / UI ─────────
function show(id) {
  for (const k of ['home', 'wait', 'game']) $('#' + k).classList.toggle('hidden', k !== id);
  if (id === 'game') resize();
}
function renderUI() {
  show(st.phase === 'lobby' ? 'wait' : 'game');
  $('#end').classList.toggle('hidden', st.phase !== 'ended');
  if (st.phase === 'lobby') {
    $('#waitCode').textContent = st.code;
    $('#waitPlayers').innerHTML = st.players.map((p) => `<li><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.id === pid ? ' (나)' : ''}</li>`).join('');
    return;
  }
  $('#roomTag').textContent = st.code;
  // 가방
  $('#inv').innerHTML = st.inv.length
    ? st.inv.map((i) => `<button class="item${i === sel ? ' sel' : ''}" data-item="${i}" title="${esc(M.items[i].name)}">${M.items[i].icon}</button>`).join('')
    : '<span class="empty">아직 아무것도 없습니다. 저택을 뒤져 보세요.</span>';
  $('#itemDesc').innerHTML = sel
    ? `<b>${M.items[sel].icon} ${esc(M.items[sel].name)}</b> — ${esc(M.items[sel].desc)}<br>→ 물건을 눌러 사용하거나, 다른 아이템을 눌러 조합합니다.`
    : '';
  // 단서
  $('#clueCount').textContent = st.clues.length ? `(${st.clues.length})` : '';
  $('#clues').innerHTML = st.clues.length
    ? st.clues.map((q) => `<div class="clue"><b>${esc(q.title)}</b>${esc(q.text)}</div>`).join('')
    : '<span class="empty">발견한 단서가 여기에 자동으로 기록됩니다.</span>';
  // 엔딩
  if (st.phase === 'ended') {
    const r = st.result, mm = Math.floor(r.sec / 60), ss = String(r.sec % 60).padStart(2, '0');
    $('#endStars').textContent = r.stars ? '⭐'.repeat(r.stars) : '💨';
    $('#endTitle').textContent = st.ending.title;
    $('#endText').textContent = st.ending.text;
    $('#endStats').textContent = `걸린 시간 ${mm}:${ss} · 힌트 ${r.hints}회 · 찾은 단서 ${r.clues}개`;
  }
}
function addFeed(e) {
  const f = $('#feed'), d = document.createElement('div');
  d.className = e.kind;
  d.innerHTML = e.kind === 'chat' ? `<b style="color:${e.color}">${esc(e.from)}</b>${esc(e.text)}` : esc(e.text);
  f.appendChild(d);
  f.scrollTop = f.scrollHeight;
}
let narrTimer = 0;
function narrate(title, text) {
  $('#narrTitle').textContent = title;
  $('#narrText').textContent = text;
  $('#narr').classList.remove('hidden');
  clearTimeout(narrTimer);
  narrTimer = setTimeout(() => $('#narr').classList.add('hidden'), 4000 + text.length * 70);
}

$('#name').value = localStorage.name || '';
$('#code').value = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
$('#createBtn').onclick = () => join('');
$('#joinBtn').onclick = () => {
  const c = $('#code').value.trim().toUpperCase();
  if (c.length !== 4) { $('#homeErr').textContent = '방 코드 4글자를 입력해 주세요.'; return; }
  join(c);
};
$('#startBtn').onclick = () => send({ t: 'start' });
$('#againBtn').onclick = () => send({ t: 'restart' });
$('#copyBtn').onclick = async () => {
  const url = location.origin + location.pathname + '?room=' + st.code;
  try { await navigator.clipboard.writeText(url); $('#copyBtn').textContent = '복사했습니다!'; } catch { prompt('초대 링크', url); }
  setTimeout(() => ($('#copyBtn').textContent = '초대 링크 복사'), 1500);
};
$('#hintBtn').onclick = () => { if (confirm('힌트를 쓰면 팀 전체에 공개되고 최종 평가에 반영됩니다. 볼까요?')) send({ t: 'hint' }); };
$('#muteBtn').textContent = Snd.muted ? '🔇' : '🔊';
$('#muteBtn').onclick = () => { $('#muteBtn').textContent = Snd.toggle() ? '🔇' : '🔊'; };
$('#narr').onclick = () => $('#narr').classList.add('hidden');
$('#chatForm').onsubmit = (e) => {
  e.preventDefault();
  const v = $('#chatInput').value.trim();
  if (v) send({ t: 'chat', text: v });
  $('#chatInput').value = '';
  $('#chatInput').blur();
};
$('#codeForm').onsubmit = (e) => {
  e.preventDefault();
  send({ t: 'act', obj: askObj, code: $('#codeInput').value });
  $('#modal').classList.add('hidden');
};
$('#codeCancel').onclick = () => $('#modal').classList.add('hidden');
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== b.dataset.tab));
}));
$('#inv').onclick = (e) => {
  const b = e.target.closest('[data-item]');
  if (!b) return;
  const i = b.dataset.item;
  if (sel && sel !== i) { send({ t: 'combine', a: sel, b: i }); sel = null; }
  else sel = sel === i ? null : i;
  renderUI();
};

// ───────── 이동 / 상호작용 ─────────
const typing = () => /INPUT|TEXTAREA/.test(document.activeElement.tagName);
addEventListener('keydown', (e) => {
  if (typing() || !st || st.phase !== 'playing') return;
  const k = e.key.toLowerCase();
  if (k === 'enter') { $('#chatInput').focus(); e.preventDefault(); return; }
  if (k === 'e' || k === ' ') { e.preventDefault(); const o = (window.aimed && window.aimed()) || nearest(); if (o) act(o); return; }
  if (k === 'escape') { sel = null; renderUI(); return; }
  keys[k] = true;
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function solid(tx, ty) {
  const o = objAt[tx + ',' + ty];
  if (o) return !(o.door && st.objs[o.id] && st.objs[o.id].open);
  return !floor.has(tx + ',' + ty);
}
function free(x, y) {
  const r = 0.3;
  return !solid(Math.floor(x - r), Math.floor(y - r)) && !solid(Math.floor(x + r), Math.floor(y - r)) &&
         !solid(Math.floor(x - r), Math.floor(y + r)) && !solid(Math.floor(x + r), Math.floor(y + r));
}
function near(o) { return Math.max(Math.abs(my.x - (o.x + 0.5)), Math.abs(my.y - (o.y + 0.5))) <= RANGE; }
function visible(o) { return !(o.room === 'basement' && !st.light && !o.exit); }
function nearest() {
  let best = null, bd = 9;
  for (const o of M.objs) {
    if (!near(o) || (o.door && st.objs[o.id].open)) continue;
    const d = Math.hypot(my.x - o.x - 0.5, my.y - o.y - 0.5);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
function act(o) {
  send({ t: 'move', x: my.x, y: my.y });
  send({ t: 'act', obj: o.id, item: sel });
  if (sel) { sel = null; renderUI(); }
}
// 너비 우선 탐색: goals 중 가장 가까운 타일까지의 경로
function findPath(goals) {
  const sx = Math.floor(my.x), sy = Math.floor(my.y), start = sx + ',' + sy;
  const goal = new Set(goals.map((g) => g[0] + ',' + g[1]));
  const prev = { [start]: null }, q = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.shift(), k = x + ',' + y;
    if (goal.has(k)) {
      const out = [];
      for (let c = k; c !== start; c = prev[c]) { const [a, b] = c.split(',').map(Number); out.unshift({ x: a + 0.5, y: b + 0.5 }); }
      return out;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, nk = nx + ',' + ny;
      if (nk in prev || solid(nx, ny)) continue;
      prev[nk] = k; q.push([nx, ny]);
    }
  }
  return null;
}
function clickTile(tx, ty) {
  if (!st || st.phase !== 'playing') return;
  const o = objAt[tx + ',' + ty];
  if (o && !(o.door && st.objs[o.id].open)) {
    if (near(o)) { path = []; pending = null; return act(o); }
    const p = findPath([[o.x + 1, o.y], [o.x - 1, o.y], [o.x, o.y + 1], [o.x, o.y - 1]].filter(([x, y]) => !solid(x, y)));
    if (p) { path = p; pending = o; }
    return;
  }
  if (solid(tx, ty)) return;
  const p = findPath([[tx, ty]]);
  if (p) { path = p; pending = null; }
}

let lastSent = 0, sentX = 0, sentY = 0, stride = 0;
function update(dt) {
  const ox = my.x, oy = my.y;
  let dx = (keys.d ? 1 : 0) - (keys.a ? 1 : 0); // ←/→ 는 시점 회전 (view3d.js)
  let dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (typing()) dx = dy = 0;
  if (dx || dy) {
    path = []; pending = null;
    // 카메라가 보는 방향 기준으로 움직인다
    const yaw = window.camYaw || 0, cs = Math.cos(yaw), sn = Math.sin(yaw);
    const wx = dx * cs + dy * sn, wy = dy * cs - dx * sn;
    const n = Math.hypot(wx, wy), step = SPEED * dt;
    const nx = my.x + (wx / n) * step, ny = my.y + (wy / n) * step;
    if (free(nx, my.y)) my.x = nx;
    if (free(my.x, ny)) my.y = ny;
  } else if (path.length) {
    let step = SPEED * dt;
    while (path.length && step > 0) {
      const t = path[0], d = Math.hypot(t.x - my.x, t.y - my.y);
      if (d <= step) { my.x = t.x; my.y = t.y; step -= d; path.shift(); }
      else { my.x += ((t.x - my.x) / d) * step; my.y += ((t.y - my.y) / d) * step; step = 0; }
    }
    if (!path.length && pending) { const o = pending; pending = null; if (near(o)) act(o); }
  }
  stride += Math.hypot(my.x - ox, my.y - oy);
  if (stride > 0.85) { stride = 0; Snd.step(roomOf(my.x, my.y)); }
  for (const o of Object.values(others)) {
    if (o.tx == null) continue;
    const k = Math.min(1, dt * 14);
    o.x += (o.tx - o.x) * k; o.y += (o.ty - o.y) * k;
  }
  const now = performance.now();
  if (now - lastSent > 80 && (my.x !== sentX || my.y !== sentY)) {
    lastSent = now; sentX = my.x; sentY = my.y;
    send({ t: 'move', x: my.x, y: my.y });
  }
}

// ───────── 화면 (3D 렌더링은 view3d.js) ─────────
function resize() { if (window.resize3d) window.resize3d(); }
function roomOf(x, y) {
  for (const [id, r] of Object.entries(M.rooms)) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return id;
  return null;
}

let lastT = performance.now(), lastSec = -1;
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (M && st && st.phase !== 'lobby') {
    if (st.phase === 'playing') update(dt);
    if (window.render3d) window.render3d();
    const left = st.phase === 'playing' ? Math.max(0, Math.ceil((st.endsAt - (Date.now() + clockOff)) / 1000)) : 0;
    if (left !== lastSec) {
      lastSec = left;
      $('#timer').textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
      $('#timer').classList.toggle('low', left < 300);
    }
    const r = roomOf(my.x, my.y);
    if (r) $('#where').textContent = '📍 ' + M.rooms[r].name;
  }
  requestAnimationFrame(frame);
}
connect();
requestAnimationFrame(frame);

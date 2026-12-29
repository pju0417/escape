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
const SPEED = 5.5, RANGE = 1.6;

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
  msg(m) { narrate(m.title, m.text); },
  ask(m) {
    askObj = m.obj;
    $('#modalTitle').textContent = m.title;
    $('#modalPrompt').textContent = m.prompt;
    const inp = $('#codeInput');
    inp.value = ''; inp.maxLength = m.digits; inp.placeholder = '•'.repeat(m.digits);
    $('#modal').classList.remove('hidden');
    inp.focus();
  },
  feed(m) { addFeed(m.entry); },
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
  if (k === 'e' || k === ' ') { e.preventDefault(); const o = nearest(); if (o) act(o); return; }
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
function visible(o) { return st.visited.includes(o.room) && !(o.room === 'basement' && !st.light); }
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
  if (o && !(o.door && st.objs[o.id].open) && st.visited.includes(o.room)) {
    if (near(o)) { path = []; pending = null; return act(o); }
    const p = findPath([[o.x + 1, o.y], [o.x - 1, o.y], [o.x, o.y + 1], [o.x, o.y - 1]].filter(([x, y]) => !solid(x, y)));
    if (p) { path = p; pending = o; }
    return;
  }
  if (solid(tx, ty)) return;
  const p = findPath([[tx, ty]]);
  if (p) { path = p; pending = null; }
}

let lastSent = 0, sentX = 0, sentY = 0;
function update(dt) {
  let dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  let dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (typing()) dx = dy = 0;
  if (dx || dy) {
    path = []; pending = null;
    const n = Math.hypot(dx, dy), step = SPEED * dt;
    const nx = my.x + (dx / n) * step, ny = my.y + (dy / n) * step;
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

// ───────── 그리기 ─────────
const cv = $('#cv'), g = cv.getContext('2d');
let T = 40, camX = 0, camY = 0, vw = 0, vh = 0;
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
function resize() {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  vw = r.width; vh = r.height;
  cv.width = Math.round(vw * d); cv.height = Math.round(vh * d);
}
addEventListener('resize', resize);
cv.addEventListener('pointerdown', (e) => {
  const r = cv.getBoundingClientRect();
  clickTile(Math.floor((e.clientX - r.left + camX) / T), Math.floor((e.clientY - r.top + camY) / T));
});
function roomOf(x, y) {
  for (const [id, r] of Object.entries(M.rooms)) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return id;
  return null;
}
function label(text, x, y, color) {
  g.font = `600 ${Math.max(11, T * 0.3)}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = g.measureText(text).width + 10, h = Math.max(16, T * 0.42);
  g.fillStyle = 'rgba(12,9,7,.82)';
  g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 5); g.fill();
  g.fillStyle = color || '#fff';
  g.fillText(text, x, y + 1);
}
function drawPlayer(x, y, color, name, online) {
  const px = x * T, py = y * T;
  g.globalAlpha = online ? 1 : 0.35;
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath(); g.ellipse(px, py + T * 0.3, T * 0.28, T * 0.1, 0, 0, 7); g.fill();
  g.fillStyle = color; g.strokeStyle = '#1b1408'; g.lineWidth = 2;
  g.beginPath(); g.arc(px, py, T * 0.3, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#1b1408';
  g.beginPath(); g.arc(px - T * 0.1, py - T * 0.04, T * 0.045, 0, 7); g.arc(px + T * 0.1, py - T * 0.04, T * 0.045, 0, 7); g.fill();
  label(name, px, py - T * 0.62, color);
  g.globalAlpha = 1;
}
function draw() {
  const d = devicePixelRatio || 1;
  g.setTransform(d, 0, 0, d, 0, 0);
  g.fillStyle = '#0b0908'; g.fillRect(0, 0, vw, vh);
  T = Math.max(Math.min(vw / M.W, vh / M.H), 36);
  const mw = M.W * T, mh = M.H * T;
  camX = mw <= vw ? (mw - vw) / 2 : Math.max(0, Math.min(mw - vw, my.x * T - vw / 2));
  camY = mh <= vh ? (mh - vh) / 2 : Math.max(0, Math.min(mh - vh, my.y * T - vh / 2));
  g.translate(-camX, -camY);

  // 벽
  g.fillStyle = '#231c17'; g.fillRect(0, 0, mw, mh);
  // 방 바닥
  for (const [id, r] of Object.entries(M.rooms)) {
    const seen = st.visited.includes(id);
    g.fillStyle = seen ? r.floor : '#100d0b';
    g.fillRect(r.x * T, r.y * T, r.w * T, r.h * T);
    if (seen) {
      g.fillStyle = 'rgba(0,0,0,.09)';
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if ((x + y) % 2) g.fillRect(x * T, y * T, T, T);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(r.x * T, r.y * T, r.w * T, T * 0.14);
    }
    g.font = `700 ${T * 0.42}px system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillStyle = seen ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.12)';
    g.fillText(seen ? r.name : '?', (r.x + 0.25) * T, (r.y + r.h - 0.75) * T);
  }
  g.fillStyle = '#4a3a2c';
  for (const [x, y] of M.gaps) g.fillRect(x * T, y * T, T, T);

  // 물건
  const hot = nearest();
  for (const o of M.objs) {
    if (!st.visited.includes(o.room)) continue;
    const v = st.objs[o.id] || {}, x = o.x * T, y = o.y * T;
    if (o.door && v.open) { g.fillStyle = '#4a3a2c'; g.fillRect(x, y, T, T); continue; }
    g.fillStyle = o.exit ? '#5b4426' : o.door ? '#4b3524' : 'rgba(0,0,0,.28)';
    g.beginPath(); g.roundRect(x + 2, y + 2, T - 4, T - 4, T * 0.18); g.fill();
    if (o === hot) { g.strokeStyle = '#f0b651'; g.lineWidth = 2.5; g.stroke(); }
    else if (o.exit) { g.strokeStyle = 'rgba(240,182,81,.45)'; g.lineWidth = 1.5; g.stroke(); }
    g.font = `${T * 0.62}px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.fillText(v.icon || o.icon, x + T / 2, y + T / 2 + T * 0.04);
  }
  // 지하실의 어둠
  if (!st.light && st.visited.includes('basement')) {
    const r = M.rooms.basement;
    g.fillStyle = 'rgba(4,4,8,.93)'; g.fillRect(r.x * T, r.y * T, r.w * T, r.h * T);
    g.font = `700 ${T * 0.42}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,.25)';
    g.fillText('캄캄하다…', (r.x + r.w / 2) * T, (r.y + r.h / 2) * T);
  }
  // 이동 목표
  if (path.length) {
    const t = path[path.length - 1];
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2;
    g.beginPath(); g.arc(t.x * T, t.y * T, T * 0.18, 0, 7); g.stroke();
  }
  // 플레이어
  for (const p of st.players) {
    if (p.id === pid) continue;
    const o = others[p.id];
    if (o) drawPlayer(o.x, o.y, p.color, p.name, p.online);
  }
  const meP = st.players.find((p) => p.id === pid);
  if (meP) drawPlayer(my.x, my.y, meP.color, meP.name, true);
  if (hot && visible(hot)) label((sel ? M.items[sel].icon + ' → ' : '') + hot.name, (hot.x + 0.5) * T, (hot.y - 0.28) * T, '#f0b651');
}

let lastT = performance.now(), lastSec = -1;
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (M && st && st.phase !== 'lobby') {
    if (st.phase === 'playing') update(dt);
    draw();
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

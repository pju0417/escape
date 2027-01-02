// 방탈출 서버: 정적 파일 제공 + WebSocket 실시간 동기화
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const S = require('./game/scenario');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 6;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg' };
const COLORS = ['#ff6b6b', '#4dabf7', '#ffd43b', '#69db7c', '#da77f2', '#ffa94d'];

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const rooms = new Map(); // code -> room

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
function spawnPos(i) {
  return { x: S.spawn.x + ((i % 3) - 1) * 1.2, y: S.spawn.y + Math.floor(i / 3) * 1.2 };
}
function createRoom() {
  const room = { code: newCode(), players: new Map(), phase: 'lobby', state: S.newState(), visited: ['lobby'], feed: [], epoch: 0, startAt: 0, endsAt: 0, ending: null, result: null, emptySince: 0 };
  rooms.set(room.code, room);
  return room;
}
function send(ws, m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function broadcast(room, m, except) {
  const raw = JSON.stringify(m);
  for (const p of room.players.values()) if (p.ws && p.ws.readyState === 1 && p !== except) p.ws.send(raw);
}
function feed(room, entry) {
  room.feed.push(entry);
  if (room.feed.length > 80) room.feed.shift();
  broadcast(room, { t: 'feed', entry });
}
function stateMsg(room) {
  const s = room.state;
  return {
    t: 'state', code: room.code, phase: room.phase, epoch: room.epoch,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, x: p.x, y: p.y, online: !!p.ws })),
    inv: s.inv, clues: s.clues, hints: s.hints, objs: S.view(s), visited: room.visited,
    light: S.hasLight(s), power: !!s.flags.power,
    endsAt: room.endsAt, now: Date.now(), ending: room.ending, result: room.result,
  };
}
function sync(room) { broadcast(room, stateMsg(room)); }

function startGame(room) {
  room.phase = 'playing';
  room.state = S.newState();
  room.visited = ['lobby'];
  room.ending = null; room.result = null;
  room.epoch++;
  room.startAt = Date.now();
  room.endsAt = room.startAt + S.TIME_LIMIT_MIN * 60000;
  let i = 0;
  for (const p of room.players.values()) { Object.assign(p, spawnPos(i++)); p.room = 'lobby'; }
  feed(room, { kind: 'log', text: '🏚️ 저택의 문이 잠겼다. 제한 시간은 60분!' });
  sync(room);
}
function endGame(room, ending) {
  if (room.phase !== 'playing') return;
  const sec = Math.round((Date.now() - room.startAt) / 1000);
  room.phase = 'ended';
  room.ending = { id: ending, ...S.endings[ending] };
  room.result = { sec, hints: room.state.hints, clues: room.state.clues.length, stars: S.stars(ending, sec, room.state.hints) };
  feed(room, { kind: 'log', text: ending === 'timeout' ? '⏰ 시간이 다 됐다…' : `🎉 탈출 성공! — ${room.ending.title}` });
  sync(room);
}

const handlers = {
  move(room, p, m) {
    const x = Number(m.x), y = Number(m.y);
    if (!(x >= 0 && x < S.W && y >= 0 && y < S.H)) return;
    p.x = x; p.y = y;
    const r = S.roomAt(x, y);
    if (r) p.room = r;
    broadcast(room, { t: 'pos', id: p.id, x, y }, p);
    if (r && room.phase === 'playing' && !room.visited.includes(r)) {
      room.visited.push(r);
      feed(room, { kind: 'log', text: `🚪 ${p.name}: ${S.rooms[r].name}에 처음 들어섰다.` });
      sync(room);
    }
  },
  start(room) { if (room.phase === 'lobby') startGame(room); },
  restart(room) { if (room.phase === 'ended') { room.phase = 'lobby'; room.epoch++; sync(room); } },
  chat(room, p, m) {
    const text = String(m.text || '').trim().slice(0, 300);
    if (text) feed(room, { kind: 'chat', from: p.name, color: p.color, text });
  },
  hint(room, p) {
    if (room.phase !== 'playing') return;
    const text = S.hint(room.state);
    room.state.hints++;
    feed(room, { kind: 'log', text: `💡 힌트(${room.state.hints}번째, ${p.name} 요청): ${text}` });
    sync(room);
  },
  act(room, p, m) {
    if (room.phase !== 'playing') return;
    const o = S.objs[m.obj];
    if (!o) return;
    if (Math.max(Math.abs(p.x - (o.x + 0.5)), Math.abs(p.y - (o.y + 0.5))) > 1.8) return send(p.ws, { t: 'msg', title: o.name, text: '너무 멀다. 가까이 가야 한다.' });
    const s = room.state;
    const item = s.inv.includes(m.item) ? m.item : null;
    const together = [...room.players.values()].every((q) => !q.ws || q.room === o.room);
    const c = S.makeCtx(s, p.name, together);
    const r = S.interact(s, o.id, item, m.code == null ? null : m.code, c);
    finish(room, p, c, r, o);
  },
  combine(room, p, m) {
    if (room.phase !== 'playing') return;
    const s = room.state;
    if (m.a === m.b || !s.inv.includes(m.a) || !s.inv.includes(m.b)) return;
    const c = S.makeCtx(s, p.name, false);
    finish(room, p, c, S.combine(s, m.a, m.b, c), null);
  },
};
function finish(room, p, c, r, o) {
  if (r && r.ask) send(p.ws, { t: 'ask', obj: o.id, title: o.name, ...r.ask });
  else send(p.ws, { t: 'msg', title: o ? o.name : '조합', text: r });
  for (const text of c.logs) feed(room, { kind: 'log', text });
  if (c.ending) endGame(room, c.ending);
  else sync(room);
}

const wss = new WebSocketServer({ server, maxPayload: 4096 });
wss.on('connection', (ws) => {
  let room = null, player = null;
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join') {
      if (player) return;
      const name = String(m.name || '').trim().slice(0, 12) || '이름없음';
      const pid = String(m.pid || '').slice(0, 24);
      const code = String(m.room || '').trim().toUpperCase();
      if (!pid) return;
      const r = code ? rooms.get(code) : createRoom();
      if (!r) return send(ws, { t: 'err', text: `방 코드 ${code}를 찾을 수 없습니다.` });
      let p = r.players.get(pid);
      if (!p) {
        // 대기 중에 나간 사람 자리는 비워 준다
        if (r.phase === 'lobby') for (const q of [...r.players.values()]) if (!q.ws) r.players.delete(q.id);
        if (r.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', text: `방이 가득 찼습니다. (최대 ${MAX_PLAYERS}명)` });
        const used = new Set([...r.players.values()].map((q) => q.color));
        p = { id: pid, name, color: COLORS.find((k) => !used.has(k)) || COLORS[0], room: 'lobby', ...spawnPos(r.players.size) };
        r.players.set(pid, p);
        feed(r, { kind: 'log', text: `👋 ${name} 입장` });
      } else {
        if (p.ws) p.ws.close();
        p.name = name;
      }
      p.ws = ws; room = r; player = p; r.emptySince = 0;
      send(ws, { t: 'joined', pid, room: r.code, map: S.mapData, feed: r.feed, max: MAX_PLAYERS });
      return sync(r);
    }
    if (player && handlers[m.t]) handlers[m.t](room, player, m);
  });
  ws.on('close', () => {
    if (!player || player.ws !== ws) return;
    player.ws = null;
    if (room.phase === 'lobby') room.players.delete(player.id);
    feed(room, { kind: 'log', text: `💤 ${player.name} 연결 끊김` });
    sync(room);
  });
});

// 제한 시간 확인 + 빈 방 정리
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase === 'playing' && now >= room.endsAt) endGame(room, 'timeout');
    const online = [...room.players.values()].some((p) => p.ws);
    if (online) room.emptySince = 0;
    else if (!room.emptySince) room.emptySince = now;
    else if (now - room.emptySince > 30 * 60000) rooms.delete(room.code);
  }
}, 1000);

server.listen(PORT, () => console.log(`방탈출 서버 실행 중: http://localhost:${PORT}`));

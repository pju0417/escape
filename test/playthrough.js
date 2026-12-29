// 시나리오 검증: 세 가지 엔딩이 모두 실제로 도달 가능한지, 맵 배치가 올바른지 확인한다.
const assert = require('assert');
const S = require('../game/scenario');

function game() {
  const s = S.newState();
  let ending = null;
  const run = (fn) => { const c = S.makeCtx(s, '테스터', true); const r = fn(c); if (c.ending) ending = c.ending; return r; };
  return {
    s,
    use: (obj, item, code) => {
      if (item) assert(s.inv.includes(item), `가방에 ${item} 없음 (${obj}에 사용하려 함)`);
      return run((c) => S.interact(s, obj, item, code, c));
    },
    mix: (a, b) => { assert(s.inv.includes(a) && s.inv.includes(b), `조합 재료 없음: ${a}+${b}`); return run((c) => S.combine(s, a, b, c)); },
    get ending() { return ending; },
  };
}

// 맵 배치: 물건이 겹치지 않고, 방 안의 물건은 방 안에, 문/출구는 벽에 있어야 한다
const seen = new Set();
for (const o of Object.values(S.objs)) {
  const k = o.x + ',' + o.y;
  assert(!seen.has(k), `물건 겹침: ${o.id}`);
  seen.add(k);
  assert(S.rooms[o.room], `${o.id}: 없는 방`);
  const inRoom = S.roomAt(o.x, o.y);
  if (o.door || o.exit) assert.strictEqual(inRoom, null, `${o.id}: 벽에 있어야 함`);
  else assert.strictEqual(inRoom, o.room, `${o.id}: 방 위치 불일치`);
}

// 도달 가능성: 문이 전부 열렸다고 할 때, 시작 지점에서 모든 물건 옆까지 걸어갈 수 있어야 한다
{
  const block = new Set(Object.values(S.objs).filter((o) => !o.door).map((o) => o.x + ',' + o.y));
  const walk = (x, y) => !block.has(x + ',' + y) && (S.roomAt(x, y) || S.gaps.some((g) => g[0] === x && g[1] === y) || Object.values(S.objs).some((o) => o.door && o.x === x && o.y === y));
  const reach = new Set(), q = [[Math.floor(S.spawn.x), Math.floor(S.spawn.y)]];
  reach.add(q[0].join(','));
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (x + dx) + ',' + (y + dy);
      if (!reach.has(k) && walk(x + dx, y + dy)) { reach.add(k); q.push([x + dx, y + dy]); }
    }
  }
  for (const o of Object.values(S.objs)) {
    if (o.door) assert(reach.has(o.x + ',' + (o.y - 1)) && reach.has(o.x + ',' + (o.y + 1)), `${o.id}: 문 앞뒤가 막혀 있음`);
    else assert([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reach.has((o.x + dx) + ',' + (o.y + dy))), `${o.id}: 다가갈 수 없음`);
  }
  for (const id in S.rooms) assert([...reach].some((k) => S.roomAt(...k.split(',').map(Number)) === id), `${id}: 들어갈 수 없는 방`);
}

// 엔딩 A: 정문 (열쇠 경로, 정석 풀이)
{
  const g = game();
  assert(/어두워서/.test(g.use('crate')));
  assert(/꺼져/.test(g.use('front')));
  g.use('desk'); g.use('cabinet'); g.mix('candle', 'matches');
  assert(g.use('drawer').ask);
  assert(/열리지 않는다/.test(g.use('drawer', null, '123')));
  g.use('drawer', null, '435');
  g.use('wsdoor', 'wskey');
  assert(g.s.flags.wsDoor);
  g.use('bench'); g.use('shelf');
  g.use('fusebox', 'oil'); g.use('fusebox', 'fuse');
  assert(g.s.flags.power);
  g.use('machine'); g.use('telescope'); g.use('fireplace', 'matches');
  g.use('fridge'); g.use('fireplace', 'ice'); g.use('ghdoor', 'ghkey');
  g.use('wcan'); g.use('sink', 'can'); g.use('pot', 'canfull');
  assert(g.s.flags.bloom);
  assert(/틀렸다/.test(g.use('front', null, '0000')));
  g.use('front', null, '7392');
  assert.strictEqual(g.ending, 'A');
}

// 엔딩 B: 지하 수로 (쇠지레 경로, 열쇠·전기 없이)
{
  const g = game();
  g.use('desk'); g.use('cabinet'); g.mix('matches', 'candle');
  g.use('crate');
  g.use('drawer', 'crowbar');
  g.use('wsdoor', 'crowbar');
  g.use('shelf');
  g.use('ghdoor', 'crowbar');
  g.use('fountain', 'crowbar');
  g.use('planter'); g.use('chest');
  g.use('gate', 'valve');
  assert(/꿈쩍/.test(g.use('gate')));
  g.use('gate', 'oil');
  assert(g.use('gate').ask);
  g.use('gate', null, '518');
  assert.strictEqual(g.ending, 'B');
  assert(!g.s.flags.power);
}

// 엔딩 C: 유리 깨기 + 얼음을 망치로 깨는 대안 + 일행이 흩어져 있으면 못 나감
{
  const g = game();
  g.use('desk'); g.use('cabinet'); g.mix('candle', 'matches');
  g.use('crate'); g.use('wsdoor', 'crowbar'); g.use('bench');
  g.use('fridge'); g.mix('hammer', 'ice');
  g.use('ghdoor', 'ghkey');
  assert(/틈이 없다/.test(g.use('glass', 'crowbar')));
  g.use('glass', 'hammer');
  const c = S.makeCtx(g.s, '테스터', false);
  assert(/모이지 않았다/.test(S.interact(g.s, 'glass', 'crowbar', null, c)));
  assert.strictEqual(c.ending, null);
  g.use('glass');
  assert.strictEqual(g.ending, 'C');
}

// 힌트는 어떤 상태에서도 문자열을 돌려준다
assert(typeof S.hint(S.newState()) === 'string');
console.log('OK — 엔딩 A/B/C 모두 도달 가능, 맵 배치 정상');

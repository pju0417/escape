// 시나리오: 「태엽 박사의 저택」
// 맵·물건·아이템·퍼즐 규칙이 전부 이 파일에 있다. 서버와 테스트가 함께 쓴다.

const W = 37, H = 21;
const TIME_LIMIT_MIN = 60;

const rooms = {
  workshop:   { name: '작업실', x: 1,  y: 1,  w: 11, h: 9, floor: '#5e5646' },
  basement:   { name: '지하실', x: 13, y: 1,  w: 11, h: 9, floor: '#3b3f47' },
  greenhouse: { name: '온실',   x: 25, y: 1,  w: 11, h: 9, floor: '#3f6b4a' },
  study:      { name: '서재',   x: 1,  y: 11, w: 11, h: 9, floor: '#4d3d57' },
  lobby:      { name: '로비',   x: 13, y: 11, w: 11, h: 9, floor: '#6b4f3a' },
  kitchen:    { name: '주방',   x: 25, y: 11, w: 11, h: 9, floor: '#55686b' },
};
// 벽에 뚫린, 항상 열려 있는 통로
const gaps = [[12, 15], [24, 15], [18, 10]];
const spawn = { x: 18.5, y: 16.5 };

const items = {
  umbrella:  { name: '우산', icon: '☂️', desc: '손잡이가 갈고리처럼 굽은 긴 우산.' },
  candle:    { name: '양초', icon: '🕯️', desc: '불이 붙지 않은 양초. 불을 붙일 것이 필요하다.' },
  matches:   { name: '성냥', icon: '🔥', desc: '성냥 한 갑. 넉넉하게 들어 있다.' },
  litcandle: { name: '촛불', icon: '🕯️', desc: '환하게 타오르는 촛불. 어두운 곳을 밝혀 준다.' },
  ice:       { name: '얼음 덩어리', icon: '🧊', desc: '꽁꽁 언 얼음. 한가운데에 열쇠가 박혀 있다.' },
  ghkey:     { name: '온실 열쇠', icon: '🗝️', desc: '잎사귀 무늬가 새겨진 차가운 열쇠.' },
  wskey:     { name: '작업실 열쇠', icon: '🔑', desc: '톱니 모양 머리의 황동 열쇠.' },
  hammer:    { name: '망치', icon: '🔨', desc: '묵직한 쇠망치. 뭐든 부술 수 있을 것 같다.' },
  fuse:      { name: '퓨즈', icon: '🔌', desc: '유리관 퓨즈. 어딘가의 빈 자리에 꽂아야 한다.' },
  oil:       { name: '윤활유', icon: '🛢️', desc: '녹슨 것을 부드럽게 해 주는 기름.' },
  crowbar:   { name: '쇠지레', icon: '⛏️', desc: '튼튼한 쇠지레. 비틀어 열거나 걸어 올리기에 좋다.' },
  can:       { name: '빈 물뿌리개', icon: '🪣', desc: '텅 빈 물뿌리개. 물을 채울 곳이 필요하다.' },
  canfull:   { name: '물이 든 물뿌리개', icon: '💧', desc: '물이 찰랑거리는 물뿌리개.' },
  valve:     { name: '밸브 손잡이', icon: '☸️', desc: '수문을 여닫는 둥근 손잡이. 녹이 슬어 있다.' },
};

// 한 번만 얻는 물건
function once(c, flag, item) {
  if (c.f[flag]) return false;
  c.f[flag] = true;
  c.give(item);
  return true;
}
// 출구가 열렸을 때: 접속 중인 전원이 같은 방에 모여야 탈출
function leave(c, ending, opened) {
  if (!c.together) return opened + '\n\n…하지만 아직 일행이 다 모이지 않았다. 모두 이 방에 모인 뒤 다시 시도하자.';
  c.end(ending);
  return opened;
}

const objs = {
  // ───────── 로비 ─────────
  letter: { name: '탁자 위의 편지', icon: '✉️', x: 18, y: 14, room: 'lobby', use(c) {
    c.clue('초대장', '"초대받은 이들에게.\n이 글을 읽을 즈음이면 저택의 문은 모두 잠겼을 것이오. 낡은 보일러는 한 시간쯤 버틸 게요.\n나가는 길은 하나가 아니오. 당당한 정문, 내가 몰래 드나들던 지하의 옛 수로, 그리고… 성미 급한 이들을 위한 길도 있겠지.\n집 안의 모든 것은 쓰라고 있는 것이오. 망가뜨려도 좋소. — 태엽 박사"');
    return '봉투 안에 편지가 들어 있다. (단서 수첩에 기록했다)';
  } },
  clock: { name: '괘종시계', icon: '🕰️', x: 14, y: 11, room: 'lobby', use(c) {
    c.clue('멈춘 괘종시계', '커다란 괘종시계. 추는 움직이지 않고, 바늘은 4시 35분에 멈춰 있다.');
    return '추가 멈춘 괘종시계. 바늘은 4시 35분을 가리킨 채 굳어 있다.';
  } },
  portrait: { name: '박사의 초상화', icon: '🖼️', x: 21, y: 11, room: 'lobby', use(c) {
    c.clue('초상화의 동판', '"별을 세고, 꽃을 피우고, 톱니를 돌리고, 불꽃을 지폈다.\n내 삶의 순서가 곧 세상으로 나가는 문의 번호다."');
    return '콧수염을 기른 노인의 초상화. 액자 아래 동판에 글귀가 새겨져 있다.';
  } },
  stand: { name: '우산꽂이', icon: '☂️', x: 22, y: 19, room: 'lobby', use(c) {
    return once(c, 'gotUmbrella', 'umbrella') ? '손잡이가 갈고리처럼 굽은 긴 우산을 챙겼다.' : '빈 우산꽂이.';
  } },
  front: { name: '정문', icon: '🚪', x: 18, y: 20, room: 'lobby', exit: true, use(c, item, code) {
    const out = '육중한 정문이 천천히 열린다. 바깥 공기가 쏟아져 들어온다!';
    if (c.f.frontOpen) return leave(c, 'A', out);
    if (item === 'crowbar' || item === 'hammer') return '두꺼운 참나무 문은 흠집 하나 나지 않는다. 힘으로는 무리다.';
    if (!c.f.power) return '정문은 굳게 잠겨 있다. 옆에 숫자 4자리 전자 잠금장치가 있지만 화면이 꺼져 있다. 전기가 들어와야 할 것 같다.';
    if (code == null) return { ask: { prompt: '정문 전자 잠금장치 — 숫자 4자리', digits: 4 } };
    if (code !== '7392') return '삐— 붉은 불이 깜빡인다. 번호가 틀렸다.';
    c.f.frontOpen = true;
    c.log('🔓 정문의 잠금장치가 풀렸다!');
    return leave(c, 'A', out);
  } },

  // ───────── 서재 ─────────
  desk: { name: '책상', icon: '📝', x: 3, y: 13, room: 'study', use(c) {
    c.clue('책상 위의 쪽지', '"서랍 번호를 또 잊었다. 괜찮다. 서랍은 시간이 멈춘 순간에 열리니까."');
    return (once(c, 'gotCandle', 'candle') ? '책상 위에서 양초 하나를 챙겼다. ' : '') + '쪽지가 하나 놓여 있다. "서랍은 시간이 멈춘 순간에 열린다."';
  } },
  drawer: { name: '잠긴 서랍', icon: '🗄️', x: 4, y: 13, room: 'study', use(c, item, code) {
    if (c.f.drawerOpen) return '서랍은 비어 있다.';
    const open = (how) => {
      c.f.drawerOpen = true;
      c.give('wskey');
      c.clue('일기 — 첫째 장', '"조수들은 모두 떠났다. 내 발명품을 훔치려던 자들뿐이었다. 이제 이 집 자체를 시험으로 삼으련다. 끝까지 나가는 자가 나의 후계자다."\n(찢어진 귀퉁이에 숫자 5가 적혀 있다)');
      c.log('🗄️ 서재의 서랍이 열렸다.');
      return how + ' 안에서 황동 열쇠와 일기 한 장이 나왔다.';
    };
    if (item === 'crowbar') return open('쇠지레를 틈에 끼워 비틀자 서랍이 우지끈 열렸다.');
    if (item === 'hammer') return '망치로 내리쳤지만 단단한 서랍은 찌그러지기만 한다. 틈을 비틀 도구가 낫겠다.';
    if (code == null) return { ask: { prompt: '서랍의 다이얼 — 숫자 3자리', digits: 3 } };
    if (code !== '435') return '다이얼을 맞춰 봤지만 열리지 않는다.';
    return open('딸깍, 서랍이 열렸다.');
  } },
  telescope: { name: '망원경', icon: '🔭', x: 10, y: 12, room: 'study', use(c) {
    c.clue('천장의 성도', '망원경은 천장에 그려진 성도를 향해 고정되어 있다. 수많은 별 가운데 국자 모양 별자리의 별들에만 붉은 동그라미가 쳐져 있다.\n"나의 첫 걸작은 이 별들을 세는 기계였다."');
    return '망원경을 들여다보니 천장에 그려진 성도가 보인다. 국자 모양 별자리에만 붉은 동그라미가 쳐져 있다.';
  } },
  fireplace: { name: '벽난로', icon: '🪵', x: 8, y: 11, room: 'study', use(c, item) {
    if (item === 'matches' && !c.f.fireLit) {
      c.f.fireLit = true;
      c.clue('벽난로의 숫자', '불을 지피자 안쪽 철판의 그을음이 타 없어지며 숫자 2가 붉게 떠올랐다.');
      c.log('🔥 서재 벽난로에 불이 붙었다.');
      return '장작에 불이 붙었다. 불길이 닿자 안쪽 철판의 그을음이 벗겨지며 숫자 2가 붉게 떠오른다.';
    }
    if (item === 'ice') {
      if (!c.f.fireLit) return '불이 꺼진 벽난로에 얼음을 대 봐야 소용없다.';
      c.take('ice'); c.give('ghkey');
      return '불 앞에 얼음을 두자 금세 녹아내리고 열쇠만 남았다.';
    }
    if (c.f.fireLit) return '불이 타오르고 있다. 안쪽 철판에 숫자 2가 붉게 빛난다.';
    return '차갑게 식은 벽난로. 장작은 쌓여 있다. 안쪽 철판에 뭔가 새겨져 있는 듯하지만 그을음에 가려 보이지 않는다.';
  } },
  bookshelf: { name: '책장', icon: '📚', x: 1, y: 16, room: 'study', use(c) {
    c.clue('저택 설계도', '책 사이에 끼워진 설계도. "지하실 북쪽 벽 너머에 옛 수로가 있음. 수문은 밸브 손잡이로 개폐. — 손잡이는 아무도 못 쓰게 온실 분수에 던져 버렸다."\n여백의 메모: "두꺼비집이 또 녹슬었다. 기름칠을 하든가 비틀어 열든가."');
    return '빽빽한 책 사이에서 저택 설계도를 찾았다. 지하실과 온실에 대한 메모가 적혀 있다.';
  } },

  // ───────── 주방 ─────────
  fridge: { name: '냉장고', icon: '🧊', x: 34, y: 12, room: 'kitchen', use(c) {
    c.clue('냉장고 문의 메모', '"온실 열쇠는 도둑맞지 않게 얼려 두었다. 필요하면 녹이든가, 깨든가."');
    return (once(c, 'gotIce', 'ice') ? '냉동실에서 열쇠가 박힌 얼음 덩어리를 꺼냈다. ' : '냉동실은 비어 있다. ') + '문에 메모가 붙어 있다. "필요하면 녹이든가, 깨든가."';
  } },
  cabinet: { name: '찬장', icon: '🗃️', x: 26, y: 11, room: 'kitchen', use(c) {
    return once(c, 'gotMatches', 'matches') ? '찬장 구석에서 성냥 한 갑을 찾았다.' : '그릇과 먼지뿐이다.';
  } },
  stove: { name: '가스레인지', icon: '♨️', x: 32, y: 11, room: 'kitchen', use(c, item) {
    if (item === 'matches' && !c.f.stoveLit) { c.f.stoveLit = true; return '성냥을 대자 파란 불꽃이 올라왔다.'; }
    if (item === 'ice') {
      if (!c.f.stoveLit) return '불이 켜져 있지 않다. 점화 장치는 고장 났다.';
      c.take('ice'); c.give('ghkey');
      return '불 위에서 얼음이 순식간에 녹고 열쇠만 남았다.';
    }
    return c.f.stoveLit ? '파란 불꽃이 타고 있다.' : '가스는 나오지만 점화 장치가 고장 났다. 불씨가 있으면 켤 수 있겠다.';
  } },
  sink: { name: '싱크대', icon: '🚰', x: 27, y: 19, room: 'kitchen', use(c, item) {
    if (item === 'can') { c.take('can'); c.give('canfull'); return '물뿌리개에 물을 가득 채웠다.'; }
    if (item === 'ice') return '찬물만 나온다. 이걸로 녹이려면 한참 걸리겠다.';
    return '수도꼭지를 틀자 찬물이 나온다.';
  } },

  // ───────── 잠긴 문 ─────────
  wsdoor: { name: '작업실 문', icon: '🚪', x: 6, y: 10, room: 'study', door: true, use(c, item) {
    if (c.f.wsDoor) return '문은 열려 있다.';
    if (item === 'wskey') { c.f.wsDoor = 'key'; c.take('wskey'); c.log('🔓 작업실 문이 열렸다.'); return '황동 열쇠가 딱 맞는다. 작업실 문이 열렸다.'; }
    if (item === 'crowbar') { c.f.wsDoor = 'broken'; c.log('💥 작업실 문이 뜯겨 나갔다.'); return '쇠지레를 문틈에 끼우고 힘껏 젖히자 낡은 문틀이 뜯겨 나갔다.'; }
    if (item === 'hammer') return '망치로 두드려 봤지만 문짝만 울린다.';
    return '잠겨 있다. 톱니 무늬가 새겨진 열쇠 구멍이 있다. 문틀은 꽤 낡아 보인다.';
  } },
  ghdoor: { name: '온실 문', icon: '🚪', x: 30, y: 10, room: 'kitchen', door: true, use(c, item) {
    if (c.f.ghDoor) return '문은 열려 있다.';
    if (item === 'ghkey') { c.f.ghDoor = 'key'; c.take('ghkey'); c.log('🔓 온실 문이 열렸다.'); return '차가운 열쇠를 돌리자 온실 문이 열렸다. 풀 냄새가 밀려온다.'; }
    if (item === 'hammer' || item === 'crowbar') { c.f.ghDoor = 'broken'; c.log('💥 온실 유리문이 깨졌다.'); return '쨍그랑! 얇은 유리문이 산산조각 났다. 지나갈 수 있다.'; }
    return '잎사귀 무늬 자물쇠가 달린 유리문. 잠겨 있다. 유리는 얇아 보인다.';
  } },

  // ───────── 작업실 ─────────
  bench: { name: '작업대', icon: '🛠️', x: 2, y: 2, room: 'workshop', use(c) {
    const a = once(c, 'gotHammer', 'hammer'), b = once(c, 'gotFuse', 'fuse');
    return a || b ? '작업대에서 쇠망치와 유리관 퓨즈를 챙겼다.' : '쓸 만한 것은 더 없다.';
  } },
  shelf: { name: '공구 선반', icon: '🧰', x: 9, y: 1, room: 'workshop', use(c) {
    return once(c, 'gotOil', 'oil') ? '선반에서 윤활유 통을 찾았다.' : '빈 깡통들뿐이다.';
  } },
  machine: { name: '톱니 기계', icon: '⚙️', x: 6, y: 5, room: 'workshop', use(c) {
    if (!c.f.power) return '수백 개의 톱니가 맞물린 기계. 스위치를 올려 봤지만 반응이 없다. 전기가 들어오지 않는다.';
    c.clue('톱니 기계의 출력', '전기가 들어오자 기계가 덜컹거리며 돌더니 숫자판이 9에서 멈췄다.');
    return '스위치를 올리자 톱니들이 일제히 돌기 시작한다. 한참 덜컹거리던 숫자판이 9에서 멈춘다.';
  } },
  board: { name: '메모판', icon: '📌', x: 10, y: 8, room: 'workshop', use(c) {
    c.clue('작업실 메모', '"온실 외벽은 강화유리로 바꿨다. 망치로 쳐 봐야 금만 간다. 금 간 틈에 지렛대라도 박아 넣으면 모를까."');
    return '메모판에 쪽지가 꽂혀 있다. 온실 외벽 유리에 대한 내용이다.';
  } },

  // ───────── 온실 ─────────
  fountain: { name: '분수', icon: '⛲', x: 30, y: 5, room: 'greenhouse', use(c, item) {
    if (c.f.gotValve) return '맑은 물이 고여 있다. 바닥엔 이제 아무것도 없다.';
    if (item === 'umbrella' || item === 'crowbar') {
      c.f.gotValve = true; c.give('valve');
      return (item === 'umbrella' ? '우산 손잡이' : '쇠지레 끝') + '를 물속에 넣어 바닥의 쇠붙이를 걸어 올렸다. 둥근 밸브 손잡이다!';
    }
    return '깊은 분수 바닥에 둥근 쇠붙이가 가라앉아 있다. 팔을 뻗어도 닿지 않는다. 긴 갈고리 같은 것이 있으면 좋겠다.';
  } },
  pot: { name: '푸른 꽃 화분', icon: '🥀', x: 26, y: 2, room: 'greenhouse', use(c, item) {
    if (c.f.bloom) return '푸른 꽃이 활짝 피어 있다. 정확히 세 송이다.';
    if (item === 'canfull') {
      c.f.bloom = true; c.take('canfull'); c.give('can');
      c.clue('되살아난 꽃', '물을 주자 시들었던 푸른 꽃이 거짓말처럼 피어났다. 꽃은 정확히 세 송이.');
      return '물을 주자 시든 줄기가 거짓말처럼 고개를 든다. 푸른 꽃이 피어난다. 정확히 세 송이.';
    }
    if (item === 'can') return '물뿌리개가 비어 있다.';
    return '바싹 시든 화분. 팻말에 "박사님의 두 번째 걸작 — 물만 주면 되살아나는 꽃"이라고 적혀 있다.';
  } },
  wcan: { name: '원예 도구함', icon: '🪣', x: 34, y: 8, room: 'greenhouse', use(c) {
    return once(c, 'gotCan', 'can') ? '빈 물뿌리개를 챙겼다.' : '녹슨 모종삽뿐이다.';
  } },
  planter: { name: '커다란 화분', icon: '🪴', x: 33, y: 2, room: 'greenhouse', use(c) {
    c.clue('일기 — 둘째 장', '"후계자에게 필요한 것은 지식이 아니다. 닫힌 문 앞에서 다른 길을 떠올리는 머리, 그리고 함께 나갈 동료다."\n(찢어진 귀퉁이에 숫자 1이 적혀 있다)');
    return '화분 밑에 깔려 있던 일기 한 장을 찾았다.';
  } },
  glass: { name: '온실 외벽 유리', icon: '🪟', x: 36, y: 5, room: 'greenhouse', exit: true, use(c, item) {
    const out = '쇠지레를 금 간 틈에 박아 넣고 젖히자 강화유리가 통째로 무너져 내린다. 요란한 경보음 속에 바깥으로 길이 열렸다!';
    if (c.f.glassOpen) return leave(c, 'C', out);
    if (item === 'hammer') {
      if (c.f.cracked) return '더 내리쳐도 금만 늘어날 뿐 깨지지는 않는다.';
      c.f.cracked = true; c.log('💥 온실 외벽 유리에 금이 갔다.');
      return '쾅! 강화유리에 거미줄처럼 금이 갔다. 하지만 깨지지는 않는다.';
    }
    if (item === 'crowbar') {
      if (!c.f.cracked) return '매끈한 유리에는 쇠지레를 걸 틈이 없다.';
      c.f.glassOpen = true; c.log('🚨 온실 외벽이 무너졌다! 경보가 울린다!');
      return leave(c, 'C', out);
    }
    return c.f.cracked ? '금이 간 강화유리. 틈이 벌어져 있다.' : '유리 너머로 바깥 정원이 보인다. 두꺼운 강화유리다.';
  } },

  // ───────── 지하실 (불빛 필요) ─────────
  fusebox: { name: '두꺼비집', icon: '⚡', x: 14, y: 1, room: 'basement', use(c, item) {
    if (c.f.power) return '퓨즈가 제자리에 꽂혀 있다. 전기가 흐르고 있다.';
    if (!c.f.boxOpen) {
      if (item === 'oil' || item === 'crowbar') {
        c.f.boxOpen = true;
        return (item === 'oil' ? '경첩에 기름을 치자' : '쇠지레로 비틀자') + ' 녹슨 뚜껑이 열렸다. 퓨즈 자리 하나가 비어 있다.';
      }
      if (item === 'hammer') return '망치로 쳤다가는 안까지 박살 나겠다.';
      return '두꺼비집 뚜껑이 녹슬어 꿈쩍도 하지 않는다.';
    }
    if (item === 'fuse') {
      c.f.power = true; c.take('fuse');
      c.log('💡 저택에 전기가 들어왔다!');
      return '퓨즈를 꽂고 차단기를 올리자 웅— 하는 소리와 함께 저택 전체에 불이 들어온다.';
    }
    return '뚜껑은 열려 있다. 퓨즈 자리 하나가 비어 있다.';
  } },
  crate: { name: '나무 상자', icon: '📦', x: 22, y: 3, room: 'basement', use(c) {
    return once(c, 'gotCrowbar', 'crowbar') ? '상자 안에서 튼튼한 쇠지레를 찾았다.' : '톱밥뿐이다.';
  } },
  chest: { name: '낡은 궤짝', icon: '🧳', x: 20, y: 8, room: 'basement', use(c) {
    c.clue('일기 — 셋째 장', '"정문은 기계를 이해한 자의 길, 수로는 나를 이해한 자의 길이다. 유리를 깨고 나가는 자는… 뭐, 그것도 재주라면 재주겠지."\n(찢어진 귀퉁이에 숫자 8이 적혀 있다)');
    return '궤짝 안에 일기 한 장이 들어 있다.';
  } },
  gate: { name: '옛 수로의 수문', icon: '⛓️', x: 18, y: 0, room: 'basement', exit: true, use(c, item, code) {
    const out = '손잡이를 돌리자 쇠창살 수문이 끼익 올라간다. 수로 저편에서 바람과 희미한 빛이 들어온다!';
    if (c.f.gateOpen) return leave(c, 'B', out);
    if (item === 'valve') { c.f.gateValve = true; c.take('valve'); return '밸브 손잡이를 축에 끼웠다. 딱 맞는다.'; }
    if (item === 'oil') {
      if (!c.f.gateValve) return '기름칠할 손잡이가 없다. 축만 덩그러니 튀어나와 있다.';
      c.f.gateOiled = true; return '손잡이와 축에 기름을 듬뿍 쳤다. 이제 돌아갈 것 같다.';
    }
    if (item === 'crowbar' || item === 'hammer') return '굵은 쇠창살은 꿈쩍도 하지 않는다.';
    if (!c.f.gateValve) return '쇠창살 수문. 여닫는 밸브의 손잡이가 빠져 있고, 그 옆에 숫자 3자리 자물쇠가 채워져 있다. 자물쇠에는 "내 기록을 순서대로 읽은 자에게"라고 새겨져 있다.';
    if (!c.f.gateOiled) return '손잡이를 돌려 보지만 녹이 슬어 꿈쩍도 하지 않는다. 숫자 3자리 자물쇠도 아직 채워져 있다.';
    if (code == null) return { ask: { prompt: '수문 자물쇠 — "내 기록을 순서대로 읽은 자에게" (숫자 3자리)', digits: 3 } };
    if (code !== '518') return '자물쇠는 열리지 않는다.';
    c.f.gateOpen = true;
    c.log('🔓 지하 수문의 자물쇠가 풀렸다!');
    return leave(c, 'B', out);
  } },
};
for (const id in objs) objs[id].id = id;

const endings = {
  A: { title: '정문으로 당당하게', text: '기계를 이해한 자의 길.\n정문이 열리자 아침 햇살 속에 태엽 박사가 서 있었다. "내 걸작들을 전부 돌려 보았군. 이 집과 발명품은 이제 자네들 것이네."' },
  B: { title: '박사의 비밀 수로', text: '박사를 이해한 자의 길.\n수로 끝 작은 선착장에 쪽배 한 척과 쪽지가 있었다. "내 기록을 끝까지 읽어 준 이는 자네들이 처음이네. 함께 노를 저어 나가게."' },
  C: { title: '유리 파편과 경보음', text: '성미 급한 자의 길.\n경보음이 온 동네를 깨웠다. 정원 벤치에 앉아 있던 박사가 혀를 찼다. "…그것도 재주라면 재주지. 유리값은 청구하겠네."' },
  timeout: { title: '시간 초과', text: '낡은 보일러가 끝내 버티지 못했다. 매캐한 증기가 저택을 가득 채우고, 일행은 그을린 얼굴로 구조되었다. 박사는 다음 초대장을 쓰기 시작했다.' },
};

function hasLight(s) { return !!s.flags.power || s.inv.includes('litcandle'); }

function newState() { return { flags: {}, inv: [], clues: [], hints: 0 }; }

// 물건과 상호작용할 때 쓰는 컨텍스트. logs = 팀 전체에 알릴 소식, ending = 탈출 시 엔딩 id
function makeCtx(s, who, together) {
  const c = {
    f: s.flags, together, logs: [], ending: null,
    has: (i) => s.inv.includes(i),
    give(i) { if (!s.inv.includes(i)) { s.inv.push(i); c.logs.push(`🎒 ${who}: ${items[i].icon} ${items[i].name} 획득`); } },
    take(i) { const k = s.inv.indexOf(i); if (k >= 0) s.inv.splice(k, 1); },
    clue(title, text) { if (!s.clues.some((q) => q.title === title)) { s.clues.push({ title, text }); c.logs.push(`📓 ${who}: 새 단서 「${title}」`); } },
    log(t) { c.logs.push(t); },
    end(id) { c.ending = id; },
  };
  return c;
}

function interact(s, objId, item, code, c) {
  const o = objs[objId];
  if (!o) return '';
  if (o.room === 'basement' && !hasLight(s)) return '너무 어두워서 아무것도 보이지 않는다. 불빛이 필요하다.';
  if (code != null) code = String(code).trim();
  return o.use(c, item || null, code);
}

function combine(s, a, b, c) {
  const pair = (x, y) => (a === x && b === y) || (a === y && b === x);
  if (pair('candle', 'matches')) { c.take('candle'); c.give('litcandle'); c.log('🕯️ 촛불이 켜졌다. 이제 어두운 곳도 볼 수 있다.'); return '성냥으로 양초에 불을 붙였다. 주위가 환해진다.'; }
  if (pair('ice', 'hammer')) { c.take('ice'); c.give('ghkey'); return '망치로 얼음을 내리치자 산산조각이 나고 열쇠가 튀어나왔다.'; }
  if (pair('ice', 'crowbar')) { c.take('ice'); c.give('ghkey'); return '쇠지레로 얼음을 쪼개 열쇠를 꺼냈다.'; }
  if (pair('ice', 'matches') || pair('ice', 'litcandle')) return '작은 불꽃으로는 겉만 살짝 녹는다. 더 큰 불이 필요하다.';
  if (pair('valve', 'oil')) return '기름을 발랐지만, 축에 끼운 뒤에 쳐야 제대로 스며들 것 같다.';
  return '둘을 이리저리 맞대 봤지만 아무 일도 일어나지 않는다.';
}

// 상태에 따라 달라지는 겉모습 (클라이언트 렌더링용)
function view(s) {
  const f = s.flags;
  return {
    wsdoor: { open: !!f.wsDoor }, ghdoor: { open: !!f.ghDoor },
    front: { open: !!f.frontOpen }, drawer: { open: !!f.drawerOpen },
    fireplace: { lit: !!f.fireLit }, stove: { lit: !!f.stoveLit },
    fountain: { empty: !!f.gotValve }, pot: { bloom: !!f.bloom },
    glass: { open: !!f.glassOpen, cracked: !!f.cracked },
    gate: { open: !!f.gateOpen, valve: !!f.gateValve },
    fusebox: { open: !!f.boxOpen, on: !!f.power },
  };
}

function hint(s) {
  const f = s.flags, has = (i) => s.inv.includes(i);
  if (!hasLight(s)) return '지하실은 어둡다. 서재 책상의 양초와 주방 찬장의 성냥을 가방에서 서로 조합해 보자.';
  if (!f.wsDoor) return '작업실 문을 여는 방법은 둘이다. 서재 서랍(번호 = 로비 시계가 멈춘 시각)의 열쇠를 쓰거나, 지하실 상자의 쇠지레로 뜯어내거나.';
  if (!f.ghDoor) return '온실 열쇠는 냉동실 얼음 속에 있다. 불 붙인 벽난로·가스레인지에 녹이거나 망치와 조합해 깨자. 아예 유리문을 부숴도 된다.';
  if (!f.power && !f.gateOpen) return '작업대의 퓨즈를 지하실 두꺼비집에 꽂으면 전기가 들어온다. 녹슨 뚜껑은 윤활유나 쇠지레로 연다.';
  if (!f.frontOpen && s.hints % 2 === 0) return '정문 번호는 초상화의 순서대로다: 별(서재 망원경의 국자 별자리 = 북두칠성), 꽃(온실 화분에 물 주기), 톱니(전기가 들어온 작업실 기계), 불꽃(성냥으로 벽난로 지피기).';
  if (!f.gateOpen && !has('valve') && !f.gateValve) return '지하 수문에는 밸브 손잡이가 필요하다. 온실 분수 바닥에 있다. 우산이나 쇠지레로 건져 올리자.';
  if (!f.gateOpen) return '수문: 손잡이를 끼우고 윤활유를 친 뒤, 일기 세 장(서재 서랍·온실 큰 화분·지하실 궤짝)의 귀퉁이 숫자를 순서대로 맞춘다.';
  return '출구는 열려 있다. 모두 같은 방에 모여서 나가자!';
}

function stars(ending, sec, hints) {
  if (ending === 'timeout') return 0;
  let n = 3;
  if (ending === 'C') n--;
  if (hints >= 3) n--;
  if (sec > 45 * 60) n--;
  return Math.max(1, n);
}

function roomAt(x, y) {
  for (const id in rooms) {
    const r = rooms[id];
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return id;
  }
  return null;
}

// 클라이언트에 보내는 정적 맵 정보
const mapData = {
  W, H, rooms, gaps, items,
  objs: Object.values(objs).map(({ id, name, icon, x, y, room, door, exit }) => ({ id, name, icon, x, y, room, door: !!door, exit: !!exit })),
};

module.exports = { W, H, TIME_LIMIT_MIN, rooms, gaps, spawn, items, objs, endings, mapData, newState, makeCtx, interact, combine, view, hint, hasLight, stars, roomAt };

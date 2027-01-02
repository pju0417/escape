'use strict';
// 소리: 음원 파일 없이 Web Audio로 직접 합성한다.
// 오르골풍 배경음 + 방마다 다른 공간음(벽난로, 괘종시계, 물방울, 풀벌레, 기계) + 효과음.
// 브라우저 정책상 첫 클릭 이후에 시작된다.
const Snd = (() => {
  let ac = null, master, wet, musicGain, timer = 0, nextBeat = 0, beat = 0, white, brown;
  let muted = localStorage.mute === '1';
  let bgm = 'loading';   // 'file' = 녹음된 배경음(audio/bgm.mp3) 재생 중, 'synth' = 파일이 없어 오르골을 직접 합성
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const R = Math.random;
  // A단조 진행 (Am – F – Dm – E), 오르골이 고를 음들
  const CHORDS = [[57, 60, 64, 69, 72, 76], [53, 57, 60, 65, 69, 72], [50, 53, 57, 62, 65, 69], [52, 56, 59, 64, 68, 71]];
  // 공간음 상태: view3d.js가 매 프레임 갱신한다 (fire·clock·machine 은 거리에 따른 0~1 크기)
  const amb = { room: 'lobby', fire: 0, clock: 0, machine: 0, power: false };
  const loops = {};
  let nextTick = 0, tickN = 0, nextDrip = 0, nextChirp = 0, nextPop = 0, nextCreak = 0;
  // 방별 울림 양 / 바깥 바람 소리 크기와 음색 / 발소리 [중심 주파수, Q, 크기, 마룻바닥 울림 주파수]
  const WET = { lobby: 0.3, study: 0.24, kitchen: 0.36, workshop: 0.42, basement: 0.6, greenhouse: 0.2 };
  const AIR = { lobby: [0.05, 240], study: [0.04, 220], kitchen: [0.04, 260], workshop: [0.055, 240], basement: [0.1, 150], greenhouse: [0.13, 520] };
  const STEP = { lobby: [170, 1.2, 0.32, 72], study: [150, 1.2, 0.3, 64], kitchen: [850, 2.5, 0.2, 0], workshop: [260, 0.9, 0.3, 0], basement: [220, 0.8, 0.34, 0], greenhouse: [420, 0.7, 0.26, 0] };

  function noiseBuf(sec, brownian) {
    const n = Math.floor(ac.sampleRate * sec), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = R() * 2 - 1;
      if (brownian) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  // 잔향용 임펄스 응답: 점점 작아지고 점점 어두워지는 잡음 (좌우가 달라 공간감이 생긴다)
  function impulse(sec, decay) {
    const n = Math.floor(ac.sampleRate * sec), buf = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let y = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        y += ((R() * 2 - 1) - y) * (0.55 - 0.45 * k);
        d[i] = y * Math.pow(1 - k, decay);
      }
    }
    return buf;
  }
  // 계속 깔리는 잡음 층 (처음엔 소리 없음 — schedule()이 크기를 맞춘다)
  function loop(buf, type, freq, q, send) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(master);
    if (send) { const sg = ac.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(wet); }
    s.start(0, R() * (buf.duration - 0.1));
    return { g, f };
  }
  function drone(type, freq, cutoff) {
    const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = type; o.frequency.value = freq; f.type = 'lowpass'; f.frequency.value = cutoff; g.gain.value = 0;
    o.connect(f); f.connect(g); g.connect(master); o.start();
    return { g, f, o };
  }

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    const comp = ac.createDynamicsCompressor();          // 여러 소리가 겹쳐도 찢어지지 않게
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master = ac.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(comp); comp.connect(ac.destination);
    white = noiseBuf(2, false); brown = noiseBuf(4, true);
    // 잔향: 합성한 임펄스 응답으로 컨볼루션 (방마다 양이 달라진다)
    wet = ac.createGain(); wet.gain.value = WET.lobby;
    const conv = ac.createConvolver(); conv.buffer = impulse(2.6, 2.4);
    wet.connect(conv); conv.connect(master);
    const musicLP = ac.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 3600;
    musicGain = ac.createGain(); musicGain.gain.value = 0.45; musicGain.connect(musicLP); musicLP.connect(master); musicLP.connect(wet);
    loops.air = loop(brown, 'lowpass', 240, 0.4, 0.2);     // 저택을 감싼 밤바람
    loops.fire = loop(white, 'bandpass', 700, 0.5, 0.3);   // 벽난로 타는 소리
    loops.fireLow = loop(brown, 'lowpass', 400, 0.5, 0);
    loops.machine = drone('sawtooth', 55, 260);            // 작업실 기계
    loops.mains = drone('triangle', 100, 400);             // 전등의 미세한 험
    const lfo = ac.createOscillator(), lg = ac.createGain(); // 바람이 천천히 세졌다 약해진다
    lfo.frequency.value = 0.09; lg.gain.value = 70; lfo.connect(lg); lg.connect(loops.air.f.frequency); lfo.start();
    // 배경음: audio/bgm.mp3 가 있으면 그것을 반복 재생하고, 없거나 못 읽으면 합성 오르골로 대신한다
    const el = new Audio('audio/bgm.mp3');
    el.loop = true; el.preload = 'auto';
    el.addEventListener('error', () => { bgm = 'synth'; });
    el.addEventListener('canplay', () => {
      if (bgm !== 'loading') return;
      const g = ac.createGain(); g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.42, ac.currentTime + 4);
      ac.createMediaElementSource(el).connect(g); g.connect(master);
      el.play().then(() => { bgm = 'file'; }, () => { bgm = 'synth'; });
    });
    const now = ac.currentTime;
    nextBeat = now + 0.3; nextTick = now + 0.5; nextDrip = now + 2; nextChirp = now + 1; nextCreak = now + 12;
    timer = setInterval(schedule, 120);
  }
  function tone(freq, t, dur, type, vol, dest, attack = 0.005) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, freq, q, vol, send = 0.3) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = white; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    if (send) { const sg = ac.createGain(); sg.gain.value = send; g.connect(sg); sg.connect(wet); }
    s.start(t, R() * 1.4, dur + 0.02);
  }
  const ramp = (param, v, now, tc = 0.35) => param.setTargetAtTime(v, now, tc);

  // 배경음과 공간음을 조금씩 앞서 예약한다
  function schedule() {
    if (!ac || ac.state !== 'running') return;
    const now = ac.currentTime;
    // 공간음 층의 크기를 지금 있는 방·상태에 맞춘다
    const air = AIR[amb.room] || AIR.lobby;
    ramp(wet.gain, WET[amb.room] || 0.3, now);
    ramp(loops.air.g.gain, air[0], now, 0.8); ramp(loops.air.f.frequency, air[1], now, 0.8);
    ramp(loops.fire.g.gain, amb.fire * 0.07, now); ramp(loops.fireLow.g.gain, amb.fire * 0.16, now);
    ramp(loops.machine.g.gain, amb.machine * 0.07, now); ramp(loops.mains.g.gain, amb.power ? 0.006 : 0, now, 1);
    if (nextTick < now - 2) nextTick = now;
    while (nextTick < now + 0.3) {                         // 괘종시계 똑·딱
      if (amb.clock > 0.02) { noise(nextTick, 0.03, tickN % 2 ? 1900 : 2500, 7, 0.5 * amb.clock, 0.5); tone(tickN % 2 ? 620 : 780, nextTick, 0.04, 'sine', 0.03 * amb.clock, master); }
      tickN++; nextTick += 1;
    }
    if (amb.fire > 0.02 && now >= nextPop) {               // 장작 튀는 소리
      noise(now + 0.02, 0.015 + R() * 0.03, 1400 + R() * 3200, 2, 0.5 * amb.fire * R(), 0.2);
      nextPop = now + 0.04 + R() * R() * 0.7;
    }
    if (amb.room === 'basement' && now >= nextDrip) {      // 지하실 물방울
      const f = 1300 + R() * 700, o = tone(f, now + 0.05, 0.13, 'sine', 0.06, wet);
      o.frequency.exponentialRampToValueAtTime(f * 0.45, now + 0.16);
      nextDrip = now + 1.2 + R() * 5;
    }
    if (amb.room === 'greenhouse' && now >= nextChirp) {   // 온실 밖 풀벌레
      const f = 4200 + R() * 500, n = 2 + Math.floor(R() * 3), v = 0.006 + R() * 0.012;
      for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) tone(f, now + 0.05 + i * 0.26 + j * 0.034, 0.028, 'sine', v, master);
      nextChirp = now + 0.9 + R() * 2.8;
    }
    if (now >= nextCreak) {                                // 가끔 어디선가 삐걱이는 낡은 집
      if (amb.room !== 'greenhouse') {
        const f = 70 + R() * 50, o = tone(f, now + 0.1, 0.7 + R() * 0.5, 'sawtooth', 0.012, wet, 0.25);
        o.frequency.linearRampToValueAtTime(f * (0.8 + R() * 0.5), now + 0.8);
        noise(now + 0.1, 0.5, 300 + R() * 200, 6, 0.02, 1);
      }
      nextCreak = now + 18 + R() * 35;
    }
    // 오르골: 박자마다 음을 확률적으로 울리고, 마디마다 낮은 패드를 깐다
    if (bgm !== 'synth') nextBeat = now + 0.3;
    while (nextBeat < now + 0.4) {
      const bar = Math.floor(beat / 8) % CHORDS.length, ch = CHORDS[bar], t = nextBeat + R() * 0.018;
      if (beat % 8 === 0) {
        for (const [m, det] of [[ch[0] - 12, -4], [ch[0] - 12, 4], [ch[2] - 12, 0]]) {
          const o = tone(hz(m), t, 3.9, 'triangle', 0.05, musicGain, 1.2);
          o.detune.value = det;
        }
      }
      if (beat % 2 === 0 ? R() < 0.8 : R() < 0.3) {
        const m = ch[Math.floor(R() * ch.length)] + 12, v = 0.07 + R() * 0.05;
        tone(hz(m), t, 1.8, 'sine', v, musicGain, 0.003);
        tone(hz(m) * 2.76, t, 0.35, 'sine', v * 0.28, musicGain, 0.002); // 오르골 빗살의 금속성 배음
        tone(hz(m) * 5.4, t, 0.12, 'sine', v * 0.1, musicGain, 0.002);
      }
      beat++;
      nextBeat += 0.46;
    }
  }
  const fx = (fn) => (...a) => { if (ac && ac.state === 'running' && !muted) fn(ac.currentTime, ...a); };
  return {
    init,
    get muted() { return muted; },
    toggle() {
      muted = !muted; localStorage.mute = muted ? '1' : '0';
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ac.currentTime, 0.05);
      return muted;
    },
    ambient(a) { Object.assign(amb, a); },
    // 발소리: 바닥 재질(방)에 따라 다르다 — 마루는 통통 울리고, 타일은 또각, 콘크리트는 둔탁하다
    step: fx((t, room) => {
      const [f, q, v, thud] = STEP[room] || STEP.lobby, k = 0.85 + R() * 0.3;
      noise(t, 0.08, f * k, q, v);
      if (thud) tone(thud * k, t, 0.1, 'sine', 0.13, master); else noise(t + 0.012, 0.035, f * 2.6, 1, v * 0.3);
    }),
    click: fx((t) => noise(t, 0.04, 1800, 2, 0.12)),
    pickup: fx((t) => { tone(880, t, 0.25, 'sine', 0.16, wet); tone(1318.5, t + 0.08, 0.4, 'sine', 0.16, wet); tone(880, t, 0.25, 'sine', 0.12, master); tone(1318.5, t + 0.08, 0.4, 'sine', 0.12, master); }),
    clue: fx((t) => { noise(t, 0.18, 3200, 0.8, 0.12); tone(659.3, t + 0.05, 0.5, 'triangle', 0.1, wet); }),
    unlock: fx((t) => { noise(t, 0.05, 2400, 3, 0.5); noise(t + 0.09, 0.14, 320, 1.5, 0.8); tone(110, t + 0.09, 0.25, 'sine', 0.25, master); }),
    smash: fx((t) => { noise(t, 0.5, 4200, 0.6, 0.55, 0.6); noise(t, 0.25, 300, 0.8, 0.8); for (let i = 0; i < 9; i++) tone(2000 + R() * 5000, t + 0.04 + i * 0.045 * (0.6 + R()), 0.3, 'sine', 0.045, wet); }),
    deny: fx((t) => { tone(196, t, 0.16, 'square', 0.07, master); tone(155.6, t + 0.14, 0.28, 'square', 0.07, master); }),
    power: fx((t) => { const o = tone(40, t, 2.2, 'sawtooth', 0.12, master, 0.6); o.frequency.exponentialRampToValueAtTime(120, t + 1.5); noise(t, 0.06, 3000, 1, 0.4); [523.3, 659.3, 784].forEach((f, i) => tone(f, t + 0.9 + i * 0.12, 0.9, 'sine', 0.12, wet)); }),
    win: fx((t) => [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => { tone(f, t + i * 0.16, 1.4, 'triangle', 0.16, wet); tone(f, t + i * 0.16, 0.8, 'sine', 0.12, master); })),
    lose: fx((t) => [392, 349.2, 311.1, 261.6].forEach((f, i) => tone(f, t + i * 0.3, 1.1, 'triangle', 0.16, wet))),
  };
})();
addEventListener('pointerdown', () => Snd.init(), { passive: true });
addEventListener('keydown', () => Snd.init());

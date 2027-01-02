'use strict';
// 소리: 음원 파일 없이 Web Audio로 직접 합성한다.
// 오르골풍 배경음 + 발소리·획득·잠금 해제 등의 효과음. 브라우저 정책상 첫 클릭 이후에 시작된다.
const Snd = (() => {
  let ac = null, master, wet, musicGain, timer = 0, nextBeat = 0, beat = 0;
  let muted = localStorage.mute === '1';
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // A단조 진행 (Am – F – Dm – E), 오르골이 고를 음들
  const CHORDS = [[57, 60, 64, 69, 72, 76], [53, 57, 60, 65, 69, 72], [50, 53, 57, 62, 65, 69], [52, 56, 59, 64, 68, 71]];

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(ac.destination);
    // 간단한 잔향: 되먹임 딜레이 두 개
    wet = ac.createGain(); wet.gain.value = 0.35;
    for (const [time, fb] of [[0.31, 0.42], [0.47, 0.33]]) {
      const d = ac.createDelay(1), g = ac.createGain(), lp = ac.createBiquadFilter();
      d.delayTime.value = time; g.gain.value = fb; lp.frequency.value = 2400;
      wet.connect(d); d.connect(lp); lp.connect(g); g.connect(d); lp.connect(master);
    }
    musicGain = ac.createGain(); musicGain.gain.value = 0.5; musicGain.connect(master); musicGain.connect(wet);
    nextBeat = ac.currentTime + 0.3;
    timer = setInterval(schedule, 120);
  }
  function tone(freq, t, dur, type, vol, dest, attack = 0.005) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, freq, q, vol) {
    const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t);
  }
  // 배경음: 박자마다 오르골 음을 확률적으로 울리고, 마디마다 낮은 패드를 깐다
  function schedule() {
    if (!ac || ac.state !== 'running') return;
    while (nextBeat < ac.currentTime + 0.4) {
      const bar = Math.floor(beat / 8) % CHORDS.length, ch = CHORDS[bar], t = nextBeat;
      if (beat % 8 === 0) {
        for (const [m, det] of [[ch[0] - 12, -4], [ch[0] - 12, 4], [ch[2] - 12, 0]]) {
          const o = tone(hz(m), t, 3.9, 'triangle', 0.05, musicGain, 1.2);
          o.detune.value = det;
        }
      }
      if (beat % 2 === 0 ? Math.random() < 0.8 : Math.random() < 0.3) {
        const m = ch[Math.floor(Math.random() * ch.length)] + 12;
        tone(hz(m), t, 1.6, 'sine', 0.11, musicGain);
        tone(hz(m) * 2.76, t, 0.35, 'sine', 0.03, musicGain); // 오르골 빗살의 금속성 배음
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
    step: fx((t) => noise(t, 0.09, 180 + Math.random() * 90, 1.2, 0.35)),
    click: fx((t) => noise(t, 0.04, 1800, 2, 0.12)),
    pickup: fx((t) => { tone(880, t, 0.25, 'sine', 0.16, wet); tone(1318.5, t + 0.08, 0.4, 'sine', 0.16, wet); tone(880, t, 0.25, 'sine', 0.12, master); tone(1318.5, t + 0.08, 0.4, 'sine', 0.12, master); }),
    clue: fx((t) => { noise(t, 0.18, 3200, 0.8, 0.12); tone(659.3, t + 0.05, 0.5, 'triangle', 0.1, wet); }),
    unlock: fx((t) => { noise(t, 0.05, 2400, 3, 0.5); noise(t + 0.09, 0.14, 320, 1.5, 0.8); tone(110, t + 0.09, 0.25, 'sine', 0.25, master); }),
    smash: fx((t) => { noise(t, 0.5, 4200, 0.6, 0.55); noise(t, 0.25, 300, 0.8, 0.8); for (let i = 0; i < 6; i++) tone(2000 + Math.random() * 4000, t + 0.05 + i * 0.05, 0.25, 'sine', 0.05, wet); }),
    deny: fx((t) => { tone(196, t, 0.16, 'square', 0.07, master); tone(155.6, t + 0.14, 0.28, 'square', 0.07, master); }),
    power: fx((t) => { const o = tone(40, t, 2.2, 'sawtooth', 0.12, master, 0.6); o.frequency.exponentialRampToValueAtTime(120, t + 1.5); [523.3, 659.3, 784].forEach((f, i) => tone(f, t + 0.9 + i * 0.12, 0.9, 'sine', 0.12, wet)); }),
    win: fx((t) => [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => { tone(f, t + i * 0.16, 1.4, 'triangle', 0.16, wet); tone(f, t + i * 0.16, 0.8, 'sine', 0.12, master); })),
    lose: fx((t) => [392, 349.2, 311.1, 261.6].forEach((f, i) => tone(f, t + i * 0.3, 1.1, 'triangle', 0.16, wet))),
  };
})();
addEventListener('pointerdown', () => Snd.init(), { passive: true });
addEventListener('keydown', () => Snd.init());

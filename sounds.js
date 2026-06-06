/**
 * sounds.js — Web Audio API sound engine for AIM//LAB
 * All sounds are synthesised procedurally; no external files needed.
 */

const SoundEngine = (() => {
  let ctx = null;          // AudioContext (lazy-init on first interaction)
  let masterGain = null;
  let enabled = true;

  /** Lazily create the AudioContext the first time we need it. */
  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(ctx.destination);
  }

  /** Resume a suspended context (needed after user gesture). */
  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  /** Low-level helper: create and play an oscillator burst. */
  function tone({ freq = 440, type = 'sine', attack = 0.005, decay = 0.1,
                  gain = 0.4, detune = 0, when = 0 } = {}) {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g   = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.detune.value = detune;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.001, now + attack + decay);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + attack + decay + 0.01);
  }

  /** White-noise burst helper. */
  function noise({ duration = 0.05, gain = 0.2, when = 0 } = {}) {
    if (!enabled || !ctx) return;
    const bufLen  = ctx.sampleRate * duration;
    const buffer  = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data    = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
    const source  = ctx.createBufferSource();
    const g       = ctx.createGain();
    const filter  = ctx.createBiquadFilter();
    filter.type   = 'bandpass';
    filter.frequency.value = 2000;
    filter.Q.value = 0.8;
    source.buffer = buffer;
    const now = ctx.currentTime + when;
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    source.start(now);
    source.stop(now + duration);
  }

  /* ── Public sound events ─────────────────────────────────── */

  /** Satisfying pop when a target is hit. */
  function playHit(streak = 0) {
    init(); resume();
    // Base click
    tone({ freq: 880, type: 'square', attack: 0.002, decay: 0.06, gain: 0.3 });
    // Harmonic ring, pitch rises slightly with streak
    tone({ freq: 1320 + streak * 40, type: 'sine', attack: 0.005, decay: 0.12, gain: 0.2, when: 0.01 });
    noise({ duration: 0.04, gain: 0.15 });
  }

  /** Streak milestone fanfare. */
  function playStreak() {
    init(); resume();
    const notes = [880, 1100, 1320, 1760];
    notes.forEach((f, i) => tone({ freq: f, type: 'sine', attack: 0.005, decay: 0.1, gain: 0.25, when: i * 0.05 }));
  }

  /** Dull thud for a miss. */
  function playMiss() {
    init(); resume();
    tone({ freq: 180, type: 'sawtooth', attack: 0.005, decay: 0.15, gain: 0.25 });
    noise({ duration: 0.08, gain: 0.1 });
  }

  /** Target spawn blip. */
  function playSpawn() {
    init(); resume();
    tone({ freq: 520, type: 'sine', attack: 0.003, decay: 0.05, gain: 0.08 });
  }

  /** Target expired (ran out of time). */
  function playExpire() {
    init(); resume();
    tone({ freq: 300, type: 'triangle', attack: 0.003, decay: 0.12, gain: 0.15 });
  }

  /** UI click. */
  function playClick() {
    init(); resume();
    tone({ freq: 660, type: 'sine', attack: 0.002, decay: 0.04, gain: 0.2 });
  }

  /** Countdown timer warning beep. */
  function playBeep(freq = 440) {
    init(); resume();
    tone({ freq, type: 'square', attack: 0.002, decay: 0.08, gain: 0.15 });
  }

  /** Session end jingle. */
  function playEnd() {
    init(); resume();
    [440, 550, 660, 880].forEach((f, i) =>
      tone({ freq: f, type: 'sine', attack: 0.01, decay: 0.3, gain: 0.2, when: i * 0.12 })
    );
  }

  function setEnabled(val) { enabled = val; }
  function isEnabled()     { return enabled; }

  return { playHit, playStreak, playMiss, playSpawn, playExpire, playClick, playBeep, playEnd, setEnabled, isEnabled };
})();

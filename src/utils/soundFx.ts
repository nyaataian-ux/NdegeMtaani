let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

interface FlightEngineNodes {
  propOsc: OscillatorNode;
  subOsc: OscillatorNode;
  noiseSrc: AudioBufferSourceNode;
  engineFilter: BiquadFilterNode;
  windFilter: BiquadFilterNode;
  masterGain: GainNode;
}

let activeEngine: FlightEngineNodes | null = null;

function createWhiteNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function startFlightEngineSound(enabled: boolean): void {
  stopFlightEngineSound();
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(0.022, now + 0.35);
    masterGain.connect(ctx.destination);

    // Propeller / turbine drone oscillator pair
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.setValueAtTime(240, now);
    engineFilter.Q.setValueAtTime(1.4, now);
    engineFilter.connect(masterGain);

    const propOsc = ctx.createOscillator();
    propOsc.type = 'sawtooth';
    propOsc.frequency.setValueAtTime(58, now);
    const propGain = ctx.createGain();
    propGain.gain.setValueAtTime(0.45, now);
    propOsc.connect(propGain);
    propGain.connect(engineFilter);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(116, now);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.32, now);
    subOsc.connect(subGain);
    subGain.connect(engineFilter);

    // Aerodynamic wind rush noise layer
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createWhiteNoiseBuffer(ctx, 2);
    noiseSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(420, now);
    windFilter.Q.setValueAtTime(0.85, now);

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.28, now);

    noiseSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    propOsc.start(now);
    subOsc.start(now);
    noiseSrc.start(now);

    activeEngine = {
      propOsc,
      subOsc,
      noiseSrc,
      engineFilter,
      windFilter,
      masterGain,
    };
  } catch {
    activeEngine = null;
  }
}

export function updateFlightEngineSound(enabled: boolean, multiplier: number): void {
  if (!enabled) {
    stopFlightEngineSound();
    return;
  }
  if (!activeEngine) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const ratio = Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(15));
    const baseFreq = 58 + ratio * 74;
    activeEngine.propOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
    activeEngine.subOsc.frequency.setTargetAtTime(baseFreq * 2, now, 0.08);
    activeEngine.engineFilter.frequency.setTargetAtTime(240 + ratio * 680, now, 0.08);
    activeEngine.windFilter.frequency.setTargetAtTime(420 + ratio * 1100, now, 0.1);
  } catch {
    // Optional audio modulation
  }
}

export function stopFlightEngineSound(): void {
  const nodes = activeEngine;
  if (!nodes) return;
  activeEngine = null;
  const ctx = getAudioContext();

  try {
    if (ctx) {
      const now = ctx.currentTime;
      nodes.masterGain.gain.cancelScheduledValues(now);
      nodes.masterGain.gain.setTargetAtTime(0.0001, now, 0.04);
      setTimeout(() => {
        try {
          nodes.propOsc.stop();
          nodes.subOsc.stop();
          nodes.noiseSrc.stop();
          nodes.masterGain.disconnect();
        } catch {
          // Already stopped
        }
      }, 140);
    } else {
      nodes.propOsc.stop();
      nodes.subOsc.stop();
      nodes.noiseSrc.stop();
    }
  } catch {
    // Cleanup safely
  }
}

export function playTone(
  enabled: boolean,
  freq: number,
  durationSec = 0.09,
  type: OscillatorType = 'sine',
  volume = 0.04
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec);
  } catch {
    // Audio playback is strictly optional enhancement
  }
}

export function playWheelTick(enabled: boolean, speedRatio = 0.5): void {
  if (!enabled) return;
  const freq = 520 + Math.min(1, Math.max(0, speedRatio)) * 380;
  playTone(true, freq, 0.025, 'triangle', 0.028);
}

export function playBallPop(enabled: boolean, index: number): void {
  if (!enabled) return;
  const freqs = [440, 493.88, 554.37, 622.25, 698.46];
  playTone(true, freqs[index % freqs.length], 0.075, 'sine', 0.035);
}

export function playBallMatchDing(enabled: boolean, matchIndex: number): void {
  if (!enabled) return;
  const baseFreq = 659.25 + Math.min(4, Math.max(0, matchIndex)) * 110;
  playTone(true, baseFreq, 0.14, 'triangle', 0.05);
  setTimeout(() => playTone(true, baseFreq * 1.25, 0.16, 'sine', 0.04), 55);
}

export function playTakeoffWhoosh(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(85, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.36);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.36);

    gain.gain.setValueAtTime(0.028, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);

    // Subtle throttle rush noise burst
    const noise = ctx.createBufferSource();
    noise.buffer = createWhiteNoiseBuffer(ctx, 0.45);
    const nFilter = ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(600, now);
    nFilter.frequency.exponentialRampToValueAtTime(1800, now + 0.4);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.018, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.42);
  } catch {
    // Optional audio
  }
}

export function playMilestoneCue(enabled: boolean): void {
  if (!enabled) return;
  playTone(true, 880, 0.07, 'sine', 0.022);
}

export function playCrashBoom(enabled: boolean): void {
  stopFlightEngineSound();
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Sub impact drop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.38);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    // Filtered noise burst for realistic boom & debris crackle
    const noise = ctx.createBufferSource();
    noise.buffer = createWhiteNoiseBuffer(ctx, 0.5);
    const nFilter = ctx.createBiquadFilter();
    nFilter.type = 'lowpass';
    nFilter.frequency.setValueAtTime(980, now);
    nFilter.frequency.exponentialRampToValueAtTime(140, now + 0.45);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.055, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.46);
  } catch {
    // Optional audio
  }
}

export function playWinChime(enabled: boolean): void {
  stopFlightEngineSound();
  if (!enabled) return;
  playTone(true, 523.25, 0.1, 'triangle', 0.045);
  setTimeout(() => playTone(true, 659.25, 0.12, 'triangle', 0.045), 85);
  setTimeout(() => playTone(true, 783.99, 0.16, 'triangle', 0.04), 170);
}

export function playLossTone(enabled: boolean): void {
  if (!enabled) return;
  playTone(true, 220, 0.16, 'sine', 0.035);
}

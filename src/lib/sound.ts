// Board sounds, synthesized with the Web Audio API so there are no audio files to ship.
// move: short wooden click. capture: deeper thunk. check: two-note tone.
// good / bad: feedback for "your move first". Muting persists in localStorage.

export type SoundKind = "move" | "capture" | "check" | "castle" | "good" | "bad" | "tactic";

let ctx: AudioContext | null = null;
let muted: boolean | null = null;

export function isMuted(): boolean {
  if (muted === null) muted = typeof window !== "undefined" && window.localStorage.getItem("blindspot-muted") === "1";
  return muted;
}

export function setMuted(m: boolean) {
  muted = m;
  if (typeof window !== "undefined") window.localStorage.setItem("blindspot-muted", m ? "1" : "0");
}

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function noiseBurst(ac: AudioContext, at: number, dur: number, freq: number, q: number, gain: number) {
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(ac.destination);
  src.start(at);
}

function tone(ac: AudioContext, at: number, dur: number, f0: number, f1: number, gain: number, type: OscillatorType = "sine") {
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

export function playSound(kind: SoundKind) {
  if (isMuted()) return;
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + 0.005;
  switch (kind) {
    case "move":
      noiseBurst(ac, t, 0.045, 2200, 1.2, 0.9);
      tone(ac, t, 0.05, 900, 500, 0.12, "triangle");
      break;
    case "castle":
      noiseBurst(ac, t, 0.04, 2200, 1.2, 0.8);
      noiseBurst(ac, t + 0.09, 0.04, 2000, 1.2, 0.8);
      break;
    case "capture":
      noiseBurst(ac, t, 0.09, 700, 0.9, 1.4);
      tone(ac, t, 0.16, 180, 70, 0.45);
      break;
    case "check":
      noiseBurst(ac, t, 0.04, 2200, 1.2, 0.7);
      tone(ac, t + 0.02, 0.16, 880, 880, 0.12, "sine");
      tone(ac, t + 0.14, 0.22, 1175, 1175, 0.1, "sine");
      break;
    case "tactic":
      tone(ac, t, 0.25, 660, 990, 0.07, "triangle");
      break;
    case "good":
      tone(ac, t, 0.14, 660, 660, 0.12, "triangle");
      tone(ac, t + 0.11, 0.24, 990, 990, 0.12, "triangle");
      break;
    case "bad":
      tone(ac, t, 0.28, 300, 180, 0.14, "sawtooth");
      break;
  }
}

/** Pick the sound for a move from its SAN. */
export function soundForSan(san: string): SoundKind {
  if (san.includes("+") || san.includes("#")) return "check";
  if (san.includes("x")) return "capture";
  if (san.startsWith("O-O")) return "castle";
  return "move";
}

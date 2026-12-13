// Records the microphone as 16 kHz mono sound for speech to text, and turns it into a WAV file (16-bit
// PCM), the plain format whisper.cpp reads. Only while the user's recording runs; the microphone is let go
// the moment it stops. Nothing is saved: the WAV goes straight to LMZH's main process and is deleted there.
export type Recording = { stop: () => Promise<Uint8Array>; cancel: () => void };

const RATE = 16000;
const MAX_SECONDS = 15 * 60;

/** A WAV file (16-bit mono PCM) from float samples between -1 and 1. */
export function wavFrom(samples: Float32Array, rate = RATE): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); out.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Uint8Array(out.buffer);
}

/** Simple linear resampling (when the sound card would not record at 16 kHz). */
export function resample(input: Float32Array, from: number, to = RATE): Float32Array {
  if (from === to) return input;
  const n = Math.floor((input.length * to) / from);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * from) / to;
    const a = Math.floor(x);
    const b = Math.min(input.length - 1, a + 1);
    out[i] = input[a] + (input[b] - input[a]) * (x - a);
  }
  return out;
}

/** Starts recording: asks LMZH to allow the microphone for a moment, then opens it (sound only). */
export async function startRecording(onLevel?: (v: number) => void): Promise<Recording> {
  if (!(await window.lmzh.speech.arm())) throw new Error('Speech to text is not set up.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
  const ctx = new AudioContext({ sampleRate: RATE });
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessor needs no extra script file (which the window's security policy would have to allow).
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let total = 0;
  node.onaudioprocess = (e) => {
    const data = e.inputBuffer.getChannelData(0);
    if (total < MAX_SECONDS * ctx.sampleRate) { chunks.push(new Float32Array(data)); total += data.length; }
    if (onLevel) { let peak = 0; for (let i = 0; i < data.length; i += 16) peak = Math.max(peak, Math.abs(data[i])); onLevel(peak); }
    e.outputBuffer.getChannelData(0).fill(0); // nothing is played back
  };
  source.connect(node);
  node.connect(ctx.destination);
  const release = () => {
    try { node.disconnect(); source.disconnect(); } catch { /* already */ }
    for (const t of stream.getTracks()) t.stop(); // the microphone is let go at once
    ctx.close().catch(() => {});
  };
  return {
    stop: async () => {
      const rate = ctx.sampleRate;
      release();
      const all = new Float32Array(total);
      let at = 0;
      for (const c of chunks) { all.set(c, at); at += c.length; }
      return wavFrom(resample(all, rate));
    },
    cancel: release,
  };
}

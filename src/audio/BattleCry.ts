// The hero's shout in the player's own voice. One recording comes with the game. Another can
// be chosen in its place, which stays in this browser and never goes into a save. Should both
// be missing, the computer's Turkish voice stands in if it has any, and otherwise a horn.

export interface Clip {
  buffer: AudioBuffer;
  /** Where the voice starts and how long it runs, without the silence around it. */
  start: number;
  length: number;
  /** Evens out quiet and loud recordings. */
  boost: number;
}

const DB = 'poyraz-alp', STORE = 'voice', KEY = 'savulun-2';
const SHIPPED = 'assets/voice/savulun.mp3';
const LONGEST = 8;

function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode), ask = work(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(ask.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}

/** Cut the silence off both ends, so the shout lands with the jump. */
export function trim(buffer: AudioBuffer): Clip | null {
  const data = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  let peak = 0;
  for (const ch of data) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak < 0.002) return null;
  const heard = (i: number) => data.some((ch) => Math.abs(ch[i]) > peak * 0.06);
  let first = 0, last = buffer.length - 1;
  while (first < last && !heard(first)) first++;
  while (last > first && !heard(last)) last--;
  const start = Math.max(0, first / buffer.sampleRate - 0.03);
  const length = Math.min(LONGEST, last / buffer.sampleRate + 0.18 - start, buffer.duration - start);
  return { buffer, start, length, boost: Math.min(6, 0.95 / peak) };
}

class BattleCry {
  clip: Clip | null = null;
  /** File name of the player's own recording, if he has given one. */
  name: string | null = null;
  private readonly listeners = new Set<() => void>();
  private dialog: HTMLInputElement | null = null;

  constructor() {
    if (typeof indexedDB !== 'undefined' && typeof OfflineAudioContext !== 'undefined') void this.restore();
    // The list of voices arrives late. Ask early.
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private tell(): void {
    for (const f of this.listeners) f();
  }

  private async decode(data: ArrayBuffer): Promise<Clip | null> {
    try {
      return trim(await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data));
    } catch {
      return null;
    }
  }

  private async restore(): Promise<void> {
    try {
      const kept = await store<{ name: string; data: ArrayBuffer } | undefined>('readonly', (s) => s.get(KEY));
      if (kept) {
        this.clip = await this.decode(kept.data.slice(0));
        if (this.clip) this.name = kept.name;
      }
    } catch { /* private window: no storage, no recording */ }
    if (!this.clip) await this.useShipped();
    this.tell();
  }

  private async useShipped(): Promise<void> {
    try {
      const reply = await fetch(SHIPPED);
      // A missing file comes back as the game's own page.
      if (reply.ok && /audio|octet/.test(reply.headers.get('content-type') ?? '')) this.clip = await this.decode(await reply.arrayBuffer());
    } catch { /* offline or not there */ }
  }

  /** Take a recording and keep it. Returns what to tell the player if it will not do. */
  async use(file: File): Promise<string | null> {
    const data = await file.arrayBuffer();
    const clip = await this.decode(data.slice(0));
    if (!clip) return 'That file has no sound this browser can play. Try an MP3 or WAV.';
    this.clip = clip;
    this.name = file.name;
    this.tell();
    try {
      await store('readwrite', (s) => s.put({ name: file.name, data }, KEY));
    } catch {
      return 'Works now, but this browser would not keep it for next time.';
    }
    return null;
  }

  async forget(): Promise<void> {
    this.clip = null;
    this.name = null;
    try { await store('readwrite', (s) => s.delete(KEY)); } catch { /* nothing was kept */ }
    await this.useShipped();
    this.tell();
  }

  /** Open the file dialog. Must be called from a click or a key press. */
  pick(done: (problem: string | null) => void): void {
    if (!this.dialog) {
      this.dialog = document.createElement('input');
      this.dialog.type = 'file';
      this.dialog.accept = 'audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus';
      this.dialog.style.display = 'none';
      document.body.appendChild(this.dialog);
    }
    const input = this.dialog;
    input.value = '';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void this.use(file).then(done);
    };
    input.click();
  }

  /** The stand-in voice. False when the computer speaks no Turkish. */
  speak(volume: number): boolean {
    if (typeof speechSynthesis === 'undefined') return false;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('tr'));
    if (!voice) return false;
    const words = new SpeechSynthesisUtterance('Savulun!');
    words.voice = voice;
    words.lang = voice.lang;
    words.rate = 1.1;
    words.pitch = 0.7;
    words.volume = Math.max(0, Math.min(1, volume));
    speechSynthesis.cancel();
    speechSynthesis.speak(words);
    return true;
  }
}

export const battleCry = new BattleCry();

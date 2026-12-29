// The scanner's sounds, made on the spot so there is nothing to download.
//   done:  one bright note, the card is in and the next one can go down
//   foil:  the same with a higher one after it, when the card is a foil
//   again: two quick notes, the same card twice in a row, or one that was hard to read
//   miss:  one low note, a card is there but can't be read
//   some, big: worth $1 or more, $10 or more (a setting; it comes a moment later, once the price is known)
export type Sound = "done" | "foil" | "again" | "miss" | "some" | "big";
const NOTES: Record<Sound, [hz: number, at: number, length: number][]> = {
  done: [[1318.5, 0, 0.22]],
  foil: [[1318.5, 0, 0.12], [2637, 0.09, 0.26]],
  again: [[987.8, 0, 0.12], [1568, 0.11, 0.24]],
  miss: [[220, 0, 0.3]],
  some: [[2093, 0, 0.1], [2093, 0.1, 0.16]],
  big: [[1046.5, 0, 0.12], [1318.5, 0.09, 0.12], [1568, 0.18, 0.12], [2093, 0.27, 0.4]],
};
let audio: AudioContext | null = null;

/** Call from a tap: browsers only allow sound after one */
export function wakeSounds() { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* no sound here */ } }

export function play(sound: Sound) {
  if (!audio || audio.state !== "running") return;
  for (const [hz, at, length] of NOTES[sound]) {
    const t = audio.currentTime + at, tone = audio.createOscillator(), volume = audio.createGain();
    tone.type = "triangle"; tone.frequency.value = hz;
    volume.gain.setValueAtTime(0.0001, t);
    volume.gain.exponentialRampToValueAtTime(0.5, t + 0.008);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + length);
    tone.connect(volume).connect(audio.destination);
    tone.start(t); tone.stop(t + length + 0.02);
  }
}

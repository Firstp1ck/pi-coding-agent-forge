// Calibrated on stored Qwen 4 runs: three copies are a loop, two can be a deliberate second look.
const SHINGLE = 12;
const WINDOW = 400;
const COPIES_BEFORE = 2;
const SHARE = 0.8;
// Bounds text without spaces, such as a run of zeros, which would otherwise never end a word.
const MAX_WORD = 40;
// Chinese and Japanese text has no spaces, so each character counts as a word.
const WORD_START = /\s+|(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])/u;

/** Finds text that repeats itself while it streams in. Use one detector per reasoning or text block. */
export class LoopDetector {
  private seen = new Map<string, number>();
  private words: string[] = [];
  private recent: boolean[] = [];
  private repeated = 0;
  private partial = "";

  /** Adds streamed text. Returns true once most of the last words are at least the third copy. */
  push(delta: string): boolean {
    const pieces = (this.partial + delta).split(WORD_START);
    let looping = false;
    pieces.forEach((piece, index) => {
      while (piece.length > MAX_WORD) {
        looping = this.add(piece.slice(0, MAX_WORD)) || looping;
        piece = piece.slice(MAX_WORD);
      }
      if (index === pieces.length - 1) {
        this.partial = piece;
        return;
      }
      const word = piece.replace(/[^\p{L}\p{N}]/gu, "");
      if (word) looping = this.add(word) || looping;
    });
    return looping;
  }

  private add(word: string): boolean {
    this.words.push(word.toLowerCase());
    if (this.words.length < SHINGLE) return false;
    const key = this.words.join(" ");
    this.words.shift();
    const copies = this.seen.get(key) ?? 0;
    this.seen.set(key, copies + 1);
    const isCopy = copies >= COPIES_BEFORE;
    this.recent.push(isCopy);
    if (isCopy) this.repeated++;
    if (this.recent.length > WINDOW && this.recent.shift()) this.repeated--;
    return this.recent.length >= WINDOW && this.repeated >= WINDOW * SHARE;
  }
}

/** The text without repeated lines, cut to its last `limit` characters. */
export function withoutRepeats(text: string, limit = 6000): string {
  const seen = new Set<string>();
  const lines = text.split("\n").filter((line) => {
    const key = line.trim().toLowerCase();
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const kept = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return kept.length > limit ? `[…]${kept.slice(-limit)}` : kept;
}

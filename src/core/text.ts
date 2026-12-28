// Turning verse text into words for the review modes.

export interface Word {
  index: number;
  /** As displayed, including attached punctuation: "world," */
  raw: string;
  /** Lower-case letters/digits only: "world" */
  key: string;
  /** First letter/digit, lower-case: "w" */
  first: string;
  /** No space after this word: it ends in a dash that runs straight into the next word ("life—and", v1.87.3). */
  tight?: true;
}

const strip = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

export const normalizeWord = strip;

const HAS_WORD = /[\p{L}\p{N}]/u;

/**
 * Cut a piece of text at every dash that joins two words with no space ("life—and", "said–but", "life--and"): an em dash, an en
 * dash or a double hyphen, with letters or digits on both sides (v1.87.3, owner-requested: "if a verse ever has an em dash between
 * two words make sure it is treated as separate words"). The dash stays on the first word ("life—" and "and"). A single hyphen
 * ("well-being") is part of the word. No lookbehind, so older iPhones can read it.
 */
function splitAtDashes(part: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < part.length; i++) {
    const c = part[i];
    let len = 0;
    if (c === '—' || c === '–') len = 1;
    else if (c === '-' && part[i + 1] === '-') len = 2;
    if (!len) continue;
    while (part[i + len] === '—' || part[i + len] === '–' || part[i + len] === '-') len++; // a run of dashes is one break
    const end = i + len;
    if (HAS_WORD.test(part.slice(start, i)) && HAS_WORD.test(part.slice(end))) {
      out.push(part.slice(start, end));
      start = end;
    }
    i = end - 1;
  }
  out.push(part.slice(start));
  return out;
}

/**
 * Split on whitespace, and at a dash that joins two words (`splitAtDashes`, marked `tight` so it is shown without a space); pieces
 * with no letters/digits (a lone dash, quote…) attach to the previous word.
 */
export function tokenize(text: string): Word[] {
  const words: Word[] = [];
  for (const spaced of text.trim().split(/\s+/)) {
    if (!spaced) continue;
    const pieces = splitAtDashes(spaced);
    pieces.forEach((part, n) => {
      const key = strip(part);
      if (!key) {
        if (words.length) words[words.length - 1].raw += ' ' + part;
        return;
      }
      const w: Word = { index: words.length, raw: part, key, first: key[0] };
      if (n < pieces.length - 1) w.tight = true;
      words.push(w);
    });
  }
  return words;
}

/** What goes after a word when the verse is shown: a space, or nothing when a dash joins it to the next word. */
export const gapAfter = (w: Pick<Word, 'tight'>) => (w.tight ? '' : ' ');

/** The words put back together as the verse reads ("life—and", not "life— and"). */
export function joinWords(words: readonly Pick<Word, 'raw' | 'tight'>[]): string {
  return words.map((w, i) => w.raw + (i < words.length - 1 ? gapAfter(w) : '')).join('');
}

/** Does the typed character match the first letter of the word? (ignores case/accents/punctuation) */
export function matchesFirstLetter(word: Word, typed: string): boolean {
  const t = strip(typed);
  return t.length > 0 && t[0] === word.first;
}

/** Clean text from a lookup API: strip tags, entities, verse numbers/footnote markers, extra spaces. */
export function cleanVerseText(input: string): string {
  return input
    .replace(/<S>.*?<\/S>/gi, '') // Strong's numbers
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#8217;/g, '’')
    .replace(/\[\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type RevealStep = 'word' | 'phrase';

/**
 * How a verse is uncovered by tapping: one word at a time, or by phrase (a group ends after
 * punctuation such as , ; : . ? ! or after 6 words). Returns the word count of each group.
 */
export function revealGroups(words: Word[], step: RevealStep): number[] {
  if (step === 'word') return words.map(() => 1);
  const groups: number[] = [];
  let n = 0;
  for (const w of words) {
    n++;
    if (/[,;:.!?…—–)”"'’]$/.test(w.raw.trim()) || n >= 6) {
      groups.push(n);
      n = 0;
    }
  }
  if (n) groups.push(n);
  return groups;
}

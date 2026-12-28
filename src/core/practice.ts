// How a practice is ordered. Beside the verse itself, a practice can ask for the topic and the citation (the reference),
// before the verse, after it, or both: the Navigators' Topical Memory System says "topic, reference, verse, reference"
// (a sandwich). This is only the order of questions; counting mistakes and the other rules are unchanged.
import { joinWords, tokenize } from './text.ts';
import type { Verse } from './types.ts';

export type PracticePart = 'topic' | 'citation';

export interface PracticeOrder {
  /** Asked before the verse, in this order. Each at most once. */
  before: PracticePart[];
  /** Asked after the verse. Always citation first, then topic. */
  after: PracticePart[];
}

/** What the app has always done: the citation, then the topic, after the verse. */
export const CLASSIC_ORDER: PracticeOrder = { before: [], after: ['citation', 'topic'] };

export interface PracticePreset {
  id: string;
  label: string;
  hint: string;
  order: PracticeOrder;
}

/** The quick choices in Settings. The Sandwich preset (topic, citation, verse, citation) was removed in v1.87.3 at the owner's request;
 * that order can still be set with the switches, and a saved one is kept. */
export const PRESETS: PracticePreset[] = [
  { id: 'classic', label: 'Classic', hint: 'Verse, then citation, then topic', order: CLASSIC_ORDER },
  { id: 'citation-first', label: 'Citation first', hint: 'Citation, then verse', order: { before: ['citation'], after: [] } },
  { id: 'verse-only', label: 'Verse only', hint: 'No questions beyond the verse', order: { before: [], after: [] } },
];

const isPart = (x: unknown): x is PracticePart => x === 'topic' || x === 'citation';

/** Anything saved (or garbage) becomes a valid order: known parts only, each once before, citation then topic after. */
export function normalizeOrder(raw: unknown): PracticeOrder {
  const o = (raw ?? {}) as { before?: unknown; after?: unknown };
  if (!Array.isArray(o.before) || !Array.isArray(o.after)) return { before: [...CLASSIC_ORDER.before], after: [...CLASSIC_ORDER.after] };
  const before: PracticePart[] = [];
  for (const p of o.before) if (isPart(p) && !before.includes(p)) before.push(p);
  const rawAfter: unknown[] = o.after;
  const after: PracticePart[] = (['citation', 'topic'] as const).filter((p) => rawAfter.includes(p));
  return { before, after };
}

/** The order for one verse: a topic is only asked when the verse has one. */
export function planFor(order: unknown, verse: Pick<Verse, 'topic'>): PracticeOrder {
  const o = normalizeOrder(order);
  const keep = (p: PracticePart) => p !== 'topic' || !!verse.topic;
  return { before: o.before.filter(keep), after: o.after.filter(keep) };
}

/** The whole sequence for a preview: ['topic', 'citation', 'verse', 'citation']. */
export function sequenceOf(order: PracticeOrder): Array<PracticePart | 'verse'> {
  return [...order.before, 'verse', ...order.after];
}

export const PART_LABELS: Record<PracticePart | 'verse', string> = { topic: 'Topic', citation: 'Citation', verse: 'Verse' };

/** "Topic → Citation → Verse → Citation" */
export function describeOrder(order: PracticeOrder): string {
  return sequenceOf(order).map((p) => PART_LABELS[p]).join(' → ');
}

/** The preset that matches this order exactly, if any. */
export function presetOf(order: PracticeOrder): PracticePreset | undefined {
  const o = normalizeOrder(order);
  return PRESETS.find((p) => JSON.stringify(p.order) === JSON.stringify(o));
}

export type CueKind = 'citation' | 'topic' | 'words';

/**
 * What to show above the first question asked before the verse, so you know which verse is meant: the other one of the pair
 * (ask for the topic and you see the citation; ask for the citation and you see the topic), or the first few words of the verse
 * when it has no topic. Null when nothing is asked before the verse.
 */
export function cueFor(before: PracticePart[], verse: Pick<Verse, 'topic'>): CueKind | null {
  if (!before.length) return null;
  if (before[0] === 'topic') return 'citation';
  return verse.topic ? 'topic' : 'words';
}

/** The first few words, the cue for a verse with no topic ("For God so loved the…"). */
export function firstWords(text: string, n = 5): string {
  const words = tokenize(text); // "life—and" is two words (v1.87.3)
  return words.length <= n ? joinWords(words) : `${joinWords(words.slice(0, n))}…`;
}

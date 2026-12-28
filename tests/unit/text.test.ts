import { describe, expect, it } from 'vitest';
import { gapAfter, joinWords, tokenize } from '../../src/core/text.ts';
import { tokenizeSpeech } from '../../src/core/speech.ts';
import { firstWords } from '../../src/core/practice.ts';
import { planks } from '../../src/core/games.ts';

import { revealGroups } from '../../src/core/text.ts';

describe('revealGroups (tap-to-reveal flashcards)', () => {
  const words = tokenize('For God so loved the world, that he gave his one and only Son, that whoever believes in him shall not perish');
  it('word mode is one group per word', () => {
    expect(revealGroups(words, 'word')).toEqual(words.map(() => 1));
  });
  it('phrase mode ends groups at punctuation or after 6 words, and covers every word exactly once', () => {
    const g = revealGroups(words, 'phrase');
    expect(g.reduce((a, b) => a + b, 0)).toBe(words.length);
    expect(g[0]).toBe(6); // "For God so loved the world,"
    expect(Math.max(...g)).toBeLessThanOrEqual(6);
    expect(g.every((n) => n >= 1)).toBe(true);
  });
  it('handles empty text', () => {
    expect(revealGroups([], 'phrase')).toEqual([]);
  });
});

describe('a dash joining two words makes them two words (v1.87.3)', () => {
  it('splits at an em dash, an en dash or a double hyphen between letters, keeping the dash on the first word', () => {
    const w = tokenize('to give life—and life to the full. He said–but then. So--then');
    expect(w.map((x) => x.key)).toEqual(['to', 'give', 'life', 'and', 'life', 'to', 'the', 'full', 'he', 'said', 'but', 'then', 'so', 'then']);
    expect(w[2].raw).toBe('life—');
    expect(w[2].tight).toBe(true);
    expect(w[3].tight).toBeUndefined();
    expect(w[3].first).toBe('a');
  });

  it('leaves single hyphens, spaced dashes and dashes at the ends alone', () => {
    expect(tokenize('well-being and peace').map((x) => x.key)).toEqual(['wellbeing', 'and', 'peace']);
    expect(tokenize('life — and').map((x) => x.raw)).toEqual(['life —', 'and']); // a lone dash still joins the word before
    expect(tokenize('—and then life—').map((x) => x.raw)).toEqual(['—and', 'then', 'life—']);
    expect(tokenize('life—“Come”').map((x) => x.key)).toEqual(['life', 'come']);
  });

  it('puts the verse back together without a space after the joining dash', () => {
    const text = 'I came that they may have life—and have it to the full.';
    expect(joinWords(tokenize(text))).toBe(text);
    expect(gapAfter({ tight: true })).toBe('');
    expect(gapAfter({})).toBe(' ');
  });

  it('Speak it hears "life and" as both words, and the cue and the Bridge planks keep the dash tight', () => {
    expect(tokenizeSpeech('life—and life')).toEqual(['life', 'and', 'life']);
    expect(firstWords('I came that they may have life—and have it', 7)).toBe('I came that they may have life—…');
    const p = planks('have life—and have it', 1);
    expect(p.map((x) => x.text)).toEqual(['have', 'life—', 'and', 'have', 'it']);
    expect(p[1].tight).toBe(true);
    expect(planks('have life—and have it', 2).map((x) => x.text)).toEqual(['have life—', 'and have it']); // a lone last word joins the plank before
  });
});

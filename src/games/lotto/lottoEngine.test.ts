import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOTTO_REWARD_TABLE,
  evaluateLottoRound,
  generateUniqueLottoNumbers,
  validateLottoSelection,
} from './lottoEngine';

describe('lottoEngine', () => {
  it('validates exactly 5 unique integers between 1 and 30', () => {
    expect(validateLottoSelection([1, 5, 12, 20, 30]).valid).toBe(true);
    expect(validateLottoSelection([1, 5, 12, 20]).valid).toBe(false);
    expect(validateLottoSelection([1, 5, 12, 20, 25, 30]).valid).toBe(false);
    expect(validateLottoSelection([1, 5, 12, 12, 30]).valid).toBe(false);
    expect(validateLottoSelection([0, 5, 12, 20, 30]).valid).toBe(false);
    expect(validateLottoSelection([1, 5, 12, 20, 31]).valid).toBe(false);
    expect(validateLottoSelection([1.5, 5, 12, 20, 30]).valid).toBe(false);
  });

  it('always generates 5 unique sorted numbers in [1, 30]', () => {
    for (let i = 0; i < 20; i++) {
      const draw = generateUniqueLottoNumbers();
      expect(draw).toHaveLength(5);
      expect(new Set(draw).size).toBe(5);
      for (const n of draw) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(30);
      }
    }
  });

  it('evaluates matches and applies the configured demo reward table accurately', () => {
    // Deterministic draw with randomFn=0 -> Fisher-Yates moves i=29..1 swapping with index 0
    // Rather than guessing shuffle order, let's verify draw invariants and match calculation
    const res = evaluateLottoRound(
      [3, 8, 14, 21, 27],
      0,
      10_000,
      DEFAULT_LOTTO_REWARD_TABLE
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const expectedMatches = res.outcome.selectedNumbers.filter((n) =>
      res.outcome.drawNumbers.includes(n)
    );
    expect(res.outcome.matchedNumbers).toEqual(expectedMatches);
    expect(res.outcome.matchCount).toBe(expectedMatches.length);
    expect(res.outcome.demoReturn).toBe(
      DEFAULT_LOTTO_REWARD_TABLE[res.outcome.matchCount]
    );
  });

  it('blocks entry if configured entry cost exceeds balance', () => {
    const res = evaluateLottoRound(
      [1, 2, 3, 4, 5],
      500,
      100,
      DEFAULT_LOTTO_REWARD_TABLE
    );
    expect(res.ok).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  calculateWheelReturn,
  createSpinOutcome,
  DEFAULT_WHEEL_SEGMENTS,
  validateWheelSegments,
} from './wheelEngine';

describe('wheelEngine', () => {
  it('calculates floored demo returns accurately', () => {
    expect(calculateWheelReturn(105, 0.5)).toBe(52);
    expect(calculateWheelReturn(100, 1.5)).toBe(150);
    expect(calculateWheelReturn(100, 0)).toBe(0);
    expect(calculateWheelReturn(250, 10)).toBe(2500);
  });

  it('picks the expected segment deterministically and computes net change', () => {
    // 8 segments -> 0.99 selects index 7 (10x)
    const res = createSpinOutcome(100, 1000, DEFAULT_WHEEL_SEGMENTS, () => 0.99);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.outcome.segmentIndex).toBe(7);
    expect(res.outcome.segment.multiplier).toBe(10);
    expect(res.outcome.demoReturn).toBe(1000);
    expect(res.outcome.netChange).toBe(900);
  });

  it('rejects stake exceeding current demo balance', () => {
    const res = createSpinOutcome(500, 200, DEFAULT_WHEEL_SEGMENTS, () => 0.5);
    expect(res.ok).toBe(false);
  });

  it('rejects invalid wheel segment configurations', () => {
    expect(validateWheelSegments([]).valid).toBe(false);
    expect(
      validateWheelSegments([
        { id: '1', label: 'A', multiplier: -1, color: '#000' },
        { id: '2', label: 'B', multiplier: 2, color: '#111' },
      ]).valid
    ).toBe(false);
  });
});

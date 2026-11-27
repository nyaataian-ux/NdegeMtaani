import { describe, expect, it } from 'vitest';
import {
  createCrashRound,
  elapsedMsForMultiplier,
  evaluateCrashTick,
  generateCrashPoint,
  multiplierAtElapsedMs,
  settleManualCashOut,
  validateAutoCashOut,
} from './crashEngine';

describe('crashEngine', () => {
  it('generates crash points >= 1.00 before animation begins', () => {
    expect(generateCrashPoint(() => 0.01)).toBe(1.0);
    expect(generateCrashPoint(() => 0.5)).toBeGreaterThanOrEqual(1.01);
    expect(generateCrashPoint(() => 0.9999)).toBeLessThanOrEqual(50);
  });

  it('increases multiplier monotonically as elapsed time increases', () => {
    let prev = multiplierAtElapsedMs(0);
    expect(prev).toBe(1.0);
    for (let ms = 250; ms <= 20000; ms += 250) {
      const next = multiplierAtElapsedMs(ms);
      expect(next).toBeGreaterThanOrEqual(prev);
      prev = next;
    }
  });

  it('validates auto cash-out thresholds', () => {
    expect(validateAutoCashOut(null).valid).toBe(true);
    expect(validateAutoCashOut(1.0).valid).toBe(false);
    expect(validateAutoCashOut(1.01).valid).toBe(true);
    expect(validateAutoCashOut(150).valid).toBe(false);
  });

  it('settles manual cash-out once and blocks double cash-out', () => {
    const created = createCrashRound(100, 1000, null, 0, () => 0.8); // high crash point
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.round.crashPoint).toBeGreaterThan(2);
    const msAt2x = elapsedMsForMultiplier(2.0);
    const cashout = settleManualCashOut(created.round, msAt2x);
    expect(cashout.ok).toBe(true);
    if (!cashout.ok) return;

    expect(cashout.round.status).toBe('CASHED_OUT');
    expect(cashout.round.settled).toBe(true);
    expect(cashout.round.demoReturn).toBeGreaterThanOrEqual(200);

    // Second cash-out blocked
    const dup = settleManualCashOut(cashout.round, msAt2x + 500);
    expect(dup.ok).toBe(false);
  });

  it('triggers auto cash-out only if reached before crash point, otherwise crashes', () => {
    // Low crash point: random 0.01 -> 1.00x
    const crashFirst = createCrashRound(100, 1000, 2.0, 0, () => 0.01);
    expect(crashFirst.ok).toBe(true);
    if (!crashFirst.ok) return;

    const tickCrash = evaluateCrashTick(crashFirst.round, 100);
    expect(tickCrash.round.status).toBe('CRASHED');
    expect(tickCrash.round.demoReturn).toBe(0);

    // Cannot cash out after crash
    const postCrashCashout = settleManualCashOut(tickCrash.round, 100);
    expect(postCrashCashout.ok).toBe(false);

    // High crash point: random 0.85 -> ~6.46x, auto cash-out at 2.0x
    const autoWin = createCrashRound(100, 1000, 2.0, 0, () => 0.85);
    expect(autoWin.ok).toBe(true);
    if (!autoWin.ok) return;

    const msAt25x = elapsedMsForMultiplier(2.5);
    const tickAuto = evaluateCrashTick(autoWin.round, msAt25x);
    expect(tickAuto.round.status).toBe('CASHED_OUT');
    expect(tickAuto.round.cashoutMultiplier).toBe(2.0);
    expect(tickAuto.round.demoReturn).toBe(200);
  });
});

import { createUniqueId, secureRandomFloat, type RandomFloatFn } from '../../utils/random.ts';
import { validateStake } from '../../wallet/demoWallet.ts';

export const MIN_AUTO_CASHOUT = 1.01;
export const MAX_AUTO_CASHOUT = 100;
export const MAX_DEMO_CRASH_POINT = 50;
const GROWTH_RATE_PER_MS = 0.000065;

export type CrashRoundStatus = 'IDLE' | 'RUNNING' | 'CASHED_OUT' | 'CRASHED';

export interface CrashRound {
  roundId: string;
  stake: number;
  crashPoint: number;
  autoCashOut: number | null;
  status: CrashRoundStatus;
  settled: boolean;
  cashoutMultiplier: number | null;
  demoReturn: number;
  netChange: number;
  startedAtMs: number;
  settledAtIso: string | null;
}

export function validateAutoCashOut(
  threshold: number | null
): { valid: boolean; error?: string } {
  if (threshold === null) {
    return { valid: true };
  }
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    return { valid: false, error: 'Auto cash-out must be a valid multiplier.' };
  }
  if (threshold < MIN_AUTO_CASHOUT || threshold > MAX_AUTO_CASHOUT) {
    return {
      valid: false,
      error: `Auto cash-out must be between ${MIN_AUTO_CASHOUT}× and ${MAX_AUTO_CASHOUT}×.`,
    };
  }
  return { valid: true };
}

/**
 * Generates a simulated crash point >= 1.00 before the round animation begins.
 */
export function generateCrashPoint(randomFn?: RandomFloatFn): number {
  const u = secureRandomFloat(randomFn);
  // 3% simulated instant crash at 1.00x
  if (u < 0.03) {
    return 1.0;
  }
  const raw = 0.97 / Math.max(0.019, 1 - u);
  const clamped = Math.min(MAX_DEMO_CRASH_POINT, Math.max(1.01, raw));
  return Math.floor(clamped * 100) / 100;
}

/**
 * Strictly monotonic non-decreasing multiplier growth curve based on elapsed ms.
 */
export function multiplierAtElapsedMs(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return 1.0;
  }
  const raw = Math.exp(GROWTH_RATE_PER_MS * elapsedMs);
  return Math.max(1.0, Math.floor(raw * 100) / 100);
}

export function elapsedMsForMultiplier(multiplier: number): number {
  if (!Number.isFinite(multiplier) || multiplier <= 1.0) {
    return 0;
  }
  return Math.ceil(Math.log(multiplier) / GROWTH_RATE_PER_MS);
}

export function calculateCrashReturn(stake: number, multiplier: number): number {
  return Math.floor(stake * multiplier);
}

export function createCrashRound(
  stake: number,
  balance: number,
  autoCashOut: number | null,
  startedAtMs: number = Date.now(),
  randomFn?: RandomFloatFn
): { ok: true; round: CrashRound } | { ok: false; error: string } {
  const stakeValidation = validateStake(stake, balance, false);
  if (!stakeValidation.valid) {
    return { ok: false, error: stakeValidation.error ?? 'Invalid stake.' };
  }

  const autoValidation = validateAutoCashOut(autoCashOut);
  if (!autoValidation.valid) {
    return { ok: false, error: autoValidation.error ?? 'Invalid auto cash-out.' };
  }

  const normalizedAuto =
    autoCashOut !== null ? Math.floor(autoCashOut * 100) / 100 : null;
  const crashPoint = generateCrashPoint(randomFn);

  return {
    ok: true,
    round: {
      roundId: createUniqueId('crash'),
      stake,
      crashPoint,
      autoCashOut: normalizedAuto,
      status: 'RUNNING',
      settled: false,
      cashoutMultiplier: null,
      demoReturn: 0,
      netChange: -stake,
      startedAtMs,
      settledAtIso: null,
    },
  };
}

/**
 * Evaluates a running Crash round at a given elapsed time.
 * Enforces mutual exclusivity between auto cash-out and crash settlement.
 */
export function evaluateCrashTick(
  round: CrashRound,
  elapsedMs: number
): { round: CrashRound; currentMultiplier: number; justSettled: boolean } {
  if (round.status !== 'RUNNING' || round.settled) {
    const displayMult =
      round.status === 'CASHED_OUT' && round.cashoutMultiplier !== null
        ? round.cashoutMultiplier
        : round.crashPoint;
    return { round, currentMultiplier: displayMult, justSettled: false };
  }

  const currentMultiplier = multiplierAtElapsedMs(elapsedMs);

  // Auto cash-out wins only if threshold is strictly below the crash point
  if (
    round.autoCashOut !== null &&
    round.autoCashOut < round.crashPoint &&
    currentMultiplier >= round.autoCashOut
  ) {
    const demoReturn = calculateCrashReturn(round.stake, round.autoCashOut);
    const settledRound: CrashRound = {
      ...round,
      status: 'CASHED_OUT',
      settled: true,
      cashoutMultiplier: round.autoCashOut,
      demoReturn,
      netChange: demoReturn - round.stake,
      settledAtIso: new Date().toISOString(),
    };
    return {
      round: settledRound,
      currentMultiplier: round.autoCashOut,
      justSettled: true,
    };
  }

  if (currentMultiplier >= round.crashPoint) {
    const settledRound: CrashRound = {
      ...round,
      status: 'CRASHED',
      settled: true,
      cashoutMultiplier: null,
      demoReturn: 0,
      netChange: -round.stake,
      settledAtIso: new Date().toISOString(),
    };
    return {
      round: settledRound,
      currentMultiplier: round.crashPoint,
      justSettled: true,
    };
  }

  return { round, currentMultiplier, justSettled: false };
}

/**
 * Attempts a manual cash-out during an active round.
 * Rejects if already settled; settles as CRASHED if crash point has already been reached.
 */
export function settleManualCashOut(
  round: CrashRound,
  elapsedMs: number
): { ok: true; round: CrashRound } | { ok: false; error: string } {
  if (round.status !== 'RUNNING' || round.settled) {
    return { ok: false, error: 'Cash-out is only available during an active round.' };
  }

  const currentMultiplier = multiplierAtElapsedMs(elapsedMs);

  // Check if auto cash-out already triggered or crash occurred at this exact instant
  if (currentMultiplier >= round.crashPoint) {
    const crashedRound: CrashRound = {
      ...round,
      status: 'CRASHED',
      settled: true,
      cashoutMultiplier: null,
      demoReturn: 0,
      netChange: -round.stake,
      settledAtIso: new Date().toISOString(),
    };
    return { ok: true, round: crashedRound };
  }

  const cashoutMult = Math.max(1.0, Math.floor(currentMultiplier * 100) / 100);
  const demoReturn = calculateCrashReturn(round.stake, cashoutMult);
  const settledRound: CrashRound = {
    ...round,
    status: 'CASHED_OUT',
    settled: true,
    cashoutMultiplier: cashoutMult,
    demoReturn,
    netChange: demoReturn - round.stake,
    settledAtIso: new Date().toISOString(),
  };

  return { ok: true, round: settledRound };
}

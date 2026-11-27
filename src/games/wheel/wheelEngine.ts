import type { WheelSegment } from '../../types/index.ts';
import { createUniqueId, secureRandomFloat, type RandomFloatFn } from '../../utils/random.ts';
import { validateStake } from '../../wallet/demoWallet.ts';

export const DEFAULT_WHEEL_SEGMENTS: WheelSegment[] = [
  { id: 'seg-0', label: '0×', multiplier: 0, color: '#1F2937' },
  { id: 'seg-05', label: '0.5×', multiplier: 0.5, color: '#991B1B' },
  { id: 'seg-1', label: '1×', multiplier: 1, color: '#0F766E' },
  { id: 'seg-15', label: '1.5×', multiplier: 1.5, color: '#1E3A8A' },
  { id: 'seg-2', label: '2×', multiplier: 2, color: '#0E8F52' },
  { id: 'seg-3', label: '3×', multiplier: 3, color: '#6D28D9' },
  { id: 'seg-5', label: '5×', multiplier: 5, color: '#B45309' },
  { id: 'seg-10', label: '10×', multiplier: 10, color: '#D97706' },
];

export interface SpinRoundOutcome {
  roundId: string;
  stake: number;
  segmentIndex: number;
  segment: WheelSegment;
  demoReturn: number;
  netChange: number;
  timestamp: string;
}

export function validateWheelSegments(segments: WheelSegment[]): {
  valid: boolean;
  error?: string;
} {
  if (!Array.isArray(segments) || segments.length < 2 || segments.length > 16) {
    return { valid: false, error: 'Wheel must have between 2 and 16 segments.' };
  }
  for (const seg of segments) {
    if (!seg.label || seg.label.trim().length === 0) {
      return { valid: false, error: 'Every wheel segment must have a label.' };
    }
    if (
      typeof seg.multiplier !== 'number' ||
      !Number.isFinite(seg.multiplier) ||
      seg.multiplier < 0 ||
      seg.multiplier > 100
    ) {
      return {
        valid: false,
        error: `Segment "${seg.label}" has an invalid multiplier (must be 0 to 100).`,
      };
    }
  }
  return { valid: true };
}

export function calculateWheelReturn(stake: number, multiplier: number): number {
  return Math.floor(stake * multiplier);
}

export function createSpinOutcome(
  stake: number,
  balance: number,
  segments: WheelSegment[] = DEFAULT_WHEEL_SEGMENTS,
  randomFn?: RandomFloatFn
): { ok: true; outcome: SpinRoundOutcome } | { ok: false; error: string } {
  const segValidation = validateWheelSegments(segments);
  if (!segValidation.valid) {
    return { ok: false, error: segValidation.error ?? 'Invalid wheel configuration.' };
  }

  const stakeValidation = validateStake(stake, balance, false);
  if (!stakeValidation.valid) {
    return { ok: false, error: stakeValidation.error ?? 'Invalid stake.' };
  }

  const rand = secureRandomFloat(randomFn);
  const segmentIndex = Math.min(
    segments.length - 1,
    Math.floor(rand * segments.length)
  );
  const segment = segments[segmentIndex];
  const demoReturn = calculateWheelReturn(stake, segment.multiplier);
  const netChange = demoReturn - stake;

  return {
    ok: true,
    outcome: {
      roundId: createUniqueId('wheel'),
      stake,
      segmentIndex,
      segment,
      demoReturn,
      netChange,
      timestamp: new Date().toISOString(),
    },
  };
}

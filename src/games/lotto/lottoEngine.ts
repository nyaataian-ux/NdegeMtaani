import { createUniqueId, secureRandomFloat, type RandomFloatFn } from '../../utils/random.ts';
import { validateStake } from '../../wallet/demoWallet.ts';

export const LOTTO_MIN_NUMBER = 1;
export const LOTTO_MAX_NUMBER = 30;
export const LOTTO_PICK_COUNT = 5;

export const DEFAULT_LOTTO_REWARD_TABLE: Record<number, number> = {
  0: 0,
  1: 0,
  2: 100,
  3: 500,
  4: 2500,
  5: 10000,
};

export interface LottoRoundOutcome {
  roundId: string;
  selectedNumbers: number[];
  drawNumbers: number[];
  matchedNumbers: number[];
  matchCount: number;
  entryCost: number;
  demoReturn: number;
  netChange: number;
  timestamp: string;
}

export function validateLottoSelection(numbers: number[]): {
  valid: boolean;
  error?: string;
} {
  if (!Array.isArray(numbers)) {
    return { valid: false, error: 'Select 5 unique numbers between 1 and 30.' };
  }
  if (numbers.length !== LOTTO_PICK_COUNT) {
    return {
      valid: false,
      error: `Select exactly ${LOTTO_PICK_COUNT} numbers (currently ${numbers.length} selected).`,
    };
  }
  const seen = new Set<number>();
  for (const num of numbers) {
    if (
      typeof num !== 'number' ||
      !Number.isInteger(num) ||
      num < LOTTO_MIN_NUMBER ||
      num > LOTTO_MAX_NUMBER
    ) {
      return {
        valid: false,
        error: `All numbers must be whole integers between ${LOTTO_MIN_NUMBER} and ${LOTTO_MAX_NUMBER}.`,
      };
    }
    if (seen.has(num)) {
      return { valid: false, error: 'Selected numbers must all be unique.' };
    }
    seen.add(num);
  }
  return { valid: true };
}

export function generateUniqueLottoNumbers(randomFn?: RandomFloatFn): number[] {
  const pool: number[] = [];
  for (let i = LOTTO_MIN_NUMBER; i <= LOTTO_MAX_NUMBER; i++) {
    pool.push(i);
  }
  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(secureRandomFloat(randomFn) * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, LOTTO_PICK_COUNT).sort((a, b) => a - b);
}

export function evaluateLottoRound(
  selectedNumbers: number[],
  entryCost: number,
  balance: number,
  rewardTable: Record<number, number> = DEFAULT_LOTTO_REWARD_TABLE,
  randomFn?: RandomFloatFn
): { ok: true; outcome: LottoRoundOutcome } | { ok: false; error: string } {
  const selectionCheck = validateLottoSelection(selectedNumbers);
  if (!selectionCheck.valid) {
    return { ok: false, error: selectionCheck.error ?? 'Invalid number selection.' };
  }

  const costCheck = validateStake(entryCost, balance, true);
  if (!costCheck.valid) {
    return { ok: false, error: costCheck.error ?? 'Insufficient Ksh for entry.' };
  }

  const normalizedSelected = [...selectedNumbers].sort((a, b) => a - b);
  const drawNumbers = generateUniqueLottoNumbers(randomFn);
  const drawSet = new Set(drawNumbers);
  const matchedNumbers = normalizedSelected.filter((n) => drawSet.has(n));
  const matchCount = matchedNumbers.length;
  const rawReward = rewardTable[matchCount] ?? 0;
  const demoReturn = Math.max(0, Math.floor(rawReward));
  const netChange = demoReturn - entryCost;

  return {
    ok: true,
    outcome: {
      roundId: createUniqueId('lotto'),
      selectedNumbers: normalizedSelected,
      drawNumbers,
      matchedNumbers,
      matchCount,
      entryCost,
      demoReturn,
      netChange,
      timestamp: new Date().toISOString(),
    },
  };
}

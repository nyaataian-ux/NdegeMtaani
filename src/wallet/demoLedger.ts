import type { LedgerEntry, LedgerTransactionType } from '../types/index.ts';
import { createUniqueId } from '../utils/random.ts';

export function createLedgerEntry(params: {
  roundId: string;
  type: LedgerTransactionType;
  amount: number;
  balanceAfter: number;
  description: string;
  timestamp?: string;
}): LedgerEntry {
  return {
    id: createUniqueId('txn'),
    roundId: params.roundId,
    timestamp: params.timestamp ?? new Date().toISOString(),
    type: params.type,
    amount: params.amount,
    balanceAfter: params.balanceAfter,
    description: params.description,
  };
}

/**
 * Computes authoritative balance strictly by summing all ledger entries.
 */
export function computeBalanceFromLedger(ledger: LedgerEntry[]): number {
  return ledger.reduce((sum, entry) => sum + entry.amount, 0);
}

/**
 * Verifies that every sequential ledger balanceAfter matches the running total
 * and that no entry drops below 0.
 */
export function verifyLedgerIntegrity(ledger: LedgerEntry[]): {
  valid: boolean;
  computedBalance: number;
  error?: string;
} {
  let running = 0;
  for (const entry of ledger) {
    if (!Number.isFinite(entry.amount) || !Number.isInteger(entry.amount)) {
      return {
        valid: false,
        computedBalance: running,
        error: `Invalid non-integer ledger amount on ${entry.id}`,
      };
    }
    running += entry.amount;
    if (running < 0) {
      return {
        valid: false,
        computedBalance: running,
        error: `Negative ledger balance detected at ${entry.id}`,
      };
    }
    if (entry.balanceAfter !== running) {
      return {
        valid: false,
        computedBalance: running,
        error: `Ledger balance mismatch at ${entry.id}: expected ${running}, got ${entry.balanceAfter}`,
      };
    }
  }
  return { valid: true, computedBalance: running };
}

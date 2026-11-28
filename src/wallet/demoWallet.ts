import type {
  ActivityRecord,
  GameId,
  RoundOutcome,
  SimulatedWithdrawalRequest,
  WalletState,
} from '../types/index.ts';
import { createUniqueId } from '../utils/random.ts';
import { computeBalanceFromLedger, createLedgerEntry } from './demoLedger.ts';

export const DEFAULT_INITIAL_CREDITS = 10_000;
export const MIN_DEMO_STAKE = 10;
export const MIN_SIMULATED_TOPUP = 10;
export const MAX_SIMULATED_TOPUP = 100_000;
export const MIN_MPESA_DEPOSIT = 1;
export const MAX_MPESA_DEPOSIT = 150_000;
export const MIN_SIMULATED_WITHDRAWAL = 100;

export interface StakeValidationResult {
  valid: boolean;
  error?: string;
}

export function validateStake(
  stake: number,
  balance: number,
  allowZero = false
): StakeValidationResult {
  if (typeof stake !== 'number' || !Number.isFinite(stake)) {
    return { valid: false, error: 'Enter a valid Ksh stake.' };
  }
  if (!Number.isInteger(stake)) {
    return { valid: false, error: 'Stake must be a whole number in Ksh.' };
  }
  if (allowZero && stake === 0) {
    return { valid: true };
  }
  if (stake < MIN_DEMO_STAKE) {
    return {
      valid: false,
      error: `Minimum stake is ${MIN_DEMO_STAKE} Ksh.`,
    };
  }
  if (stake > balance) {
    return {
      valid: false,
      error: `Insufficient Ksh. Available balance is ${balance.toLocaleString()} Ksh.`,
    };
  }
  return { valid: true };
}

export function createInitialWalletState(
  initialBalance = DEFAULT_INITIAL_CREDITS
): WalletState {
  const safeInitial =
    Number.isInteger(initialBalance) && initialBalance >= 100
      ? initialBalance
      : DEFAULT_INITIAL_CREDITS;
  const grantRoundId = createUniqueId('init');
  const entry = createLedgerEntry({
    roundId: grantRoundId,
    type: 'INITIAL_GRANT',
    amount: safeInitial,
    balanceAfter: safeInitial,
    description: `Initial virtual Ksh allocation (${safeInitial.toLocaleString()} Ksh)`,
  });

  return {
    balance: safeInitial,
    ledger: [entry],
    activity: [],
  };
}

export function resetWalletState(
  initialBalance = DEFAULT_INITIAL_CREDITS
): WalletState {
  const safeInitial =
    Number.isInteger(initialBalance) && initialBalance >= 100
      ? initialBalance
      : DEFAULT_INITIAL_CREDITS;
  const resetRoundId = createUniqueId('reset');
  const entry = createLedgerEntry({
    roundId: resetRoundId,
    type: 'DEMO_RESET',
    amount: safeInitial,
    balanceAfter: safeInitial,
    description: `Wallet reset to ${safeInitial.toLocaleString()} Ksh`,
  });

  return {
    balance: safeInitial,
    ledger: [entry],
    activity: [],
  };
}

export function determineOutcome(netChange: number): RoundOutcome {
  if (netChange > 0) return 'WIN';
  if (netChange < 0) return 'LOSS';
  return 'BREAK_EVEN';
}

export function applySimulatedTopUp(
  state: WalletState,
  amount: number,
  phoneRef?: string
): { ok: true; state: WalletState } | { ok: false; error: string } {
  if (typeof amount !== 'number' || !Number.isInteger(amount)) {
    return { ok: false, error: 'Top-up amount must be a whole number.' };
  }
  if (amount < MIN_SIMULATED_TOPUP || amount > MAX_SIMULATED_TOPUP) {
    return {
      ok: false,
      error: `Simulated Ksh top-up must be between ${MIN_SIMULATED_TOPUP} and ${MAX_SIMULATED_TOPUP.toLocaleString()} Ksh.`,
    };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const nextBalance = authoritativeBalance + amount;
  const topUpId = createUniqueId('topup');
  const suffix = phoneRef ? ` · test ref ${phoneRef}` : '';
  const entry = createLedgerEntry({
    roundId: topUpId,
    type: 'SIMULATED_TOPUP',
    amount,
    balanceAfter: nextBalance,
    description: `Simulated Ksh top-up (+${amount.toLocaleString()} Ksh${suffix})`,
  });

  return {
    ok: true,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, entry],
    },
  };
}

/**
 * Credits a confirmed M-Pesa STK Push deposit atomically and idempotently by CheckoutRequestID.
 */
export function applyMpesaDeposit(
  state: WalletState,
  params: {
    checkoutRequestId: string;
    amount: number;
    mpesaReceiptNumber?: string | null;
    maskedPhone: string;
    timestamp?: string;
  }
): { ok: true; state: WalletState } | { ok: false; error: string } {
  const { checkoutRequestId, amount, mpesaReceiptNumber, maskedPhone, timestamp } = params;
  if (!checkoutRequestId || typeof checkoutRequestId !== 'string') {
    return { ok: false, error: 'Missing CheckoutRequestID.' };
  }
  if (
    typeof amount !== 'number' ||
    !Number.isInteger(amount) ||
    amount < MIN_MPESA_DEPOSIT ||
    amount > MAX_MPESA_DEPOSIT
  ) {
    return {
      ok: false,
      error: `M-Pesa deposit amount must be a whole number between ${MIN_MPESA_DEPOSIT} and ${MAX_MPESA_DEPOSIT.toLocaleString()} Ksh.`,
    };
  }
  if (
    state.ledger.some(
      (e) => e.roundId === checkoutRequestId && e.type === 'MPESA_DEPOSIT'
    )
  ) {
    return { ok: false, error: 'Duplicate M-Pesa deposit credit blocked.' };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const nextBalance = authoritativeBalance + amount;
  const receiptPart = mpesaReceiptNumber ? ` · Receipt ${mpesaReceiptNumber}` : '';
  const entry = createLedgerEntry({
    roundId: checkoutRequestId,
    type: 'MPESA_DEPOSIT',
    amount,
    balanceAfter: nextBalance,
    description: `M-Pesa STK deposit (+${amount.toLocaleString()} Ksh · ${maskedPhone}${receiptPart})`,
    timestamp,
  });

  return {
    ok: true,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, entry],
    },
  };
}

export function awardMissionBonus(
  state: WalletState,
  missionId: string,
  missionTitle: string,
  bonusAmount: number
): { ok: true; state: WalletState } | { ok: false; error: string } {
  if (typeof bonusAmount !== 'number' || !Number.isInteger(bonusAmount) || bonusAmount <= 0) {
    return { ok: false, error: 'Mission bonus amount must be a positive whole number.' };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const nextBalance = authoritativeBalance + bonusAmount;
  const entry = createLedgerEntry({
    roundId: createUniqueId(`mission_${missionId}`),
    type: 'MISSION_BONUS',
    amount: bonusAmount,
    balanceAfter: nextBalance,
    description: `Daily Mission bonus: ${missionTitle} (+${bonusAmount.toLocaleString()} Ksh)`,
  });

  return {
    ok: true,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, entry],
    },
  };
}

export function createSimulatedWithdrawal(
  state: WalletState,
  amount: number,
  accountRef: string
):
  | { ok: true; state: WalletState; request: SimulatedWithdrawalRequest }
  | { ok: false; error: string } {
  if (typeof amount !== 'number' || !Number.isInteger(amount)) {
    return { ok: false, error: 'Withdrawal amount must be a whole number.' };
  }
  if (amount < MIN_SIMULATED_WITHDRAWAL) {
    return {
      ok: false,
      error: `Minimum simulated withdrawal is ${MIN_SIMULATED_WITHDRAWAL} Ksh.`,
    };
  }

  const cleanRef = accountRef.trim();
  if (cleanRef.length < 4 || cleanRef.length > 32) {
    return {
      ok: false,
      error: 'Enter a valid test mobile reference (e.g. 0712345678).',
    };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  if (amount > authoritativeBalance) {
    return {
      ok: false,
      error: `Insufficient Ksh. Available balance is ${authoritativeBalance.toLocaleString()} Ksh.`,
    };
  }

  const nowIso = new Date().toISOString();
  const reqId = createUniqueId('wdr');
  const nextBalance = authoritativeBalance - amount;
  const maskedRef =
    cleanRef.length >= 7
      ? `${cleanRef.slice(0, 4)}***${cleanRef.slice(-3)}`
      : cleanRef;

  const entry = createLedgerEntry({
    roundId: reqId,
    type: 'SIMULATED_WITHDRAWAL_HOLD',
    amount: -amount,
    balanceAfter: nextBalance,
    description: `Simulated withdrawal request (−${amount.toLocaleString()} Ksh · ${maskedRef})`,
    timestamp: nowIso,
  });

  const request: SimulatedWithdrawalRequest = {
    id: reqId,
    roundId: reqId,
    amount,
    accountRef: maskedRef,
    status: 'PENDING',
    createdAt: nowIso,
    reviewedAt: null,
    adminNote: null,
  };

  return {
    ok: true,
    request,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, entry],
    },
  };
}

export function resolveSimulatedWithdrawal(
  state: WalletState,
  request: SimulatedWithdrawalRequest,
  action: 'APPROVE' | 'REJECT',
  adminNote?: string
):
  | { ok: true; state: WalletState; request: SimulatedWithdrawalRequest }
  | { ok: false; error: string } {
  if (request.status !== 'PENDING') {
    return { ok: false, error: 'Withdrawal request has already been reviewed.' };
  }

  const nowIso = new Date().toISOString();
  const cleanNote = adminNote?.trim() ? adminNote.trim().slice(0, 140) : null;

  if (action === 'APPROVE') {
    return {
      ok: true,
      state,
      request: {
        ...request,
        status: 'APPROVED',
        reviewedAt: nowIso,
        adminNote: cleanNote ?? 'Approved in Demo Admin Console (no real transfer)',
      },
    };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const nextBalance = authoritativeBalance + request.amount;
  const refundEntry = createLedgerEntry({
    roundId: `${request.roundId}_refund`,
    type: 'SIMULATED_WITHDRAWAL_REFUND',
    amount: request.amount,
    balanceAfter: nextBalance,
    description: `Refund for rejected simulated withdrawal (+${request.amount.toLocaleString()} Ksh)`,
    timestamp: nowIso,
  });

  return {
    ok: true,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, refundEntry],
    },
    request: {
      ...request,
      status: 'REJECTED',
      reviewedAt: nowIso,
      adminNote: cleanNote ?? 'Rejected & refunded to player Ksh wallet',
    },
  };
}

/**
 * Refunds an approved B2C withdrawal back to the player's ledger if Safaricom B2C fails or times out.
 * Idempotent on `${request.roundId}_refund`.
 */
export function refundFailedB2CWithdrawal(
  state: WalletState,
  request: SimulatedWithdrawalRequest,
  reason: string
): { ok: true; state: WalletState; request: SimulatedWithdrawalRequest } | { ok: false; error: string } {
  const refundRoundId = `${request.roundId}_refund`;
  if (
    state.ledger.some(
      (e) => e.roundId === refundRoundId && e.type === 'SIMULATED_WITHDRAWAL_REFUND'
    )
  ) {
    return { ok: false, error: 'Withdrawal refund already processed.' };
  }

  const nowIso = new Date().toISOString();
  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const nextBalance = authoritativeBalance + request.amount;
  const cleanReason = reason.trim().slice(0, 120) || 'M-Pesa B2C disbursement failed';

  const refundEntry = createLedgerEntry({
    roundId: refundRoundId,
    type: 'SIMULATED_WITHDRAWAL_REFUND',
    amount: request.amount,
    balanceAfter: nextBalance,
    description: `M-Pesa B2C reversal (+${request.amount.toLocaleString()} Ksh · ${cleanReason})`,
    timestamp: nowIso,
  });

  return {
    ok: true,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, refundEntry],
    },
    request: {
      ...request,
      status: 'REJECTED',
      b2cStatus: 'FAILED',
      reviewedAt: nowIso,
      adminNote: `M-Pesa B2C failed (${cleanReason}) — refunded`,
    },
  };
}

/**
 * Reserves/deducts a stake for a multi-step round (e.g. Crash).
 * Enforces idempotency on roundId so duplicate calls cannot double-deduct.
 */
export function reserveRoundStake(
  state: WalletState,
  params: {
    roundId: string;
    gameName: string;
    stake: number;
    timestamp?: string;
  }
): { ok: true; state: WalletState } | { ok: false; error: string } {
  const { roundId, gameName, stake, timestamp } = params;

  if (state.ledger.some((e) => e.roundId === roundId && e.type === 'DEMO_STAKE')) {
    return { ok: false, error: 'Duplicate stake request for this round was blocked.' };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const validation = validateStake(stake, authoritativeBalance, false);
  if (!validation.valid) {
    return { ok: false, error: validation.error ?? 'Invalid stake.' };
  }

  const nextBalance = authoritativeBalance - stake;
  const stakeEntry = createLedgerEntry({
    roundId,
    type: 'DEMO_STAKE',
    amount: -stake,
    balanceAfter: nextBalance,
    description: `${gameName} stake (${stake.toLocaleString()} Ksh)`,
    timestamp,
  });

  return {
    ok: true,
    state: {
      ...state,
      balance: nextBalance,
      ledger: [...state.ledger, stakeEntry],
    },
  };
}

/**
 * Settles a previously staked round (e.g. Crash cash-out or crash) exactly once.
 */
export function settleReservedRound(
  state: WalletState,
  params: {
    roundId: string;
    game: GameId;
    gameName: string;
    stake: number;
    payout: number;
    resultSummary: string;
    timestamp?: string;
    auditDetails?: ActivityRecord['auditDetails'];
  }
): { ok: true; state: WalletState; activity: ActivityRecord } | { ok: false; error: string } {
  const { roundId, game, gameName, stake, payout, resultSummary, timestamp, auditDetails } = params;

  if (state.activity.some((a) => a.roundId === roundId)) {
    return { ok: false, error: 'This round has already been settled.' };
  }

  const hasStake = state.ledger.some(
    (e) => e.roundId === roundId && e.type === 'DEMO_STAKE'
  );
  if (!hasStake) {
    return { ok: false, error: 'Cannot settle a round without a reserved stake.' };
  }

  if (!Number.isInteger(payout) || payout < 0) {
    return { ok: false, error: 'Invalid demo return amount.' };
  }

  const ts = timestamp ?? new Date().toISOString();
  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  let nextLedger = state.ledger;
  let nextBalance = authoritativeBalance;

  if (payout > 0) {
    nextBalance = authoritativeBalance + payout;
    const returnEntry = createLedgerEntry({
      roundId,
      type: 'DEMO_RETURN',
      amount: payout,
      balanceAfter: nextBalance,
      description: `${gameName} return (${payout.toLocaleString()} Ksh)`,
      timestamp: ts,
    });
    nextLedger = [...state.ledger, returnEntry];
  }

  const netChange = payout - stake;
  const activity: ActivityRecord = {
    roundId,
    game,
    gameName,
    timestamp: ts,
    stake,
    resultSummary,
    outcome: determineOutcome(netChange),
    payout,
    netChange,
    balanceAfter: nextBalance,
    auditDetails,
  };

  return {
    ok: true,
    activity,
    state: {
      balance: nextBalance,
      ledger: nextLedger,
      activity: [activity, ...state.activity],
    },
  };
}

/**
 * Atomically deducts stake (if > 0), applies payout (if > 0), and records one activity row.
 * Used for Spin & Win and Lucky Lotto.
 */
export function recordInstantRound(
  state: WalletState,
  params: {
    roundId: string;
    game: GameId;
    gameName: string;
    stake: number;
    payout: number;
    resultSummary: string;
    timestamp?: string;
    auditDetails?: ActivityRecord['auditDetails'];
  }
): { ok: true; state: WalletState; activity: ActivityRecord } | { ok: false; error: string } {
  const { roundId, game, gameName, stake, payout, resultSummary, timestamp, auditDetails } = params;

  if (state.activity.some((a) => a.roundId === roundId)) {
    return { ok: false, error: 'Round already recorded.' };
  }

  const authoritativeBalance = computeBalanceFromLedger(state.ledger);
  const validation = validateStake(stake, authoritativeBalance, true);
  if (!validation.valid) {
    return { ok: false, error: validation.error ?? 'Invalid stake.' };
  }

  if (!Number.isInteger(payout) || payout < 0) {
    return { ok: false, error: 'Invalid demo return.' };
  }

  const ts = timestamp ?? new Date().toISOString();
  const nextLedger = [...state.ledger];
  let runningBalance = authoritativeBalance;

  if (stake > 0) {
    runningBalance -= stake;
    nextLedger.push(
      createLedgerEntry({
        roundId,
        type: 'DEMO_STAKE',
        amount: -stake,
        balanceAfter: runningBalance,
        description: `${gameName} stake (${stake.toLocaleString()} Ksh)`,
        timestamp: ts,
      })
    );
  }

  if (payout > 0) {
    runningBalance += payout;
    nextLedger.push(
      createLedgerEntry({
        roundId,
        type: 'DEMO_RETURN',
        amount: payout,
        balanceAfter: runningBalance,
        description: `${gameName} return (${payout.toLocaleString()} Ksh)`,
        timestamp: ts,
      })
    );
  }

  const netChange = payout - stake;
  const activity: ActivityRecord = {
    roundId,
    game,
    gameName,
    timestamp: ts,
    stake,
    resultSummary,
    outcome: determineOutcome(netChange),
    payout,
    netChange,
    balanceAfter: runningBalance,
    auditDetails,
  };

  return {
    ok: true,
    activity,
    state: {
      balance: runningBalance,
      ledger: nextLedger,
      activity: [activity, ...state.activity],
    },
  };
}

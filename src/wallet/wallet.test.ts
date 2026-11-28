import { describe, expect, it } from 'vitest';
import { computeBalanceFromLedger, verifyLedgerIntegrity } from './demoLedger';
import {
  applyMpesaDeposit,
  applySimulatedTopUp,
  createInitialWalletState,
  createSimulatedWithdrawal,
  DEFAULT_INITIAL_CREDITS,
  MIN_DEMO_STAKE,
  MIN_SIMULATED_WITHDRAWAL,
  recordInstantRound,
  refundFailedB2CWithdrawal,
  reserveRoundStake,
  resetWalletState,
  resolveSimulatedWithdrawal,
  settleReservedRound,
  validateStake,
} from './demoWallet';

describe('demoWallet & demoLedger', () => {
  it('initializes with 10,000 Ksh and a reconciled ledger', () => {
    const state = createInitialWalletState();
    expect(state.balance).toBe(DEFAULT_INITIAL_CREDITS);
    expect(state.ledger).toHaveLength(1);
    expect(state.activity).toHaveLength(0);

    const integrity = verifyLedgerIntegrity(state.ledger);
    expect(integrity.valid).toBe(true);
    expect(integrity.computedBalance).toBe(10_000);
    expect(computeBalanceFromLedger(state.ledger)).toBe(state.balance);
  });

  it('enforces minimum 10 Ksh stake and rejects invalid stakes', () => {
    expect(MIN_DEMO_STAKE).toBe(10);
    expect(validateStake(0, 1000, false).valid).toBe(false);
    expect(validateStake(1, 1000, false).valid).toBe(false);
    expect(validateStake(9, 1000, false).valid).toBe(false);
    expect(validateStake(10, 1000, false).valid).toBe(true);
    expect(validateStake(-50, 1000, false).valid).toBe(false);
    expect(validateStake(12.5, 1000, false).valid).toBe(false);
    expect(validateStake(Number.NaN, 1000, false).valid).toBe(false);
    expect(validateStake(1001, 1000, false).valid).toBe(false);
    expect(validateStake(1000, 1000, false).valid).toBe(true);
  });

  it('records an instant round atomically and maintains ledger reconciliation', () => {
    const initial = createInitialWalletState(1000);
    const res = recordInstantRound(initial, {
      roundId: 'wheel_1',
      game: 'wheel',
      gameName: 'Spin & Win',
      stake: 100,
      payout: 250,
      resultSummary: '2.5× segment',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.state.balance).toBe(1150);
    expect(res.state.activity).toHaveLength(1);
    expect(res.state.activity[0].netChange).toBe(150);
    expect(computeBalanceFromLedger(res.state.ledger)).toBe(1150);
    expect(verifyLedgerIntegrity(res.state.ledger).valid).toBe(true);
  });

  it('supports simulated Ksh top-up (>=10) and simulated withdrawal (>=100) with approve & reject-refund', () => {
    const initial = createInitialWalletState(500);

    const badTopUp = applySimulatedTopUp(initial, 9);
    expect(badTopUp.ok).toBe(false);

    const topUp = applySimulatedTopUp(initial, 250, '0712345678');
    expect(topUp.ok).toBe(true);
    if (!topUp.ok) return;
    expect(topUp.state.balance).toBe(750);

    expect(MIN_SIMULATED_WITHDRAWAL).toBe(100);
    const tooSmallWdr = createSimulatedWithdrawal(topUp.state, 99, '0712345678');
    expect(tooSmallWdr.ok).toBe(false);

    const req1 = createSimulatedWithdrawal(topUp.state, 200, '0712345678');
    expect(req1.ok).toBe(true);
    if (!req1.ok) return;
    expect(req1.state.balance).toBe(550);
    expect(req1.request.status).toBe('PENDING');

    // Rejecting refunds back into Ksh ledger
    const rejected = resolveSimulatedWithdrawal(
      req1.state,
      req1.request,
      'REJECT',
      'Test reject'
    );
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;
    expect(rejected.request.status).toBe('REJECTED');
    expect(rejected.state.balance).toBe(750);
    expect(verifyLedgerIntegrity(rejected.state.ledger).valid).toBe(true);

    // Approving keeps held amount deducted cleanly
    const req2 = createSimulatedWithdrawal(rejected.state, 150, '0712345678');
    expect(req2.ok).toBe(true);
    if (!req2.ok) return;
    const approved = resolveSimulatedWithdrawal(req2.state, req2.request, 'APPROVE');
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    expect(approved.request.status).toBe('APPROVED');
    expect(approved.state.balance).toBe(600);
    expect(verifyLedgerIntegrity(approved.state.ledger).valid).toBe(true);
  });

  it('credits M-Pesa STK deposit idempotently and refunds failed B2C once', () => {
    const initial = createInitialWalletState(1000);
    const credited = applyMpesaDeposit(initial, {
      checkoutRequestId: 'ws_CO_12345',
      amount: 500,
      mpesaReceiptNumber: 'UA11XYZ999',
      maskedPhone: '25471***678',
    });
    expect(credited.ok).toBe(true);
    if (!credited.ok) return;
    expect(credited.state.balance).toBe(1500);
    expect(verifyLedgerIntegrity(credited.state.ledger).valid).toBe(true);

    // Duplicate callback with same CheckoutRequestID is blocked
    const dupCredit = applyMpesaDeposit(credited.state, {
      checkoutRequestId: 'ws_CO_12345',
      amount: 500,
      mpesaReceiptNumber: 'UA11XYZ999',
      maskedPhone: '25471***678',
    });
    expect(dupCredit.ok).toBe(false);

    // Hold withdrawal then reverse on B2C failure once
    const held = createSimulatedWithdrawal(credited.state, 400, '25471***678');
    expect(held.ok).toBe(true);
    if (!held.ok) return;
    expect(held.state.balance).toBe(1100);

    const reversed = refundFailedB2CWithdrawal(
      held.state,
      held.request,
      'Recipient not registered'
    );
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    expect(reversed.state.balance).toBe(1500);
    expect(reversed.request.status).toBe('REJECTED');
    expect(reversed.request.b2cStatus).toBe('FAILED');
    expect(verifyLedgerIntegrity(reversed.state.ledger).valid).toBe(true);

    const dupRefund = refundFailedB2CWithdrawal(
      reversed.state,
      reversed.request,
      'Duplicate timeout'
    );
    expect(dupRefund.ok).toBe(false);
  });

  it('prevents duplicate settlement of the same roundId', () => {
    const initial = createInitialWalletState(1000);
    const first = recordInstantRound(initial, {
      roundId: 'lotto_dup',
      game: 'lotto',
      gameName: 'Lucky Lotto',
      stake: 0,
      payout: 100,
      resultSummary: '2 matches',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = recordInstantRound(first.state, {
      roundId: 'lotto_dup',
      game: 'lotto',
      gameName: 'Lucky Lotto',
      stake: 0,
      payout: 100,
      resultSummary: '2 matches',
    });
    expect(second.ok).toBe(false);
    expect(first.state.balance).toBe(1100);
  });

  it('reserves and settles a multi-step round once without duplicate stake or payout', () => {
    const initial = createInitialWalletState(500);
    const reserved = reserveRoundStake(initial, {
      roundId: 'crash_1',
      gameName: 'Ndege Mtaani',
      stake: 200,
    });
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) return;
    expect(reserved.state.balance).toBe(300);

    // Duplicate stake attempt blocked
    const dupStake = reserveRoundStake(reserved.state, {
      roundId: 'crash_1',
      gameName: 'Ndege Mtaani',
      stake: 200,
    });
    expect(dupStake.ok).toBe(false);

    // Settle round
    const settled = settleReservedRound(reserved.state, {
      roundId: 'crash_1',
      game: 'crash',
      gameName: 'Ndege Mtaani',
      stake: 200,
      payout: 450,
      resultSummary: 'Cashed out at 2.25×',
    });
    expect(settled.ok).toBe(true);
    if (!settled.ok) return;
    expect(settled.state.balance).toBe(750);
    expect(verifyLedgerIntegrity(settled.state.ledger).valid).toBe(true);

    // Duplicate settlement blocked
    const dupSettle = settleReservedRound(settled.state, {
      roundId: 'crash_1',
      game: 'crash',
      gameName: 'Crash',
      stake: 200,
      payout: 450,
      resultSummary: 'Cashed out at 2.25×',
    });
    expect(dupSettle.ok).toBe(false);
  });

  it('never allows balance to become negative and resets cleanly', () => {
    const initial = createInitialWalletState(100);
    const overStake = reserveRoundStake(initial, {
      roundId: 'crash_over',
      gameName: 'Ndege Mtaani',
      stake: 101,
    });
    expect(overStake.ok).toBe(false);

    const reset = resetWalletState();
    expect(reset.balance).toBe(10_000);
    expect(reset.activity).toHaveLength(0);
    expect(reset.ledger).toHaveLength(1);
    expect(verifyLedgerIntegrity(reset.ledger).valid).toBe(true);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatDarajaResultMessage,
  getMpesaDarajaStatus,
  resetDarajaTokenCache,
  verifyCallbackToken,
} from './mpesaDaraja.ts';
import {
  dryRunTestCallbackPayloadServer,
  getPaymentCallbackHealth,
  getPaymentGatewayStatusSummary,
  getPublicAppState,
  handleMpesaStkCallbackServer,
  initiateMpesaStkDepositServer,
  refreshMpesaStkStatusServer,
  resetWalletServer,
} from './spinxStore.ts';

const STATE_FILE = path.resolve(process.cwd(), 'data', 'spinx-state.json');
const TEST_CLOUD_RUN_ORIGIN = 'https://bet-mtaani-test-abc123.europe-west2.run.app';

describe('Safaricom Daraja M-Pesa Express Sandbox & Callback flow', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    'MPESA_ENV',
    'MPESA_CONSUMER_KEY',
    'MPESA_CONSUMER_SECRET',
    'MPESA_SHORTCODE',
    'MPESA_PASSKEY',
    'MPESA_CALLBACK_SECRET',
    'MPESA_CALLBACK_URL',
    'APP_URL',
  ];

  let originalStateExisted = false;
  let originalStateContent = '';
  const originalFetch = globalThis.fetch;

  beforeAll(() => {
    if (fs.existsSync(STATE_FILE)) {
      originalStateExisted = true;
      originalStateContent = fs.readFileSync(STATE_FILE, 'utf8');
    }
  });

  afterAll(() => {
    if (originalStateExisted) {
      fs.writeFileSync(STATE_FILE, originalStateContent, 'utf8');
    } else if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
  });

  beforeEach(() => {
    for (const key of envKeys) {
      savedEnv[key] = process.env[key];
    }
    process.env.MPESA_ENV = 'sandbox';
    process.env.MPESA_CONSUMER_KEY = 'sandbox_test_key_fixture';
    process.env.MPESA_CONSUMER_SECRET = 'sandbox_test_secret_fixture';
    process.env.MPESA_SHORTCODE = '174379';
    process.env.MPESA_PASSKEY = 'sandbox_test_passkey_fixture';
    process.env.MPESA_CALLBACK_SECRET = 'sandbox_callback_secret_fixture';
    delete process.env.MPESA_CALLBACK_URL;
    delete process.env.APP_URL;

    resetDarajaTokenCache();
    resetWalletServer();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    resetDarajaTokenCache();
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('derives HTTPS /api/payments/callback URL from trusted Cloud Run or ai.studio origin and honors explicit MPESA_CALLBACK_URL', () => {
    const trustedStatus = getMpesaDarajaStatus(TEST_CLOUD_RUN_ORIGIN);
    expect(trustedStatus.environment).toBe('sandbox');
    expect(trustedStatus.stkConfigured).toBe(true);
    expect(trustedStatus.callbackUrlReady).toBe(true);
    expect(trustedStatus.callbackUrlDisplay).toBe(
      `${TEST_CLOUD_RUN_ORIGIN}/api/payments/callback`
    );

    const publishedOriginStatus = getMpesaDarajaStatus('https://bet-mtaani.ai.studio');
    expect(publishedOriginStatus.callbackUrlReady).toBe(true);
    expect(publishedOriginStatus.callbackUrlDisplay).toBe(
      'https://bet-mtaani.ai.studio/api/payments/callback'
    );

    process.env.MPESA_CALLBACK_URL = 'https://bet-mtaani.ai.studio/api/payments/callback';
    const explicitStatus = getMpesaDarajaStatus('http://127.0.0.1:3000');
    expect(explicitStatus.callbackUrlReady).toBe(true);
    expect(explicitStatus.callbackUrlDisplay).toBe(
      'https://bet-mtaani.ai.studio/api/payments/callback'
    );
    delete process.env.MPESA_CALLBACK_URL;

    const untrustedHttp = getMpesaDarajaStatus('http://127.0.0.1:3000');
    expect(untrustedHttp.callbackUrlReady).toBe(false);
    expect(untrustedHttp.stkConfigured).toBe(false);

    const untrustedExternal = getMpesaDarajaStatus('https://evil.example.com');
    expect(untrustedExternal.callbackUrlReady).toBe(false);

    process.env.MPESA_SHORTCODE = '***';
    const invalidShortcode = getMpesaDarajaStatus(TEST_CLOUD_RUN_ORIGIN);
    expect(invalidShortcode.stkConfigured).toBe(false);
    expect(invalidShortcode.missingStkVars.some((v) => v.includes('MPESA_SHORTCODE'))).toBe(true);

    process.env.MPESA_SHORTCODE = '"174379"';
    const quotedShortcode = getMpesaDarajaStatus(TEST_CLOUD_RUN_ORIGIN);
    expect(quotedShortcode.stkConfigured).toBe(true);
    expect(quotedShortcode.shortcodeMasked).toBe('17***79');
  });

  it('maps Daraja result codes to clear user-facing payment messages', () => {
    expect(formatDarajaResultMessage(0)).toContain('confirmed');
    expect(formatDarajaResultMessage(1032)).toContain('cancelled');
    expect(formatDarajaResultMessage(1037)).toContain('timed out');
    expect(formatDarajaResultMessage(2001)).toContain('Incorrect M-Pesa PIN');
    expect(formatDarajaResultMessage(1)).toContain('Insufficient');
  });

  it('completes STK Push -> pending record -> callback verification (amount + phone) -> single wallet credit', async () => {
    let oauthCalls = 0;
    let capturedStkBody: Record<string, unknown> | null = null;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials') {
        oauthCalls += 1;
        return new Response(
          JSON.stringify({ access_token: 'sandbox_oauth_token_fixture', expires_in: '3599' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === 'https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest') {
        capturedStkBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            MerchantRequestID: 'ws_MR_sandbox_001',
            CheckoutRequestID: 'ws_CO_sandbox_001',
            ResponseCode: '0',
            ResponseDescription: 'Success. Request accepted for processing',
            CustomerMessage: 'Success. Request accepted for processing',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL in test: ${url}`);
    }) as typeof fetch;

    const initialBalance = getPublicAppState(TEST_CLOUD_RUN_ORIGIN).wallet.balance;

    // 1. Initiate 1 Ksh sandbox STK deposit (does NOT credit wallet yet)
    const initRes = await initiateMpesaStkDepositServer(
      1,
      '0708374149',
      TEST_CLOUD_RUN_ORIGIN
    );
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) return;

    expect(oauthCalls).toBe(1);
    expect(initRes.deposit.status).toBe('PENDING');
    expect(initRes.deposit.amount).toBe(1);
    expect(initRes.deposit.maskedPhone).toBe('25470***149');
    expect(initRes.deposit.checkoutRequestId).toBe('ws_CO_sandbox_001');
    expect(initRes.wallet.balance).toBe(initialBalance);

    // 2. Verify dynamic Password, Timestamp, MSISDN, and authenticated HTTPS CallBackURL
    expect(capturedStkBody).not.toBeNull();
    const body = capturedStkBody!;
    expect(body.BusinessShortCode).toBe('174379');
    expect(body.TransactionType).toBe('CustomerPayBillOnline');
    expect(body.Amount).toBe(1);
    expect(body.PartyA).toBe('254708374149');
    expect(body.PhoneNumber).toBe('254708374149');
    expect(String(body.Timestamp)).toMatch(/^\d{14}$/);
    const decodedPwd = Buffer.from(String(body.Password), 'base64').toString('utf8');
    expect(decodedPwd).toBe(
      `174379sandbox_test_passkey_fixture${String(body.Timestamp)}`
    );
    expect(String(body.CallBackURL)).toBe(
      `${TEST_CLOUD_RUN_ORIGIN}/api/payments/callback?token=sandbox_callback_secret_fixture`
    );

    // 3. Callback token verification rejects wrong secret and accepts configured secret
    expect(verifyCallbackToken('wrong_token')).toEqual({ configured: true, valid: false });
    expect(verifyCallbackToken('sandbox_callback_secret_fixture')).toEqual({
      configured: true,
      valid: true,
    });

    // 4. Process Safaricom success callback
    const cbOutcome = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'ws_MR_sandbox_001',
          CheckoutRequestID: 'ws_CO_sandbox_001',
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 1 },
              { Name: 'MpesaReceiptNumber', Value: 'SANDBOX99XYZ' },
              { Name: 'TransactionDate', Value: 20261128120510 },
              { Name: 'PhoneNumber', Value: 254708374149 },
            ],
          },
        },
      },
    });
    expect(cbOutcome.accepted).toBe(true);
    expect(cbOutcome.outcome).toBe('CREDITED');

    const afterSuccess = getPublicAppState(TEST_CLOUD_RUN_ORIGIN);
    expect(afterSuccess.wallet.balance).toBe(initialBalance + 1);
    expect(afterSuccess.mpesaDeposits[0].status).toBe('COMPLETED');
    expect(afterSuccess.mpesaDeposits[0].mpesaReceiptNumber).toBe('SANDBOX99XYZ');
    expect(afterSuccess.mpesaDeposits[0].transactionDate).toBe('20261128120510');
    expect(afterSuccess.mpesaDeposits[0].callbackReceivedAt).toBeTruthy();

    const ledgerEntry = afterSuccess.wallet.ledger.find(
      (e) => e.roundId === 'ws_CO_sandbox_001'
    );
    expect(ledgerEntry).toBeDefined();
    expect(ledgerEntry?.type).toBe('MPESA_DEPOSIT');
    expect(ledgerEntry?.amount).toBe(1);

    // 5. Duplicate callback replay must NOT double-credit the wallet
    const duplicateOutcome = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'ws_MR_sandbox_001',
          CheckoutRequestID: 'ws_CO_sandbox_001',
          ResultCode: 0,
          ResultDesc: 'Duplicate callback replay',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 1 },
              { Name: 'MpesaReceiptNumber', Value: 'SANDBOX99XYZ' },
            ],
          },
        },
      },
    });
    expect(duplicateOutcome).toEqual({
      accepted: true,
      duplicate: true,
      outcome: 'DUPLICATE_IGNORED',
      reason: 'Already credited.',
    });
    expect(getPublicAppState(TEST_CLOUD_RUN_ORIGIN).wallet.balance).toBe(
      initialBalance + 1
    );

    // 6. Payment gateway status summary and transaction status lookup expose lastCallback audit record
    const summary = getPaymentGatewayStatusSummary(TEST_CLOUD_RUN_ORIGIN);
    expect(summary.recentCallbacks[0]?.outcome).toBe('DUPLICATE_IGNORED');
    expect(summary.recentCallbacks[1]?.outcome).toBe('CREDITED');
    const statusLookup = await refreshMpesaStkStatusServer('ws_CO_sandbox_001', TEST_CLOUD_RUN_ORIGIN);
    expect(statusLookup.ok).toBe(true);
    if (statusLookup.ok) {
      expect(statusLookup.deposit.status).toBe('COMPLETED');
      expect(statusLookup.lastCallback?.checkoutRequestId).toBe('ws_CO_sandbox_001');
    }
  });

  it('handles user cancellation (ResultCode 1032), failed payment, and duplicate callbacks after failure without crediting wallet', async () => {
    let counter = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth/v1/generate')) {
        return new Response(
          JSON.stringify({ access_token: 'sandbox_oauth_token_fixture', expires_in: '3599' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/mpesa/stkpush/v1/processrequest')) {
        counter += 1;
        return new Response(
          JSON.stringify({
            MerchantRequestID: `mr_fail_${counter}`,
            CheckoutRequestID: `co_fail_${counter}`,
            ResponseCode: '0',
            ResponseDescription: 'Success. Request accepted for processing',
            CustomerMessage: 'Success. Request accepted for processing',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const startBal = getPublicAppState(TEST_CLOUD_RUN_ORIGIN).wallet.balance;

    // Request 1 -> user cancels on handset (1032)
    await initiateMpesaStkDepositServer(50, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const cancelRes = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_fail_1',
          CheckoutRequestID: 'co_fail_1',
          ResultCode: 1032,
          ResultDesc: 'Request cancelled by user',
        },
      },
    });
    expect(cancelRes.accepted).toBe(true);
    expect(cancelRes.outcome).toBe('FAILED_OR_CANCELLED');

    // Late/replayed success callback after cancellation must be rejected as duplicate
    const lateReplay = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_fail_1',
          CheckoutRequestID: 'co_fail_1',
          ResultCode: 0,
          ResultDesc: 'Delayed replay',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 50 },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(lateReplay.duplicate).toBe(true);
    expect(lateReplay.outcome).toBe('DUPLICATE_IGNORED');

    // Request 2 -> insufficient funds (1)
    await initiateMpesaStkDepositServer(200, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const failRes = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_fail_2',
          CheckoutRequestID: 'co_fail_2',
          ResultCode: 1,
          ResultDesc: 'The balance is insufficient for the transaction.',
        },
      },
    });
    expect(failRes.accepted).toBe(true);

    const state = getPublicAppState(TEST_CLOUD_RUN_ORIGIN);
    expect(state.wallet.balance).toBe(startBal);
    expect(state.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_fail_2')?.status).toBe(
      'FAILED'
    );
    expect(state.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_fail_1')?.status).toBe(
      'CANCELLED'
    );
  });

  it('blocks amount mismatch, missing amount, and phone number mismatch while supporting STK Query fallback once', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));

    let counter = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth/v1/generate')) {
        return new Response(
          JSON.stringify({ access_token: 'sandbox_oauth_token_fixture', expires_in: '3599' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/mpesa/stkpush/v1/processrequest')) {
        counter += 1;
        return new Response(
          JSON.stringify({
            MerchantRequestID: `mr_q_${counter}`,
            CheckoutRequestID: `co_q_${counter}`,
            ResponseCode: '0',
            ResponseDescription: 'Accepted',
            CustomerMessage: 'Accepted',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/mpesa/stkpushquery/v1/query')) {
        return new Response(
          JSON.stringify({
            ResponseCode: '0',
            ResponseDescription: 'The service request has been accepted successfully',
            ResultCode: '0',
            ResultDesc: 'The service request is processed successfully.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const startBal = getPublicAppState(TEST_CLOUD_RUN_ORIGIN).wallet.balance;

    // 1. STK Query confirms co_q_1 after 4 seconds
    await initiateMpesaStkDepositServer(100, '254712345678', TEST_CLOUD_RUN_ORIGIN);
    vi.advanceTimersByTime(4000);

    const pollRes = await refreshMpesaStkStatusServer('co_q_1', TEST_CLOUD_RUN_ORIGIN);
    expect(pollRes.ok).toBe(true);
    if (pollRes.ok) {
      expect(pollRes.deposit.status).toBe('COMPLETED');
      expect(pollRes.wallet.balance).toBe(startBal + 100);
    }

    // Late callback after STK Query confirmation must NOT double credit
    const afterQueryCb = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_1',
          CheckoutRequestID: 'co_q_1',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: { Item: [{ Name: 'Amount', Value: 100 }] },
        },
      },
    });
    expect(afterQueryCb.duplicate).toBe(true);
    expect(getPublicAppState(TEST_CLOUD_RUN_ORIGIN).wallet.balance).toBe(startBal + 100);

    // 2. Callback reporting wrong amount must be blocked from crediting wallet
    await initiateMpesaStkDepositServer(500, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const amountMismatch = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_2',
          CheckoutRequestID: 'co_q_2',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 1 },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(amountMismatch.outcome).toBe('AMOUNT_MISMATCH');

    // 3. Callback missing Amount must be blocked from crediting wallet
    await initiateMpesaStkDepositServer(250, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const missingAmount = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_3',
          CheckoutRequestID: 'co_q_3',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: {
            Item: [{ Name: 'PhoneNumber', Value: 254712345678 }],
          },
        },
      },
    });
    expect(missingAmount.outcome).toBe('AMOUNT_MISMATCH');

    // 4. Callback reporting different PhoneNumber must be blocked from crediting wallet
    await initiateMpesaStkDepositServer(300, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const phoneMismatch = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_4',
          CheckoutRequestID: 'co_q_4',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 300 },
              { Name: 'MpesaReceiptNumber', Value: 'SANDBOX_PH_ERR' },
              { Name: 'PhoneNumber', Value: 254799000111 },
            ],
          },
        },
      },
    });
    expect(phoneMismatch.outcome).toBe('PHONE_MISMATCH');

    // 5. Callback missing MpesaReceiptNumber reference must be blocked from crediting wallet
    await initiateMpesaStkDepositServer(150, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const missingReceipt = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_5',
          CheckoutRequestID: 'co_q_5',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 150 },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(missingReceipt.outcome).toBe('INVALID_REFERENCE');

    // 6. Duplicate MpesaReceiptNumber across separate checkout requests must be rejected
    await initiateMpesaStkDepositServer(120, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const firstReceiptOk = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_6',
          CheckoutRequestID: 'co_q_6',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 120 },
              { Name: 'MpesaReceiptNumber', Value: 'UNIQUE_RCPT_120' },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(firstReceiptOk.outcome).toBe('CREDITED');

    await initiateMpesaStkDepositServer(120, '0712345678', TEST_CLOUD_RUN_ORIGIN);
    const reusedReceipt = handleMpesaStkCallbackServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_q_7',
          CheckoutRequestID: 'co_q_7',
          ResultCode: 0,
          ResultDesc: 'Processed',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 120 },
              { Name: 'MpesaReceiptNumber', Value: 'UNIQUE_RCPT_120' },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(reusedReceipt.outcome).toBe('DUPLICATE_IGNORED');

    const afterMismatch = getPublicAppState(TEST_CLOUD_RUN_ORIGIN);
    expect(afterMismatch.wallet.balance).toBe(startBal + 220);
    expect(
      afterMismatch.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_q_2')?.status
    ).toBe('FAILED');
    expect(
      afterMismatch.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_q_3')?.status
    ).toBe('FAILED');
    expect(
      afterMismatch.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_q_4')?.status
    ).toBe('FAILED');
    expect(
      afterMismatch.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_q_5')?.status
    ).toBe('FAILED');
    expect(
      afterMismatch.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_q_7')?.status
    ).toBe('FAILED');

    vi.useRealTimers();
  });

  it('provides callback health metadata and keeps dev simulated callbacks strictly isolated from wallet balances', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth/v1/generate')) {
        return new Response(
          JSON.stringify({ access_token: 'sandbox_oauth_token_fixture', expires_in: '3599' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/mpesa/stkpush/v1/processrequest')) {
        return new Response(
          JSON.stringify({
            MerchantRequestID: 'mr_sim_test',
            CheckoutRequestID: 'co_sim_test',
            ResponseCode: '0',
            ResponseDescription: 'Accepted',
            CustomerMessage: 'Accepted',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    const health = getPaymentCallbackHealth('https://bet-mtaani.ai.studio');
    expect(health.ok).toBe(true);
    expect(health.endpoint).toBe('/api/payments/callback');
    expect(health.acceptsMethod).toBe('POST');
    expect(health.shortcodeFormatValid).toBe(true);
    expect(health.callbackUrl).toBe('https://bet-mtaani.ai.studio/api/payments/callback');

    await initiateMpesaStkDepositServer(50, '0708374149', 'https://bet-mtaani.ai.studio');
    const balBeforeSim = getPublicAppState('https://bet-mtaani.ai.studio').wallet.balance;

    const dryRun = dryRunTestCallbackPayloadServer({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_sim_test',
          CheckoutRequestID: 'co_sim_test',
          ResultCode: 0,
          ResultDesc: 'Sample Safaricom payload',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 50 },
              { Name: 'MpesaReceiptNumber', Value: 'SIMTEST123' },
              { Name: 'TransactionDate', Value: 20261128140000 },
              { Name: 'PhoneNumber', Value: 254708374149 },
            ],
          },
        },
      },
    });
    expect(dryRun.ok).toBe(true);
    expect(dryRun.simulated).toBe(true);
    expect(dryRun.genuinePayment).toBe(false);
    expect(dryRun.walletCredited).toBe(false);
    expect(dryRun.validationPreview?.wouldOutcome).toBe('CREDITED');

    // Simulated dry-run MUST NOT credit wallet or mark deposit COMPLETED
    const afterSim = getPublicAppState('https://bet-mtaani.ai.studio');
    expect(afterSim.wallet.balance).toBe(balBeforeSim);
    expect(
      afterSim.mpesaDeposits.find((d) => d.checkoutRequestId === 'co_sim_test')?.status
    ).toBe('PENDING');
  });
});

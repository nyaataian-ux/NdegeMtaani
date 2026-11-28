import { afterEach, describe, expect, it } from 'vitest';
import {
  buildStkPassword,
  doesCallbackPhoneMatch,
  formatDarajaTimestamp,
  getMpesaDarajaStatus,
  maskKenyanMsisdn,
  normalizeKenyanMsisdn,
  parseB2CResultPayload,
  parseStkCallbackPayload,
  verifyCallbackToken,
} from './mpesaDaraja';

describe('mpesaDaraja helpers', () => {
  const originalCallbackSecret = process.env.MPESA_CALLBACK_SECRET;

  afterEach(() => {
    if (originalCallbackSecret === undefined) {
      delete process.env.MPESA_CALLBACK_SECRET;
    } else {
      process.env.MPESA_CALLBACK_SECRET = originalCallbackSecret;
    }
  });

  it('normalizes Kenyan 07xx, 01xx, +254, and 254 numbers into 254xxxxxxxxx format', () => {
    expect(normalizeKenyanMsisdn('0712345678')).toEqual({
      ok: true,
      msisdn: '254712345678',
      masked: '25471***678',
    });
    expect(normalizeKenyanMsisdn('+254 112-345-678')).toEqual({
      ok: true,
      msisdn: '254112345678',
      masked: '25411***678',
    });
    expect(normalizeKenyanMsisdn('712345678')).toEqual({
      ok: true,
      msisdn: '254712345678',
      masked: '25471***678',
    });
    expect(normalizeKenyanMsisdn('0812345678').ok).toBe(false);
    expect(normalizeKenyanMsisdn('12345').ok).toBe(false);
    expect(maskKenyanMsisdn('254712345678')).toBe('25471***678');
  });

  it('builds Daraja EAT timestamp and Base64 STK Push password', () => {
    // 2026-01-15T10:05:09Z => 13:05:09 EAT (+03:00)
    const ts = formatDarajaTimestamp(new Date('2026-01-15T10:05:09Z'));
    expect(ts).toBe('20260115130509');
    const pwd = buildStkPassword('174379', 'secret_passkey', ts);
    expect(Buffer.from(pwd, 'base64').toString('utf8')).toBe(
      '174379secret_passkey20260115130509'
    );
  });

  it('verifies callback tokens with constant-time digest comparison', () => {
    delete process.env.MPESA_CALLBACK_SECRET;
    expect(verifyCallbackToken('anything')).toEqual({
      configured: false,
      valid: false,
    });

    process.env.MPESA_CALLBACK_SECRET = 'super_secret_callback_token_32chars';
    expect(verifyCallbackToken('wrong')).toEqual({
      configured: true,
      valid: false,
    });
    expect(verifyCallbackToken('super_secret_callback_token_32chars')).toEqual({
      configured: true,
      valid: true,
    });
  });

  it('parses STK Push and B2C Daraja callback payloads cleanly', () => {
    const stk = parseStkCallbackPayload({
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_1',
          CheckoutRequestID: 'cr_1',
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 500 },
              { Name: 'MpesaReceiptNumber', Value: 'UAT9ABC123' },
              { Name: 'TransactionDate', Value: 20261128120510 },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
    expect(stk).toEqual({
      merchantRequestId: 'mr_1',
      checkoutRequestId: 'cr_1',
      resultCode: 0,
      resultDesc: 'The service request is processed successfully.',
      amount: 500,
      mpesaReceiptNumber: 'UAT9ABC123',
      transactionDate: '20261128120510',
      phoneNumber: '254712345678',
    });

    expect(doesCallbackPhoneMatch('254712345678', '254712345678')).toBe(true);
    expect(doesCallbackPhoneMatch('254712345678', '0712345678')).toBe(true);
    expect(doesCallbackPhoneMatch('254712345678', '25471***678')).toBe(true);
    expect(doesCallbackPhoneMatch('254712345678', '254799000111')).toBe(false);
    expect(doesCallbackPhoneMatch('254712345678', null)).toBe(false);

    const b2c = parseB2CResultPayload({
      Result: {
        OriginatorConversationID: 'orig_1',
        ConversationID: 'conv_1',
        TransactionID: 'TX999',
        ResultCode: 0,
        ResultDesc: 'Service processing successful',
      },
    });
    expect(b2c).toEqual({
      originatorConversationId: 'orig_1',
      conversationId: 'conv_1',
      transactionId: 'TX999',
      resultCode: 0,
      resultDesc: 'Service processing successful',
    });
  });

  it('reports missing configuration safely without leaking secrets', () => {
    const status = getMpesaDarajaStatus();
    expect(['sandbox', 'production']).toContain(status.environment);
    expect(Array.isArray(status.missingStkVars)).toBe(true);
    expect(Array.isArray(status.missingB2cVars)).toBe(true);
  });
});

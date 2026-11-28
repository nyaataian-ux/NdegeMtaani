import crypto from 'node:crypto';
import type { MpesaDarajaStatus } from '../src/types/index.ts';

export type MpesaEnvironment = 'sandbox' | 'production';

const DARAJA_BASE_URLS: Record<MpesaEnvironment, string> = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke',
};

const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;

let cachedToken: { token: string; expiresAtMs: number; envKey: string } | null = null;

function envValue(name: string): string {
  const raw = process.env[name]?.trim() ?? '';
  if (
    raw.length >= 2 &&
    ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

export function isValidShortcode(shortcode: string): boolean {
  return /^\d{5,7}$/.test(shortcode.trim());
}

export function getMpesaEnvironment(): MpesaEnvironment {
  return envValue('MPESA_ENV').toLowerCase() === 'production' ? 'production' : 'sandbox';
}

export function getDarajaBaseUrl(env: MpesaEnvironment = getMpesaEnvironment()): string {
  return DARAJA_BASE_URLS[env];
}

export function normalizeKenyanMsisdn(
  input: string
): { ok: true; msisdn: string; masked: string } | { ok: false; error: string } {
  const cleaned = input.replace(/[\s\-()+]/g, '').trim();
  let msisdn = '';

  if (/^0[17]\d{8}$/.test(cleaned)) {
    msisdn = `254${cleaned.slice(1)}`;
  } else if (/^[17]\d{8}$/.test(cleaned)) {
    msisdn = `254${cleaned}`;
  } else if (/^254[17]\d{8}$/.test(cleaned)) {
    msisdn = cleaned;
  } else {
    return {
      ok: false,
      error:
        'Enter a valid Safaricom Kenya mobile number (e.g. 0712345678, 0112345678, or 254712345678).',
    };
  }

  return {
    ok: true,
    msisdn,
    masked: maskKenyanMsisdn(msisdn),
  };
}

export function maskKenyanMsisdn(msisdn: string): string {
  const digits = msisdn.replace(/\D/g, '');
  if (digits.length < 7) return msisdn;
  return `${digits.slice(0, 5)}***${digits.slice(-3)}`;
}

function maskShortcode(shortcode: string): string | null {
  if (!shortcode) return null;
  if (shortcode.length <= 3) return '***';
  return `${shortcode.slice(0, 2)}***${shortcode.slice(-2)}`;
}

function isPlaceholderEnvValue(val: string): boolean {
  const trimmed = val.trim();
  return (
    !trimmed ||
    trimmed.startsWith('MY_') ||
    trimmed === '""' ||
    trimmed === "''" ||
    trimmed === 'null' ||
    trimmed === 'undefined'
  );
}

function isValidHostedHttpsOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:run\.app|ai\.studio)$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function resolveHttpsUrl(
  explicitUrl: string,
  fallbackPath: string,
  requestOrigin?: string
): string | null {
  const cleanExplicit = isPlaceholderEnvValue(explicitUrl) ? '' : explicitUrl.trim();
  const appUrl = envValue('APP_URL');
  const cleanAppUrl = isPlaceholderEnvValue(appUrl) ? '' : appUrl.trim().replace(/\/+$/, '');
  const safeOrigin = isValidHostedHttpsOrigin(requestOrigin);

  const candidates = [
    cleanExplicit,
    cleanAppUrl ? `${cleanAppUrl}${fallbackPath}` : '',
    safeOrigin ? `${safeOrigin}${fallbackPath}` : '',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function appendCallbackToken(urlString: string, token: string): string {
  const url = new URL(urlString);
  if (!url.searchParams.has('token')) {
    url.searchParams.set('token', token);
  }
  return url.toString();
}

export function formatDarajaResultMessage(
  resultCode: number | null,
  rawDesc?: string | null
): string {
  switch (resultCode) {
    case 0:
      return 'Payment confirmed successfully via M-Pesa.';
    case 1:
      return 'Insufficient M-Pesa balance to complete the payment.';
    case 1019:
      return 'M-Pesa transaction expired before authorization.';
    case 1025:
      return 'M-Pesa could not send the prompt to this phone number.';
    case 1032:
      return 'M-Pesa payment request was cancelled on your handset.';
    case 1037:
      return 'M-Pesa prompt timed out waiting for PIN entry on the handset.';
    case 2001:
      return 'Incorrect M-Pesa PIN entered. Please try again.';
    default:
      return rawDesc?.trim() || 'M-Pesa transaction was not completed.';
  }
}

export function getMpesaDarajaStatus(requestOrigin?: string): MpesaDarajaStatus {
  const environment = getMpesaEnvironment();
  const consumerKey = envValue('MPESA_CONSUMER_KEY');
  const consumerSecret = envValue('MPESA_CONSUMER_SECRET');
  const shortcode = envValue('MPESA_SHORTCODE');
  const passkey = envValue('MPESA_PASSKEY');
  const callbackSecret = envValue('MPESA_CALLBACK_SECRET');
  const stkCallbackUrl = resolveHttpsUrl(
    envValue('MPESA_CALLBACK_URL'),
    '/api/payments/callback',
    requestOrigin
  );

  const initiatorName = envValue('MPESA_INITIATOR_NAME');
  const securityCredential = envValue('MPESA_SECURITY_CREDENTIAL');
  const b2cShortcode = envValue('MPESA_B2C_SHORTCODE') || shortcode;
  const partyBOverride = envValue('MPESA_PARTY_B');
  const b2cResultUrl = resolveHttpsUrl(
    envValue('MPESA_B2C_RESULT_URL'),
    '/api/mpesa/b2c/result',
    requestOrigin
  );
  const b2cTimeoutUrl = resolveHttpsUrl(
    envValue('MPESA_B2C_TIMEOUT_URL'),
    '/api/mpesa/b2c/timeout',
    requestOrigin
  );

  const missingStkVars: string[] = [];
  if (!consumerKey) missingStkVars.push('MPESA_CONSUMER_KEY');
  if (!consumerSecret) missingStkVars.push('MPESA_CONSUMER_SECRET');
  if (!shortcode) {
    missingStkVars.push('MPESA_SHORTCODE');
  } else if (!isValidShortcode(shortcode)) {
    missingStkVars.push('MPESA_SHORTCODE (must be 5-7 digits, e.g. 174379 in sandbox)');
  }
  if (partyBOverride && !isValidShortcode(partyBOverride)) {
    missingStkVars.push('MPESA_PARTY_B (must be 5-7 digits)');
  }
  if (!passkey) missingStkVars.push('MPESA_PASSKEY');
  if (!callbackSecret) missingStkVars.push('MPESA_CALLBACK_SECRET');
  if (!stkCallbackUrl) missingStkVars.push('MPESA_CALLBACK_URL (or HTTPS APP_URL)');

  const missingB2cVars: string[] = [];
  if (!consumerKey) missingB2cVars.push('MPESA_CONSUMER_KEY');
  if (!consumerSecret) missingB2cVars.push('MPESA_CONSUMER_SECRET');
  if (!b2cShortcode) {
    missingB2cVars.push('MPESA_B2C_SHORTCODE');
  } else if (!isValidShortcode(b2cShortcode)) {
    missingB2cVars.push('MPESA_B2C_SHORTCODE (must be 5-7 digits)');
  }
  if (!initiatorName) missingB2cVars.push('MPESA_INITIATOR_NAME');
  if (!securityCredential) missingB2cVars.push('MPESA_SECURITY_CREDENTIAL');
  if (!callbackSecret) missingB2cVars.push('MPESA_CALLBACK_SECRET');
  if (!b2cResultUrl) missingB2cVars.push('MPESA_B2C_RESULT_URL (or HTTPS APP_URL)');
  if (!b2cTimeoutUrl) missingB2cVars.push('MPESA_B2C_TIMEOUT_URL (or HTTPS APP_URL)');

  let callbackUrlDisplay: string | null = null;
  if (stkCallbackUrl) {
    const parsed = new URL(stkCallbackUrl);
    callbackUrlDisplay = `${parsed.origin}${parsed.pathname}`;
  }

  return {
    environment,
    stkConfigured: missingStkVars.length === 0,
    b2cConfigured: missingB2cVars.length === 0,
    callbackSecretConfigured: Boolean(callbackSecret),
    callbackUrlReady: Boolean(stkCallbackUrl),
    callbackUrlDisplay,
    shortcodeMasked: maskShortcode(shortcode || b2cShortcode),
    missingStkVars,
    missingB2cVars,
  };
}

export function formatDarajaTimestamp(date: Date = new Date()): string {
  const eatDate = new Date(date.getTime() + KENYA_OFFSET_MS);
  const yyyy = String(eatDate.getUTCFullYear());
  const mm = String(eatDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(eatDate.getUTCDate()).padStart(2, '0');
  const hh = String(eatDate.getUTCHours()).padStart(2, '0');
  const min = String(eatDate.getUTCMinutes()).padStart(2, '0');
  const ss = String(eatDate.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}${hh}${min}${ss}`;
}

export function buildStkPassword(
  shortcode: string,
  passkey: string,
  timestamp: string
): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`, 'utf8').toString('base64');
}

export function verifyCallbackToken(candidateToken: string | undefined): {
  valid: boolean;
  configured: boolean;
} {
  const secret = envValue('MPESA_CALLBACK_SECRET');
  if (!secret) {
    return { valid: false, configured: false };
  }
  const provided = typeof candidateToken === 'string' ? candidateToken.trim() : '';
  if (!provided) {
    return { valid: false, configured: true };
  }
  const expectedDigest = crypto.createHash('sha256').update(secret, 'utf8').digest();
  const actualDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  return {
    configured: true,
    valid: crypto.timingSafeEqual(expectedDigest, actualDigest),
  };
}

export function resetDarajaTokenCache(): void {
  cachedToken = null;
}

async function getDarajaAccessToken(): Promise<string> {
  const environment = getMpesaEnvironment();
  const consumerKey = envValue('MPESA_CONSUMER_KEY');
  const consumerSecret = envValue('MPESA_CONSUMER_SECRET');
  if (!consumerKey || !consumerSecret) {
    throw new Error('M-Pesa consumer credentials are not configured on the server.');
  }

  const cacheScope = `${environment}:${consumerKey.slice(0, 6)}`;
  if (cachedToken && cachedToken.envKey === cacheScope && Date.now() < cachedToken.expiresAtMs) {
    return cachedToken.token;
  }

  const baseUrl = getDarajaBaseUrl(environment);
  const basicAuth = Buffer.from(`${consumerKey}:${consumerSecret}`, 'utf8').toString('base64');
  const response = await fetch(
    `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    {
      method: 'GET',
      headers: {
        Authorization: `Basic ${basicAuth}`,
      },
      signal: AbortSignal.timeout(15_000),
    }
  );

  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: string;
    errorMessage?: string;
  };

  if (!response.ok || !payload.access_token) {
    console.warn(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        component: 'mpesa-daraja',
        event: 'mpesa_oauth_rejected',
        environment,
        httpStatus: response.status,
      })
    );
    throw new Error(
      payload.errorMessage || `Safaricom Daraja OAuth failed (${response.status}).`
    );
  }

  const expiresInSec = Math.max(120, Number(payload.expires_in) || 3599);
  cachedToken = {
    token: payload.access_token,
    expiresAtMs: Date.now() + (expiresInSec - 60) * 1000,
    envKey: cacheScope,
  };
  return payload.access_token;
}

export async function testDarajaOAuthConnection(requestOrigin?: string): Promise<{
  ok: boolean;
  environment: MpesaEnvironment;
  message: string;
}> {
  const status = getMpesaDarajaStatus(requestOrigin);
  if (!envValue('MPESA_CONSUMER_KEY') || !envValue('MPESA_CONSUMER_SECRET')) {
    return {
      ok: false,
      environment: status.environment,
      message: 'MPESA_CONSUMER_KEY or MPESA_CONSUMER_SECRET is missing.',
    };
  }
  try {
    resetDarajaTokenCache();
    await getDarajaAccessToken();
    return {
      ok: true,
      environment: status.environment,
      message: `Authenticated with Safaricom Daraja (${status.environment}) OAuth API.`,
    };
  } catch (error) {
    return {
      ok: false,
      environment: status.environment,
      message:
        error instanceof Error ? error.message : 'Safaricom Daraja OAuth check failed.',
    };
  }
}

export async function initiateStkPush(params: {
  amount: number;
  msisdn: string;
  accountReference?: string;
  transactionDesc?: string;
  requestOrigin?: string;
}): Promise<{
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
  responseDescription: string;
}> {
  const status = getMpesaDarajaStatus(params.requestOrigin);
  if (!status.stkConfigured) {
    throw new Error(
      `Safaricom M-Pesa STK Push is missing server configuration: ${status.missingStkVars.join(', ')}.`
    );
  }

  const shortcode = envValue('MPESA_SHORTCODE');
  const passkey = envValue('MPESA_PASSKEY');
  const callbackSecret = envValue('MPESA_CALLBACK_SECRET');
  const rawCallbackUrl = resolveHttpsUrl(
    envValue('MPESA_CALLBACK_URL'),
    '/api/payments/callback',
    params.requestOrigin
  );
  if (!rawCallbackUrl) {
    throw new Error('M-Pesa STK callback URL must be a valid HTTPS URL.');
  }

  const txType =
    envValue('MPESA_TRANSACTION_TYPE') === 'CustomerBuyGoodsOnline'
      ? 'CustomerBuyGoodsOnline'
      : 'CustomerPayBillOnline';
  const partyB = envValue('MPESA_PARTY_B') || shortcode;
  const timestamp = formatDarajaTimestamp();
  const password = buildStkPassword(shortcode, passkey, timestamp);
  const accessToken = await getDarajaAccessToken();
  const baseUrl = getDarajaBaseUrl(status.environment);

  const body = {
    BusinessShortCode: shortcode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: txType,
    Amount: Math.round(params.amount),
    PartyA: params.msisdn,
    PartyB: partyB,
    PhoneNumber: params.msisdn,
    CallBackURL: appendCallbackToken(rawCallbackUrl, callbackSecret),
    AccountReference: (params.accountReference || 'BetMtaani').slice(0, 12),
    TransactionDesc: (params.transactionDesc || 'Bet Mtaani Deposit').slice(0, 20),
  };

  const response = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await response.json().catch(() => ({}))) as {
    MerchantRequestID?: string;
    CheckoutRequestID?: string;
    ResponseCode?: string;
    ResponseDescription?: string;
    CustomerMessage?: string;
    errorMessage?: string;
  };

  if (!response.ok || data.ResponseCode !== '0' || !data.CheckoutRequestID) {
    console.warn(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        component: 'mpesa-daraja',
        event: 'mpesa_stk_push_rejected',
        environment: status.environment,
        httpStatus: response.status,
        responseCode: data.ResponseCode ?? null,
        shortcodeMasked: status.shortcodeMasked,
        maskedPhone: maskKenyanMsisdn(params.msisdn),
      })
    );
    const rawMsg =
      data.errorMessage ||
      data.ResponseDescription ||
      `M-Pesa STK Push request rejected (${response.status}).`;
    if (/BusinessShortCode/i.test(rawMsg)) {
      throw new Error(
        `Safaricom rejected BusinessShortCode (${status.shortcodeMasked ?? 'unset'}) in ${status.environment} mode: ${rawMsg}. Verify MPESA_SHORTCODE is 174379 for Daraja sandbox (or your approved Paybill/Till in production) and MPESA_PARTY_B is unset or matching.`
      );
    }
    throw new Error(rawMsg);
  }

  console.info(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      component: 'mpesa-daraja',
      event: 'mpesa_stk_push_accepted',
      environment: status.environment,
      checkoutRequestId: data.CheckoutRequestID,
      merchantRequestId: data.MerchantRequestID || null,
      amount: Math.round(params.amount),
      maskedPhone: maskKenyanMsisdn(params.msisdn),
      callbackUrl: status.callbackUrlDisplay,
    })
  );

  return {
    merchantRequestId: data.MerchantRequestID || '',
    checkoutRequestId: data.CheckoutRequestID,
    customerMessage:
      data.CustomerMessage || 'Success. Request accepted for processing.',
    responseDescription: data.ResponseDescription || 'Accepted',
  };
}

export async function queryStkPushStatus(
  checkoutRequestId: string,
  requestOrigin?: string
): Promise<{
  state: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  resultCode: number | null;
  resultDesc: string;
}> {
  const status = getMpesaDarajaStatus(requestOrigin);
  if (!status.stkConfigured) {
    throw new Error('M-Pesa STK Push is not configured on this server.');
  }

  const shortcode = envValue('MPESA_SHORTCODE');
  const passkey = envValue('MPESA_PASSKEY');
  const timestamp = formatDarajaTimestamp();
  const password = buildStkPassword(shortcode, passkey, timestamp);
  const accessToken = await getDarajaAccessToken();
  const baseUrl = getDarajaBaseUrl(status.environment);

  const response = await fetch(`${baseUrl}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ResponseCode?: string;
    ResponseDescription?: string;
    ResultCode?: string | number;
    ResultDesc?: string;
    errorCode?: string;
    errorMessage?: string;
  };

  // Daraja returns errorCode 500.001.1001 while the prompt is still awaiting PIN entry
  if (data.errorCode === '500.001.1001') {
    return {
      state: 'PENDING',
      resultCode: null,
      resultDesc: data.errorMessage || 'Transaction is still being processed on handset.',
    };
  }

  if (!response.ok) {
    return {
      state: 'PENDING',
      resultCode: null,
      resultDesc: data.errorMessage || 'Awaiting M-Pesa confirmation callback.',
    };
  }

  if (data.ResultCode === undefined || data.ResultCode === null) {
    return {
      state: 'PENDING',
      resultCode: null,
      resultDesc: data.ResponseDescription || 'Awaiting customer PIN confirmation.',
    };
  }

  const code = Number(data.ResultCode);
  const rawDesc = String(data.ResultDesc || data.ResponseDescription || '');
  if (code === 0) {
    return {
      state: 'COMPLETED',
      resultCode: 0,
      resultDesc: formatDarajaResultMessage(0, rawDesc),
    };
  }
  if (code === 1032) {
    return {
      state: 'CANCELLED',
      resultCode: 1032,
      resultDesc: formatDarajaResultMessage(1032, rawDesc),
    };
  }
  if (code === 4999) {
    return { state: 'PENDING', resultCode: 4999, resultDesc: rawDesc || 'Still processing.' };
  }
  const normalizedCode = Number.isFinite(code) ? code : -1;
  return {
    state: 'FAILED',
    resultCode: normalizedCode,
    resultDesc: formatDarajaResultMessage(normalizedCode, rawDesc),
  };
}

export async function initiateB2CPayout(params: {
  amount: number;
  msisdn: string;
  originatorConversationId: string;
  remarks?: string;
  occasion?: string;
  requestOrigin?: string;
}): Promise<{
  conversationId: string;
  originatorConversationId: string;
  responseDescription: string;
}> {
  const status = getMpesaDarajaStatus(params.requestOrigin);
  if (!status.b2cConfigured) {
    throw new Error(
      `Safaricom M-Pesa B2C is missing server configuration: ${status.missingB2cVars.join(', ')}.`
    );
  }

  const shortcode = envValue('MPESA_B2C_SHORTCODE') || envValue('MPESA_SHORTCODE');
  const initiatorName = envValue('MPESA_INITIATOR_NAME');
  const securityCredential = envValue('MPESA_SECURITY_CREDENTIAL');
  const callbackSecret = envValue('MPESA_CALLBACK_SECRET');
  const commandIdRaw = envValue('MPESA_B2C_COMMAND_ID');
  const commandId =
    commandIdRaw === 'SalaryPayment' || commandIdRaw === 'PromotionPayment'
      ? commandIdRaw
      : 'BusinessPayment';

  const resultUrl = resolveHttpsUrl(
    envValue('MPESA_B2C_RESULT_URL'),
    '/api/mpesa/b2c/result',
    params.requestOrigin
  );
  const timeoutUrl = resolveHttpsUrl(
    envValue('MPESA_B2C_TIMEOUT_URL'),
    '/api/mpesa/b2c/timeout',
    params.requestOrigin
  );
  if (!resultUrl || !timeoutUrl) {
    throw new Error('M-Pesa B2C ResultURL and QueueTimeOutURL must be valid HTTPS URLs.');
  }

  const accessToken = await getDarajaAccessToken();
  const baseUrl = getDarajaBaseUrl(status.environment);

  const response = await fetch(`${baseUrl}/mpesa/b2c/v3/paymentrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      OriginatorConversationID: params.originatorConversationId,
      InitiatorName: initiatorName,
      SecurityCredential: securityCredential,
      CommandID: commandId,
      Amount: Math.round(params.amount),
      PartyA: shortcode,
      PartyB: params.msisdn,
      Remarks: (params.remarks || 'Bet Mtaani Payout').slice(0, 100),
      QueueTimeOutURL: appendCallbackToken(timeoutUrl, callbackSecret),
      ResultURL: appendCallbackToken(resultUrl, callbackSecret),
      Occasion: (params.occasion || 'Payout').slice(0, 100),
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ConversationID?: string;
    OriginatorConversationID?: string;
    ResponseCode?: string;
    ResponseDescription?: string;
    errorMessage?: string;
  };

  if (!response.ok || data.ResponseCode !== '0') {
    throw new Error(
      data.errorMessage ||
        data.ResponseDescription ||
        `M-Pesa B2C payout request rejected (${response.status}).`
    );
  }

  return {
    conversationId: data.ConversationID || '',
    originatorConversationId:
      data.OriginatorConversationID || params.originatorConversationId,
    responseDescription: data.ResponseDescription || 'Accepted for B2C disbursement',
  };
}

export interface ParsedStkCallback {
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  amount: number | null;
  mpesaReceiptNumber: string | null;
  transactionDate: string | null;
  phoneNumber: string | null;
}

export function doesCallbackPhoneMatch(
  expectedMsisdn: string,
  callbackPhone: string | null
): boolean {
  if (!expectedMsisdn || !callbackPhone) return false;
  const trimmed = callbackPhone.trim();
  if (!trimmed) return false;

  const normalized = normalizeKenyanMsisdn(trimmed);
  if (normalized.ok) {
    return normalized.msisdn === expectedMsisdn;
  }

  if (trimmed.includes('*')) {
    return trimmed === maskKenyanMsisdn(expectedMsisdn);
  }

  if (/^[a-f0-9]{64}$/i.test(trimmed)) {
    const expectedHash = crypto
      .createHash('sha256')
      .update(expectedMsisdn, 'utf8')
      .digest('hex');
    return crypto.timingSafeEqual(
      Buffer.from(expectedHash, 'hex'),
      Buffer.from(trimmed.toLowerCase(), 'hex')
    );
  }

  return false;
}

export function parseStkCallbackPayload(payload: unknown): ParsedStkCallback | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const body = (payload as { Body?: unknown }).Body;
  if (typeof body !== 'object' || body === null) return null;
  const stk = (body as { stkCallback?: unknown }).stkCallback;
  if (typeof stk !== 'object' || stk === null) return null;

  const cb = stk as {
    MerchantRequestID?: unknown;
    CheckoutRequestID?: unknown;
    ResultCode?: unknown;
    ResultDesc?: unknown;
    CallbackMetadata?: { Item?: Array<{ Name?: unknown; Value?: unknown }> };
  };

  const rawResultCode = cb.ResultCode;
  const parsedResultCode =
    typeof rawResultCode === 'number'
      ? rawResultCode
      : typeof rawResultCode === 'string' && rawResultCode.trim() !== ''
        ? Number(rawResultCode)
        : Number.NaN;

  if (
    typeof cb.CheckoutRequestID !== 'string' ||
    !cb.CheckoutRequestID ||
    !Number.isFinite(parsedResultCode)
  ) {
    return null;
  }

  let amount: number | null = null;
  let mpesaReceiptNumber: string | null = null;
  let transactionDate: string | null = null;
  let phoneNumber: string | null = null;

  const items = Array.isArray(cb.CallbackMetadata?.Item)
    ? cb.CallbackMetadata.Item
    : [];
  for (const item of items) {
    if (item?.Name === 'Amount' && item.Value !== undefined && item.Value !== null) {
      const numericAmount = Number(item.Value);
      if (Number.isFinite(numericAmount)) {
        amount = numericAmount;
      }
    } else if (item?.Name === 'MpesaReceiptNumber' && item.Value !== undefined) {
      mpesaReceiptNumber = String(item.Value).trim();
    } else if (item?.Name === 'TransactionDate' && item.Value !== undefined) {
      transactionDate = String(item.Value).trim();
    } else if (item?.Name === 'PhoneNumber' && item.Value !== undefined) {
      phoneNumber = String(item.Value).trim();
    }
  }

  return {
    merchantRequestId:
      typeof cb.MerchantRequestID === 'string' ? cb.MerchantRequestID : '',
    checkoutRequestId: cb.CheckoutRequestID,
    resultCode: parsedResultCode,
    resultDesc: typeof cb.ResultDesc === 'string' ? cb.ResultDesc : '',
    amount,
    mpesaReceiptNumber,
    transactionDate,
    phoneNumber,
  };
}

export interface ParsedB2CCallback {
  originatorConversationId: string;
  conversationId: string;
  transactionId: string | null;
  resultCode: number;
  resultDesc: string;
}

export function parseB2CResultPayload(payload: unknown): ParsedB2CCallback | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const result = (payload as { Result?: unknown }).Result;
  if (typeof result !== 'object' || result === null) return null;

  const r = result as {
    OriginatorConversationID?: unknown;
    ConversationID?: unknown;
    TransactionID?: unknown;
    ResultCode?: unknown;
    ResultDesc?: unknown;
  };

  if (
    typeof r.OriginatorConversationID !== 'string' &&
    typeof r.ConversationID !== 'string'
  ) {
    return null;
  }

  const code = Number(r.ResultCode);
  return {
    originatorConversationId:
      typeof r.OriginatorConversationID === 'string' ? r.OriginatorConversationID : '',
    conversationId: typeof r.ConversationID === 'string' ? r.ConversationID : '',
    transactionId: typeof r.TransactionID === 'string' ? r.TransactionID : null,
    resultCode: Number.isFinite(code) ? code : -1,
    resultDesc: typeof r.ResultDesc === 'string' ? r.ResultDesc : '',
  };
}

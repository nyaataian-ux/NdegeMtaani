import type { LottoRoundOutcome } from '../games/lotto/lottoEngine';
import type { SpinRoundOutcome } from '../games/wheel/wheelEngine';
import type {
  AdminOverviewData,
  ConfigChangeLog,
  DemoConfig,
  FootballConfig,
  FootballSelection,
  FootballStateSnapshot,
  MissionId,
  MissionsSnapshot,
  MpesaCallbackRecord,
  MpesaDarajaStatus,
  MpesaDepositRecord,
  SimulatedWithdrawalRequest,
  WalletState,
} from '../types';

export interface PublicCrashRound {
  roundId: string;
  stake: number;
  autoCashOut: number | null;
  status: 'IDLE' | 'RUNNING' | 'CASHED_OUT' | 'CRASHED';
  settled: boolean;
  cashoutMultiplier: number | null;
  crashPoint: number | null;
  demoReturn: number;
  netChange: number;
  startedAtMs: number;
  settledAtIso: string | null;
  currentMultiplier: number;
}

export interface AppBootstrapState {
  wallet: WalletState;
  config: DemoConfig;
  configLogs: ConfigChangeLog[];
  withdrawals: SimulatedWithdrawalRequest[];
  mpesaDeposits: MpesaDepositRecord[];
  mpesaStatus: MpesaDarajaStatus;
  activeCrash: PublicCrashRound | null;
  missions: MissionsSnapshot;
  football: FootballStateSnapshot;
}

export interface FootballApiState {
  state: FootballStateSnapshot;
  wallet: WalletState;
  config: FootballConfig;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  adminToken?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminToken) {
    headers.set('Authorization', `Bearer ${adminToken}`);
  }

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let parsed: unknown = {};
  let jsonValid = false;
  if (text) {
    try {
      parsed = JSON.parse(text);
      jsonValid = true;
    } catch {
      parsed = { error: text };
    }
  }

  if (!response.ok) {
    const errMsg =
      typeof (parsed as { error?: unknown })?.error === 'string'
        ? (parsed as { error: string }).error
        : `Request failed (${response.status})`;
    throw new Error(errMsg);
  }

  if (text && !jsonValid) {
    throw new Error('Unexpected non-JSON response from server.');
  }

  const parsedObj = parsed as { ok?: unknown; error?: unknown };
  if (parsedObj && typeof parsedObj === 'object') {
    if (parsedObj.ok === false || typeof parsedObj.error === 'string') {
      throw new Error(
        typeof parsedObj.error === 'string' && parsedObj.error.trim()
          ? parsedObj.error
          : 'Request failed.'
      );
    }
  }

  return parsed as T;
}

export function fetchAppState(): Promise<AppBootstrapState> {
  return apiRequest<AppBootstrapState>('/api/state');
}

export function postTopUpDemo(
  amount: number,
  phoneRef?: string
): Promise<{ ok: true; wallet: WalletState }> {
  return apiRequest('/api/wallet/topup', {
    method: 'POST',
    body: JSON.stringify({ amount, phoneRef }),
  });
}

export function postRequestWithdrawal(
  amount: number,
  accountRef: string
): Promise<{
  ok: true;
  wallet: WalletState;
  request: SimulatedWithdrawalRequest;
  withdrawals: SimulatedWithdrawalRequest[];
}> {
  return apiRequest('/api/wallet/withdraw', {
    method: 'POST',
    body: JSON.stringify({ amount, accountRef }),
  });
}

export function postResetWallet(): Promise<{
  ok: true;
  wallet: WalletState;
  withdrawals: SimulatedWithdrawalRequest[];
}> {
  return apiRequest('/api/wallet/reset', { method: 'POST' });
}

export function fetchMpesaStatus(): Promise<MpesaDarajaStatus> {
  return apiRequest('/api/mpesa/status');
}

export function postMpesaStkPush(
  amount: number,
  phone: string
): Promise<{
  ok: true;
  deposit: MpesaDepositRecord;
  wallet: WalletState;
}> {
  return apiRequest('/api/mpesa/stkpush', {
    method: 'POST',
    body: JSON.stringify({ amount, phone }),
  });
}

export function fetchPaymentStatusSummary(): Promise<{
  daraja: MpesaDarajaStatus;
  recentDeposits: MpesaDepositRecord[];
  recentCallbacks: MpesaCallbackRecord[];
}> {
  return apiRequest('/api/payments/status');
}

export function fetchMpesaStkStatus(checkoutRequestId: string): Promise<{
  ok: true;
  deposit: MpesaDepositRecord;
  lastCallback?: MpesaCallbackRecord | null;
  wallet: WalletState;
}> {
  return apiRequest(
    `/api/payments/status/${encodeURIComponent(checkoutRequestId)}`
  );
}

export function postSpinWheel(
  stake: number
): Promise<{
  ok: true;
  wallet: WalletState;
  outcome: SpinRoundOutcome;
  missions: MissionsSnapshot;
}> {
  return apiRequest('/api/games/wheel/spin', {
    method: 'POST',
    body: JSON.stringify({ stake }),
  });
}

export function postStartCrash(
  stake: number,
  autoCashOut: number | null
): Promise<{ ok: true; wallet: WalletState; round: PublicCrashRound }> {
  return apiRequest('/api/games/crash/start', {
    method: 'POST',
    body: JSON.stringify({ stake, autoCashOut }),
  });
}

export function postTickCrash(): Promise<{
  ok: true;
  wallet: WalletState;
  round: PublicCrashRound | null;
  settled: boolean;
  missions: MissionsSnapshot;
}> {
  return apiRequest('/api/games/crash/tick', { method: 'POST' });
}

export function postCashoutCrash(): Promise<{
  ok: true;
  wallet: WalletState;
  round: PublicCrashRound;
  missions: MissionsSnapshot;
}> {
  return apiRequest('/api/games/crash/cashout', { method: 'POST' });
}

export function postDrawLotto(
  selectedNumbers: number[]
): Promise<{
  ok: true;
  wallet: WalletState;
  outcome: LottoRoundOutcome;
  missions: MissionsSnapshot;
}> {
  return apiRequest('/api/games/lotto/draw', {
    method: 'POST',
    body: JSON.stringify({ selectedNumbers }),
  });
}

export function fetchFootballState(): Promise<FootballApiState> {
  return apiRequest('/api/games/football/state');
}

export function postFootballBet(
  matchId: string,
  selection: FootballSelection,
  stake: number
): Promise<{
  ok: true;
  wallet: WalletState;
  state: FootballStateSnapshot;
}> {
  return apiRequest('/api/games/football/bets', {
    method: 'POST',
    body: JSON.stringify({ matchId, selection, stake }),
  });
}

export function postClaimMission(
  missionId: MissionId
): Promise<{
  ok: true;
  wallet: WalletState;
  missions: MissionsSnapshot;
  reward: number;
  title: string;
}> {
  return apiRequest(`/api/missions/${encodeURIComponent(missionId)}/claim`, {
    method: 'POST',
  });
}

// --- Admin Client APIs ---

export function fetchAdminStatus(): Promise<{ configured: boolean; viaEnv: boolean }> {
  return apiRequest('/api/admin/status');
}

export function postAdminClaim(passcode: string): Promise<{ token: string }> {
  return apiRequest('/api/admin/claim', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export function postAdminLogin(passcode: string): Promise<{ token: string }> {
  return apiRequest('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export function fetchAdminOverview(adminToken: string): Promise<AdminOverviewData> {
  return apiRequest('/api/admin/overview', {}, adminToken);
}

export function postReviewWithdrawal(
  adminToken: string,
  id: string,
  action: 'APPROVE' | 'REJECT',
  adminNote?: string
): Promise<AdminOverviewData> {
  return apiRequest(
    `/api/admin/withdrawals/${encodeURIComponent(id)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ action, adminNote }),
    },
    adminToken
  );
}

export function putAdminConfig(
  adminToken: string,
  config: DemoConfig,
  summary: string
): Promise<AdminOverviewData> {
  return apiRequest(
    '/api/admin/config',
    {
      method: 'PUT',
      body: JSON.stringify({ config, summary }),
    },
    adminToken
  );
}

export function postAdminWalletReset(adminToken: string): Promise<AdminOverviewData> {
  return apiRequest('/api/admin/wallet/reset', { method: 'POST' }, adminToken);
}

export function postAdminMpesaTestAuth(adminToken: string): Promise<{
  ok: boolean;
  environment: 'sandbox' | 'production';
  message: string;
}> {
  return apiRequest('/api/admin/mpesa/test-auth', { method: 'POST' }, adminToken);
}

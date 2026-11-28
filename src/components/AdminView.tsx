import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  AD_SLOT_DEFINITIONS,
  getDefaultAdSlots,
  validateAdSlots,
} from '../ads/adConfig';
import {
  DEFAULT_FOOTBALL_CONFIG,
  validateFootballConfig,
} from '../games/football/footballEngine';
import {
  fetchAdminOverview,
  fetchAdminStatus,
  fetchMpesaStkStatus,
  postAdminClaim,
  postAdminLogin,
  postAdminMpesaTestAuth,
  postAdminWalletReset,
  postReviewWithdrawal,
  putAdminConfig,
} from '../api/spinxClient';
import type {
  AdSlotConfig,
  AdSlotId,
  AdSlots,
  AdminOverviewData,
  DemoConfig,
  FootballConfig,
} from '../types';
import { MpesaMark } from './MpesaMark';

interface AdminViewProps {
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
  onSyncPublicState: (data: {
    wallet: AdminOverviewData['wallet'];
    config: AdminOverviewData['config'];
    configLogs: AdminOverviewData['configLogs'];
    withdrawals: AdminOverviewData['withdrawals'];
    mpesaDeposits?: AdminOverviewData['mpesaDeposits'];
    mpesaStatus?: AdminOverviewData['mpesaStatus'];
  }) => void;
}

export function AdminView({
  adminToken,
  onSetAdminToken,
  onSyncPublicState,
}: AdminViewProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<{
    configured: boolean;
    viaEnv: boolean;
  } | null>(null);

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyWithdrawalId, setBusyWithdrawalId] = useState<string | null>(null);
  const [noteByWithdrawal, setNoteByWithdrawal] = useState<Record<string, string>>({});
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [testingDarajaOAuth, setTestingDarajaOAuth] = useState(false);
  const [darajaOAuthResult, setDarajaOAuthResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Editable config fields synced when overview loads
  const [initialBalInput, setInitialBalInput] = useState('10000');
  const [lottoCostInput, setLottoCostInput] = useState('0');
  const [reminderInput, setReminderInput] = useState('20');
  const [footballDurationInput, setFootballDurationInput] = useState(
    String(DEFAULT_FOOTBALL_CONFIG.durationSeconds)
  );
  const [footballIntervalInput, setFootballIntervalInput] = useState(
    String(DEFAULT_FOOTBALL_CONFIG.scheduleIntervalSeconds)
  );
  const [footballBreakInput, setFootballBreakInput] = useState(
    String(DEFAULT_FOOTBALL_CONFIG.betweenMatchBreakSeconds)
  );
  const [footballCutoffInput, setFootballCutoffInput] = useState(
    String(DEFAULT_FOOTBALL_CONFIG.marketCutoffSeconds)
  );
  const [footballInPlayEnabled, setFootballInPlayEnabled] = useState(
    DEFAULT_FOOTBALL_CONFIG.inPlayEnabled
  );
  const [footballLeagueNamesInput, setFootballLeagueNamesInput] = useState(
    DEFAULT_FOOTBALL_CONFIG.leagueNames.join('\n')
  );
  const [adSlots, setAdSlots] = useState<AdSlots>(() => getDefaultAdSlots());

  const syncConfigInputs = useCallback((cfg: DemoConfig) => {
    setInitialBalInput(String(cfg.initialBalance));
    setLottoCostInput(String(cfg.lottoEntryCost));
    setReminderInput(String(cfg.sessionReminderMinutes));
    setFootballDurationInput(String(cfg.football.durationSeconds));
    setFootballIntervalInput(String(cfg.football.scheduleIntervalSeconds));
    setFootballBreakInput(String(cfg.football.betweenMatchBreakSeconds));
    setFootballCutoffInput(String(cfg.football.marketCutoffSeconds));
    setFootballInPlayEnabled(cfg.football.inPlayEnabled);
    setFootballLeagueNamesInput(cfg.football.leagueNames.join('\n'));
    setAdSlots(cfg.adSlots);
  }, []);

  const updateAdSlot = (id: AdSlotId, patch: Partial<AdSlotConfig>) => {
    setAdSlots((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));
  };

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const s = await fetchAdminStatus();
      setAuthStatus(s);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to reach Admin status API.'
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadOverview = useCallback(
    async (token: string) => {
      setLoadingOverview(true);
      setActionError(null);
      try {
        const data = await fetchAdminOverview(token);
        setOverview(data);
        syncConfigInputs(data.config);
        onSyncPublicState({
          wallet: data.wallet,
          config: data.config,
          configLogs: data.configLogs,
          withdrawals: data.withdrawals,
          mpesaDeposits: data.mpesaDeposits,
          mpesaStatus: data.mpesaStatus,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load Admin overview.';
        if (msg.toLowerCase().includes('authorization') || msg.toLowerCase().includes('token')) {
          onSetAdminToken(null);
          setOverview(null);
        }
        setActionError(msg);
      } finally {
        setLoadingOverview(false);
      }
    },
    [onSetAdminToken, onSyncPublicState, syncConfigInputs]
  );

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (adminToken) {
      void loadOverview(adminToken);
    }
  }, [adminToken, loadOverview]);

  const handleClaim = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passcode.trim().length < 8) {
      setAuthError('Passcode must be at least 8 characters.');
      return;
    }
    if (passcode !== confirmPasscode) {
      setAuthError('Passcodes do not match.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await postAdminClaim(passcode);
      setPasscode('');
      setConfirmPasscode('');
      onSetAdminToken(res.token);
      setAuthStatus({ configured: true, viaEnv: false });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to initialize Admin.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await postAdminLogin(passcode);
      setPasscode('');
      onSetAdminToken(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid Admin passcode.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleReviewWithdrawal = async (
    id: string,
    action: 'APPROVE' | 'REJECT'
  ) => {
    if (!adminToken) return;
    setBusyWithdrawalId(id);
    setActionError(null);
    setActionNotice(null);
    try {
      const data = await postReviewWithdrawal(
        adminToken,
        id,
        action,
        noteByWithdrawal[id]
      );
      setOverview(data);
      onSyncPublicState({
        wallet: data.wallet,
        config: data.config,
        configLogs: data.configLogs,
        withdrawals: data.withdrawals,
        mpesaDeposits: data.mpesaDeposits,
        mpesaStatus: data.mpesaStatus,
      });
      setActionNotice(
        action === 'APPROVE'
          ? data.mpesaStatus.b2cConfigured
            ? 'Withdrawal approved and dispatched to Safaricom M-Pesa B2C.'
            : 'Withdrawal approved in demo ledger (B2C credentials not configured).'
          : 'Withdrawal rejected and Ksh refunded to player balance.'
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not update withdrawal.'
      );
    } finally {
      setBusyWithdrawalId(null);
    }
  };

  const handleSaveServerConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken || !overview) return;
    setActionError(null);
    setActionNotice(null);

    const initialBalance = Number(initialBalInput);
    const lottoEntryCost = Number(lottoCostInput);
    const sessionReminderMinutes = Number(reminderInput);
    const football: FootballConfig = {
      durationSeconds: Number(footballDurationInput),
      scheduleIntervalSeconds: Number(footballIntervalInput),
      betweenMatchBreakSeconds: Number(footballBreakInput),
      marketCutoffSeconds: Number(footballCutoffInput),
      inPlayEnabled: footballInPlayEnabled,
      leagueNames: footballLeagueNamesInput
        .split(/\r?\n/)
        .map((name) => name.trim())
        .filter(Boolean),
    };
    const footballValidation = validateFootballConfig(football);
    if (!footballValidation.valid) {
      setActionError(footballValidation.error);
      return;
    }

    const nextConfig: DemoConfig = {
      ...overview.config,
      initialBalance,
      lottoEntryCost,
      sessionReminderMinutes,
      football,
    };

    try {
      const data = await putAdminConfig(
        adminToken,
        nextConfig,
        `Admin updated backend and virtual football settings (${football.durationSeconds}s matches)`
      );
      setOverview(data);
      syncConfigInputs(data.config);
      onSyncPublicState({
        wallet: data.wallet,
        config: data.config,
        configLogs: data.configLogs,
        withdrawals: data.withdrawals,
        mpesaDeposits: data.mpesaDeposits,
        mpesaStatus: data.mpesaStatus,
      });
      setActionNotice('Server demo configuration saved.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save server config.');
    }
  };

  const handleSaveAdSlots = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken || !overview) return;
    setActionError(null);
    setActionNotice(null);

    const validation = validateAdSlots(adSlots);
    if (!validation.valid) {
      setActionError(validation.error);
      return;
    }

    try {
      const data = await putAdminConfig(
        adminToken,
        { ...overview.config, adSlots },
        'Admin updated lobby advert placements'
      );
      setOverview(data);
      syncConfigInputs(data.config);
      onSyncPublicState({
        wallet: data.wallet,
        config: data.config,
        configLogs: data.configLogs,
        withdrawals: data.withdrawals,
        mpesaDeposits: data.mpesaDeposits,
        mpesaStatus: data.mpesaStatus,
      });
      setActionNotice('Advert placements saved and published to the lobby.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save advert placements.');
    }
  };

  const handleAdminResetWallet = async () => {
    if (!adminToken) return;
    setActionError(null);
    setActionNotice(null);
    try {
      const data = await postAdminWalletReset(adminToken);
      setOverview(data);
      onSyncPublicState({
        wallet: data.wallet,
        config: data.config,
        configLogs: data.configLogs,
        withdrawals: data.withdrawals,
        mpesaDeposits: data.mpesaDeposits,
        mpesaStatus: data.mpesaStatus,
      });
      setConfirmResetOpen(false);
      setActionNotice('Server Ksh wallet and simulated queue reset cleanly.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reset server wallet.');
    }
  };

  const handleTestDarajaOAuth = async () => {
    if (!adminToken) return;
    setTestingDarajaOAuth(true);
    setDarajaOAuthResult(null);
    try {
      const res = await postAdminMpesaTestAuth(adminToken);
      setDarajaOAuthResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setDarajaOAuthResult({
        ok: false,
        message: err instanceof Error ? err.message : 'OAuth verification failed.',
      });
    } finally {
      setTestingDarajaOAuth(false);
    }
  };

  if (!adminToken) {
    return (
      <div className="mx-auto max-w-lg py-6">
        <div className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-sm">
          <div className="flex items-center justify-between bg-[#373D47] px-5 py-3.5 text-white">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#FDE047]" aria-hidden="true" />
              <h1 className="font-display text-base font-bold">
                Bet Mtaani Owner & Admin Console
              </h1>
            </div>
            <span className="text-xs text-white/80">Protected Session</span>
          </div>

          <div className="p-6 space-y-5">
            {statusLoading ? (
              <p className="text-sm text-[#4B5563]">Checking Admin security status...</p>
            ) : authStatus && !authStatus.configured ? (
              <form onSubmit={handleClaim} className="space-y-4">
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs text-[#166534] leading-relaxed">
                  <strong>First-run Admin setup:</strong> Create your owner Admin passcode
                  (at least 8 characters). Once claimed, this setup locks permanently and
                  is stored as a salted hash on the backend.
                </div>

                <div>
                  <label
                    htmlFor="admin-claim-pass"
                    className="block text-xs font-semibold text-[#111827]"
                  >
                    Create Admin Passcode
                  </label>
                  <input
                    id="admin-claim-pass"
                    type="password"
                    autoComplete="new-password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="mt-1.5 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#111827] focus:border-[#159E0D] focus:bg-white focus:outline-none min-h-[44px]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-claim-confirm"
                    className="block text-xs font-semibold text-[#111827]"
                  >
                    Confirm Admin Passcode
                  </label>
                  <input
                    id="admin-claim-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Re-enter passcode"
                    className="mt-1.5 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#111827] focus:border-[#159E0D] focus:bg-white focus:outline-none min-h-[44px]"
                  />
                </div>

                {authError && (
                  <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-3 text-sm font-bold text-white hover:bg-[#12850B] disabled:opacity-50 min-h-[46px]"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  <span>{authSubmitting ? 'Setting Up...' : 'Claim Admin Console'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <p className="text-xs leading-relaxed text-[#4B5563]">
                  Enter your Admin passcode to inspect live Ksh round profit (GGR),
                  approve or reject simulated withdrawals, and manage backend settings.
                  {authStatus?.viaEnv
                    ? ' Configured via server environment variable.'
                    : ''}
                </p>

                <div>
                  <label
                    htmlFor="admin-login-pass"
                    className="block text-xs font-semibold text-[#111827]"
                  >
                    Admin Passcode
                  </label>
                  <input
                    id="admin-login-pass"
                    type="password"
                    autoComplete="current-password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter passcode"
                    className="mt-1.5 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#111827] focus:border-[#159E0D] focus:bg-white focus:outline-none min-h-[44px]"
                  />
                </div>

                {authError && (
                  <p className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-3 text-sm font-bold text-white hover:bg-[#12850B] disabled:opacity-50 min-h-[46px]"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>{authSubmitting ? 'Verifying...' : 'Unlock Admin Console'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  const metrics = overview?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#111827] sm:text-3xl">
            Admin Control Console
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Server-authoritative Ksh profit tracking, simulated withdrawal queue,
            and live backend controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview(adminToken)}
            disabled={loadingOverview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D8E2] bg-white px-3.5 py-2 text-xs font-bold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] min-h-[40px]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-bold text-[#DC2626] hover:bg-[#FEF2F2] min-h-[40px]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Server Ledger</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSetAdminToken(null);
              setOverview(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#373D47] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1F242D] min-h-[40px]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lock Admin</span>
          </button>
        </div>
      </div>

      {confirmResetOpen && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs">
          <p className="font-semibold text-[#991B1B]">
            Reset the entire backend Ksh wallet, activity log, and simulated withdrawal
            queue back to {overview?.config.initialBalance.toLocaleString()} Ksh?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="rounded-lg border border-[#D1D8E2] bg-white px-3 py-1.5 font-semibold text-[#374151]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleAdminResetWallet()}
              className="rounded-lg bg-[#DC2626] px-3 py-1.5 font-bold text-white hover:bg-[#B91C1C]"
            >
              Confirm Server Reset
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#DC2626]">
          {actionError}
        </div>
      )}
      {actionNotice && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs font-semibold text-[#159E0D]">
          {actionNotice}
        </div>
      )}

      {metrics && (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E2E7EE] bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-[#4B5563]">
                Simulated House Profit (GGR)
              </p>
              <p
                className={`mt-1 font-mono-tabular text-2xl font-extrabold ${
                  metrics.grossGamingRevenue >= 0 ? 'text-[#159E0D]' : 'text-[#DC2626]'
                }`}
              >
                {metrics.grossGamingRevenue >= 0 ? '+' : '−'}
                {Math.abs(metrics.grossGamingRevenue).toLocaleString()}{' '}
                <span className="text-xs font-bold">Ksh</span>
              </p>
              <p className="mt-1 text-[11px] text-[#6B7280]">
                Observed edge: {metrics.houseEdgePct.toFixed(2)}%
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E7EE] bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-[#4B5563]">Total Stakes Handled</p>
              <p className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#111827]">
                {metrics.totalStaked.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-[#4B5563]">Ksh</span>
              </p>
              <p className="mt-1 text-[11px] text-[#6B7280]">
                Across {metrics.roundCount} settled rounds
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E7EE] bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-[#4B5563]">Returned to Players</p>
              <p className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#111827]">
                {metrics.totalReturned.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-[#4B5563]">Ksh</span>
              </p>
              <p className="mt-1 text-[11px] text-[#6B7280]">
                Sim top-ups: +{metrics.totalTopUpsVolume.toLocaleString()} Ksh
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E7EE] bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-[#4B5563]">
                Simulated Withdrawals Queue
              </p>
              <p className="mt-1 font-mono-tabular text-2xl font-extrabold text-[#D97706]">
                {metrics.pendingWithdrawalsCount} pending
              </p>
              <p className="mt-1 text-[11px] text-[#6B7280]">
                Held: {metrics.pendingWithdrawalsVolume.toLocaleString()} Ksh ·{' '}
                <span
                  className={
                    metrics.ledgerValid ? 'font-bold text-[#159E0D]' : 'font-bold text-[#DC2626]'
                  }
                >
                  {metrics.ledgerValid ? 'Ledger Verified' : 'Ledger Alert'}
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Left: Per-Game Profit Breakdown & Withdrawal Queue */}
            <div className="lg:col-span-7 space-y-6">
              <section className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
                <div className="flex items-center justify-between bg-[#373D47] px-5 py-3 text-white">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
                    <h2 className="font-display text-sm font-bold">
                      Profit & Margin by Game
                    </h2>
                  </div>
                  <span className="text-xs text-white/80">GGR = Stakes − Returns</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-[#E2E7EE] bg-[#F8FAFC] text-xs text-[#4B5563]">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Game</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Rounds</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Staked</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Returned</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Net Profit</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Edge</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF0F4]">
                      {overview.gameBreakdown.map((row) => (
                        <tr key={row.game}>
                          <td className="px-4 py-3 font-semibold text-[#111827]">
                            {row.gameName}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular text-[#4B5563]">
                            {row.rounds}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular text-[#111827]">
                            {row.totalStaked.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular text-[#4B5563]">
                            {row.totalReturned.toLocaleString()}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono-tabular font-bold ${
                              row.grossRevenue >= 0 ? 'text-[#159E0D]' : 'text-[#DC2626]'
                            }`}
                          >
                            {row.grossRevenue >= 0 ? '+' : '−'}
                            {Math.abs(row.grossRevenue).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular text-[#374151]">
                            {row.houseEdgePct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* M-Pesa & Withdrawal Review Queue */}
              <section className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111821] border-t-2 border-[#159E0D] px-5 py-3 text-white">
                  <div className="flex items-center gap-3">
                    <MpesaMark
                      tone="dark"
                      size="compact"
                      tagLabel={
                        overview.mpesaStatus.b2cConfigured
                          ? `B2C ${overview.mpesaStatus.environment.toUpperCase()}`
                          : 'QUEUE'
                      }
                    />
                    <h2 className="font-display text-sm font-bold">
                      M-Pesa Payout Queue (Min 100 Ksh)
                    </h2>
                  </div>
                  <span className="text-xs text-[#94A3B8]">
                    {overview.withdrawals.length} requests
                  </span>
                </div>

                {overview.withdrawals.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">
                    No withdrawal requests yet. Players can submit withdrawal requests
                    (minimum 100 Ksh) from the M-Pesa Cashier.
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF0F4]">
                    {overview.withdrawals.map((w) => (
                      <div key={w.id} className="p-4 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono-tabular text-sm font-extrabold text-[#111827]">
                              {w.amount.toLocaleString()} Ksh
                            </span>
                            <span className="ml-2 font-mono-tabular text-[#4B5563]">
                              Ref: {w.accountRef}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {w.b2cStatus && w.b2cStatus !== 'NOT_SENT' && (
                              <span className="rounded-md bg-[#E0F2FE] px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-[#0369A1]">
                                B2C {w.b2cStatus}
                              </span>
                            )}
                            <span
                              className={`rounded-md px-2 py-0.5 font-mono-tabular text-[11px] font-bold ${
                                w.status === 'PENDING'
                                  ? 'bg-[#FEF3C7] text-[#B45309]'
                                  : w.status === 'APPROVED'
                                    ? 'bg-[#DCFCE7] text-[#15803D]'
                                    : 'bg-[#FEE2E2] text-[#B91C1C]'
                              }`}
                            >
                              {w.status}
                            </span>
                          </div>
                        </div>

                        <p className="text-[11px] text-[#6B7280]">
                          Requested: {new Date(w.createdAt).toLocaleString()}
                          {w.mpesaTransactionId ? ` · Tx: ${w.mpesaTransactionId}` : ''}
                          {w.adminNote ? ` · ${w.adminNote}` : ''}
                        </p>

                        {w.status === 'PENDING' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              type="text"
                              placeholder="Optional review note..."
                              value={noteByWithdrawal[w.id] ?? ''}
                              onChange={(e) =>
                                setNoteByWithdrawal((prev) => ({
                                  ...prev,
                                  [w.id]: e.target.value,
                                }))
                              }
                              className="flex-1 min-w-[160px] rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-[#111827]"
                            />
                            <button
                              type="button"
                              disabled={busyWithdrawalId === w.id}
                              onClick={() => void handleReviewWithdrawal(w.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#159E0D] px-3 py-1.5 font-bold text-white hover:bg-[#12850B] disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {overview.mpesaStatus.b2cConfigured
                                  ? 'Approve & Send M-Pesa B2C'
                                  : 'Approve (Demo)'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={busyWithdrawalId === w.id}
                              onClick={() => void handleReviewWithdrawal(w.id, 'REJECT')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 font-bold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reject & Refund</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right: Server Settings + Safaricom Daraja Readiness */}
            <div className="lg:col-span-5 space-y-6">
              <section className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
                <div className="bg-[#373D47] px-5 py-3 text-white">
                  <h2 className="font-display text-sm font-bold">
                    Backend Parameters (Server-Wide)
                  </h2>
                </div>
                <form onSubmit={handleSaveServerConfig} className="p-5 space-y-4 text-xs">
                  <div>
                    <label
                      htmlFor="admin-cfg-bal"
                      className="block font-semibold text-[#111827]"
                    >
                      Default Wallet Reset Amount (Ksh)
                    </label>
                    <input
                      id="admin-cfg-bal"
                      type="number"
                      min={100}
                      max={1000000}
                      value={initialBalInput}
                      onChange={(e) => setInitialBalInput(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="admin-cfg-lotto"
                        className="block font-semibold text-[#111827]"
                      >
                        Lotto Entry (Ksh)
                      </label>
                      <input
                        id="admin-cfg-lotto"
                        type="number"
                        min={0}
                        max={5000}
                        value={lottoCostInput}
                        onChange={(e) => setLottoCostInput(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="admin-cfg-rem"
                        className="block font-semibold text-[#111827]"
                      >
                        Break Alert (Min)
                      </label>
                      <input
                        id="admin-cfg-rem"
                        type="number"
                        min={0}
                        max={180}
                        value={reminderInput}
                        onChange={(e) => setReminderInput(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                      />
                    </div>
                  </div>
                  <fieldset className="space-y-3 rounded-lg border border-[#E2E7EE] p-3.5">
                    <legend className="px-1 font-bold text-[#111827]">
                      Virtual Football Scheduler
                    </legend>
                    <div>
                      <label
                        htmlFor="admin-football-break"
                        className="block font-semibold text-[#374151]"
                      >
                        Break between matches (sec)
                      </label>
                      <input
                        id="admin-football-break"
                        type="number"
                        min={5}
                        max={120}
                        value={footballBreakInput}
                        onChange={(event) => setFootballBreakInput(event.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                      />
                      <p className="mt-1 text-[10px] text-[#64748B]">
                        Minimum rest and results window after full-time before the next kickoff.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="admin-football-duration"
                          className="block font-semibold text-[#374151]"
                        >
                          Match duration (sec)
                        </label>
                        <input
                          id="admin-football-duration"
                          type="number"
                          min={30}
                          max={180}
                          value={footballDurationInput}
                          onChange={(event) => setFootballDurationInput(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="admin-football-interval"
                          className="block font-semibold text-[#374151]"
                        >
                          Minimum kickoff interval (sec)
                        </label>
                        <input
                          id="admin-football-interval"
                          type="number"
                          min={30}
                          max={600}
                          value={footballIntervalInput}
                          onChange={(event) => setFootballIntervalInput(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-[#64748B]">
                      The next fixture starts after the longer of this interval or the match duration plus the post-match break.
                    </p>
                    <div>
                      <label
                        htmlFor="admin-football-cutoff"
                        className="block font-semibold text-[#374151]"
                      >
                        In-play market cutoff before full-time (sec)
                      </label>
                      <input
                        id="admin-football-cutoff"
                        type="number"
                        min={0}
                        max={30}
                        value={footballCutoffInput}
                        onChange={(event) => setFootballCutoffInput(event.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                      />
                    </div>
                    <label className="flex items-start gap-2 text-[#374151]">
                      <input
                        type="checkbox"
                        checked={footballInPlayEnabled}
                        onChange={(event) => setFootballInPlayEnabled(event.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#159E0D]"
                      />
                      <span>
                        Enable in-play betting
                        <span className="mt-0.5 block text-[11px] font-normal text-[#64748B]">
                          Disabled by default; pre-match markets always close at kickoff.
                        </span>
                      </span>
                    </label>
                    <div>
                      <label
                        htmlFor="admin-football-leagues"
                        className="block font-semibold text-[#374151]"
                      >
                        Virtual leagues (one name per line, up to 8)
                      </label>
                      <textarea
                        id="admin-football-leagues"
                        rows={3}
                        value={footballLeagueNamesInput}
                        onChange={(event) => setFootballLeagueNamesInput(event.target.value)}
                        className="mt-1 w-full resize-y rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-sm text-[#111827]"
                      />
                    </div>
                  </fieldset>
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#12850B] min-h-[42px]"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Backend Parameters</span>
                  </button>
                </form>
              </section>

              <section className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
                <div className="bg-[#373D47] px-5 py-3 text-white">
                  <h2 className="font-display text-sm font-bold">Lobby Advert Placements</h2>
                  <p className="mt-1 text-[11px] text-white/75">
                    Manage eight display-only campaign slots. Image and destination URLs must
                    use HTTPS or a site-relative path.
                  </p>
                </div>
                <form onSubmit={handleSaveAdSlots} className="space-y-4 p-5 text-xs">
                  {AD_SLOT_DEFINITIONS.map((definition) => {
                    const slot = adSlots[definition.id];
                    return (
                      <fieldset
                        key={definition.id}
                        className="space-y-3 rounded-lg border border-[#E2E7EE] p-3.5"
                      >
                        <legend className="px-1 font-bold text-[#111827]">
                          {definition.label}
                        </legend>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[11px] text-[#64748B]">
                            {definition.placement} · {definition.size}
                          </span>
                          <label className="inline-flex items-center gap-2 font-semibold text-[#374151]">
                            <input
                              type="checkbox"
                              checked={slot.enabled}
                              onChange={(event) =>
                                updateAdSlot(definition.id, { enabled: event.target.checked })
                              }
                              className="h-4 w-4 accent-[#159E0D]"
                            />
                            Enabled
                          </label>
                        </div>
                        <div>
                          <label
                            htmlFor={`admin-ad-${definition.id}-eyebrow`}
                            className="block font-semibold text-[#374151]"
                          >
                            Eyebrow
                          </label>
                          <input
                            id={`admin-ad-${definition.id}-eyebrow`}
                            maxLength={64}
                            value={slot.eyebrow}
                            onChange={(event) =>
                              updateAdSlot(definition.id, { eyebrow: event.target.value })
                            }
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-sm text-[#111827]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`admin-ad-${definition.id}-headline`}
                            className="block font-semibold text-[#374151]"
                          >
                            Headline
                          </label>
                          <input
                            id={`admin-ad-${definition.id}-headline`}
                            maxLength={100}
                            required
                            value={slot.headline}
                            onChange={(event) =>
                              updateAdSlot(definition.id, { headline: event.target.value })
                            }
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-sm text-[#111827]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`admin-ad-${definition.id}-description`}
                            className="block font-semibold text-[#374151]"
                          >
                            Description
                          </label>
                          <textarea
                            id={`admin-ad-${definition.id}-description`}
                            maxLength={240}
                            rows={2}
                            value={slot.description}
                            onChange={(event) =>
                              updateAdSlot(definition.id, { description: event.target.value })
                            }
                            className="mt-1 w-full resize-y rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-sm text-[#111827]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`admin-ad-${definition.id}-image`}
                            className="block font-semibold text-[#374151]"
                          >
                            Image URL (optional)
                          </label>
                          <input
                            id={`admin-ad-${definition.id}-image`}
                            type="text"
                            inputMode="url"
                            maxLength={500}
                            value={slot.imageUrl}
                            onChange={(event) =>
                              updateAdSlot(definition.id, { imageUrl: event.target.value })
                            }
                            placeholder="https://example.com/banner.jpg or /images/banner.jpg"
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-sm text-[#111827]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`admin-ad-${definition.id}-click`}
                            className="block font-semibold text-[#374151]"
                          >
                            Click-through URL (optional)
                          </label>
                          <input
                            id={`admin-ad-${definition.id}-click`}
                            type="text"
                            inputMode="url"
                            maxLength={500}
                            value={slot.clickUrl}
                            onChange={(event) =>
                              updateAdSlot(definition.id, { clickUrl: event.target.value })
                            }
                            placeholder="https://example.com or /games"
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-sm text-[#111827]"
                          />
                        </div>
                      </fieldset>
                    );
                  })}
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#12850B] min-h-[42px]"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Advert Placements</span>
                  </button>
                </form>
              </section>

              <section className="overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
                <div className="flex items-center justify-between bg-[#111821] border-t-2 border-[#159E0D] px-5 py-3 text-white">
                  <div className="flex items-center gap-2.5">
                    <MpesaMark
                      tone="dark"
                      size="compact"
                      tagLabel={overview.mpesaStatus.environment.toUpperCase()}
                    />
                    <h2 className="font-display text-sm font-bold">
                      Safaricom Daraja Connection
                    </h2>
                  </div>
                  {overview.mpesaStatus.shortcodeMasked && (
                    <span className="font-mono-tabular text-[11px] text-[#94A3B8]">
                      Shortcode: {overview.mpesaStatus.shortcodeMasked}
                    </span>
                  )}
                </div>
                <div className="p-5 space-y-3.5 text-xs leading-relaxed text-[#4B5563]">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-[#64748B]">
                        STK Push Deposits
                      </p>
                      <p
                        className={`mt-0.5 font-bold ${
                          overview.mpesaStatus.stkConfigured
                            ? 'text-[#159E0D]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {overview.mpesaStatus.stkConfigured ? 'Connected' : 'Missing Env Keys'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-[#64748B]">
                        B2C Withdrawals
                      </p>
                      <p
                        className={`mt-0.5 font-bold ${
                          overview.mpesaStatus.b2cConfigured
                            ? 'text-[#159E0D]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {overview.mpesaStatus.b2cConfigured ? 'Connected' : 'Missing Env Keys'}
                      </p>
                    </div>
                  </div>

                  {overview.mpesaStatus.callbackUrlDisplay && (
                    <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-2.5 text-[11px]">
                      <p className="font-semibold text-[#64748B]">Active HTTPS Callback Endpoint</p>
                      <p className="mt-0.5 font-mono-tabular text-[#0F172A] break-all">
                        {overview.mpesaStatus.callbackUrlDisplay}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={testingDarajaOAuth}
                      onClick={() => void handleTestDarajaOAuth()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-[11px] font-bold text-[#0F172A] hover:border-[#159E0D] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${testingDarajaOAuth ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{testingDarajaOAuth ? 'Testing OAuth...' : 'Test Daraja OAuth'}</span>
                    </button>
                    {darajaOAuthResult && (
                      <span
                        className={`text-[11px] font-semibold ${
                          darajaOAuthResult.ok ? 'text-[#159E0D]' : 'text-[#DC2626]'
                        }`}
                      >
                        {darajaOAuthResult.message}
                      </span>
                    )}
                  </div>

                  {(overview.mpesaStatus.missingStkVars.length > 0 ||
                    overview.mpesaStatus.missingB2cVars.length > 0) && (
                    <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[11px] text-[#92400E] space-y-1">
                      {overview.mpesaStatus.missingStkVars.length > 0 && (
                        <p>
                          <strong>STK missing:</strong>{' '}
                          <span className="font-mono-tabular">
                            {overview.mpesaStatus.missingStkVars.join(', ')}
                          </span>
                        </p>
                      )}
                      {overview.mpesaStatus.missingB2cVars.length > 0 && (
                        <p>
                          <strong>B2C missing:</strong>{' '}
                          <span className="font-mono-tabular">
                            {overview.mpesaStatus.missingB2cVars.join(', ')}
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="font-bold text-[#111827]">
                      Recent M-Pesa STK Push Log ({overview.mpesaDeposits.length})
                    </p>
                    {overview.mpesaDeposits.length === 0 ? (
                      <p className="text-[11px] text-[#6B7280]">
                        No live M-Pesa STK Push attempts recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#EDF0F4] rounded-lg border border-[#E2E7EE]">
                        {overview.mpesaDeposits.slice(0, 8).map((dep) => (
                          <div
                            key={dep.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                          >
                            <div>
                              <span className="font-mono-tabular font-bold text-[#111827]">
                                {dep.amount.toLocaleString()} Ksh
                              </span>{' '}
                              <span className="font-mono-tabular text-[#64748B]">
                                · {dep.maskedPhone}
                              </span>
                              {dep.mpesaReceiptNumber && (
                                <span className="ml-1.5 font-mono-tabular font-bold text-[#159E0D]">
                                  ({dep.mpesaReceiptNumber})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono-tabular font-bold ${
                                  dep.status === 'COMPLETED'
                                    ? 'text-[#159E0D]'
                                    : dep.status === 'PENDING'
                                      ? 'text-[#B45309]'
                                      : 'text-[#DC2626]'
                                }`}
                              >
                                {dep.status}
                              </span>
                              {dep.status === 'PENDING' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void fetchMpesaStkStatus(dep.checkoutRequestId).then(() => {
                                      if (adminToken) void loadOverview(adminToken);
                                    });
                                  }}
                                  className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[10px] font-bold text-[#334155] hover:border-[#159E0D]"
                                >
                                  Re-check
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="font-bold text-[#111827]">
                      Verified Callback Audit ({overview.mpesaCallbacks.length})
                    </p>
                    {overview.mpesaCallbacks.length === 0 ? (
                      <p className="text-[11px] text-[#6B7280]">
                        No Safaricom STK callbacks received on{' '}
                        <code className="font-mono-tabular">/api/payments/callback</code> yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#EDF0F4] rounded-lg border border-[#E2E7EE]">
                        {overview.mpesaCallbacks.slice(0, 8).map((cb) => (
                          <div key={cb.id} className="space-y-1 px-3 py-2 text-[11px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-mono-tabular font-bold text-[#111827]">
                                  {cb.amount !== null ? `${cb.amount.toLocaleString()} Ksh` : '—'}
                                </span>{' '}
                                <span className="font-mono-tabular text-[#64748B]">
                                  · {cb.maskedPhone || 'n/a'}
                                </span>
                                {cb.mpesaReceiptNumber && (
                                  <span className="ml-1.5 font-mono-tabular font-bold text-[#159E0D]">
                                    ({cb.mpesaReceiptNumber})
                                  </span>
                                )}
                              </div>
                              <span
                                className={`font-mono-tabular text-[10px] font-bold ${
                                  cb.outcome === 'CREDITED'
                                    ? 'text-[#159E0D]'
                                    : cb.outcome === 'DUPLICATE_IGNORED'
                                      ? 'text-[#64748B]'
                                      : 'text-[#DC2626]'
                                }`}
                              >
                                {cb.outcome} (RC {cb.resultCode})
                              </span>
                            </div>
                            <p className="font-mono-tabular text-[10px] text-[#64748B] break-all">
                              Checkout: {cb.checkoutRequestId}
                              {cb.merchantRequestId ? ` · Merchant: ${cb.merchantRequestId}` : ''}
                              {cb.transactionDate ? ` · TxDate: ${cb.transactionDate}` : ''}
                            </p>
                            <p className="text-[10px] text-[#6B7280]">
                              {new Date(cb.receivedAt).toLocaleString()}
                              {cb.resultDesc ? ` · ${cb.resultDesc}` : ''}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { BellOff, Volume2, VolumeX, HandCoins, Play, RotateCw, Sparkles } from 'lucide-react';
import {
  fetchAppState,
  fetchMpesaStkStatus,
  postCashoutCrash,
  postClaimMission,
  postDrawLotto,
  postMpesaStkPush,
  postRequestWithdrawal,
  postResetWallet,
  postSpinWheel,
  postStartCrash,
  postTickCrash,
  postTopUpDemo,
  type PublicCrashRound,
} from './api/spinxClient';
import { ActivityTable } from './components/ActivityTable';
import { AdminView } from './components/AdminView';
import { CashierModal, type CashierModalMode } from './components/CashierModal';
import { ConfigView } from './components/ConfigView';
import { Footer } from './components/Footer';
import { GameActionBar } from './components/GameActionBar';
import { GameTabs } from './components/GameTabs';
import { Header } from './components/Header';
import { LobbyView } from './components/LobbyView';
import { MissionsView } from './components/MissionsView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ResetConfirmModal } from './components/ResetConfirmModal';
import { ResponsiblePlayNotice } from './components/ResponsiblePlayNotice';
import { ResponsiblePlayView } from './components/ResponsiblePlayView';
import { RulesView } from './components/RulesView';
import { CrashGame } from './games/crash/CrashGame';
import { LottoGame } from './games/lotto/LottoGame';
import type { LottoRoundOutcome } from './games/lotto/lottoEngine';
import { WheelGame } from './games/wheel/WheelGame';
import { FootballGame } from './games/football/FootballGame';
import type { SpinRoundOutcome } from './games/wheel/wheelEngine';
import {
  getDefaultDemoConfig,
  loadSessionPreferences,
  saveSessionPreferences,
} from './storage/demoStorage';
import type {
  ConfigChangeLog,
  DemoConfig,
  GameId,
  MissionId,
  MissionsSnapshot,
  MpesaDarajaStatus,
  MpesaDepositRecord,
  NavRoute,
  SessionPreferences,
  SimulatedWithdrawalRequest,
  WalletState,
} from './types';
import {
  buildMissionsSnapshot,
  createInitialMissionState,
} from './missions/dailyMissions';
import { createUniqueId } from './utils/random';
import { useReducedMotion } from './utils/useReducedMotion';
import { createInitialWalletState } from './wallet/demoWallet';

export default function App() {
  const [config, setConfig] = useState<DemoConfig>(() => getDefaultDemoConfig());
  const [configLogs, setConfigLogs] = useState<ConfigChangeLog[]>([]);
  const [wallet, setWallet] = useState<WalletState>(() =>
    createInitialWalletState(getDefaultDemoConfig().initialBalance)
  );
  const [withdrawals, setWithdrawals] = useState<SimulatedWithdrawalRequest[]>([]);
  const [mpesaDeposits, setMpesaDeposits] = useState<MpesaDepositRecord[]>([]);
  const [mpesaStatus, setMpesaStatus] = useState<MpesaDarajaStatus>({
    environment: 'sandbox',
    stkConfigured: false,
    b2cConfigured: false,
    callbackSecretConfigured: false,
    callbackUrlReady: false,
    callbackUrlDisplay: null,
    shortcodeMasked: null,
    missingStkVars: [],
    missingB2cVars: [],
  });
  const [activeCrash, setActiveCrash] = useState<PublicCrashRound | null>(null);
  const [missions, setMissions] = useState<MissionsSnapshot>(() =>
    buildMissionsSnapshot(createInitialMissionState())
  );
  const [serverLoaded, setServerLoaded] = useState(false);

  // Admin session token lives strictly in JS memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<SessionPreferences>(() =>
    loadSessionPreferences()
  );

  const [activeRoute, setActiveRoute] = useState<NavRoute>('lobby');
  const [activeGame, setActiveGame] = useState<GameId>('crash');
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [cashierModalMode, setCashierModalMode] = useState<CashierModalMode | null>(null);
  const [isWheelBusy, setIsWheelBusy] = useState(false);
  const [isCrashBusy, setIsCrashBusy] = useState(false);
  const [isCrashActive, setIsCrashActive] = useState(false);
  const [showBreakReminder, setShowBreakReminder] = useState(false);

  // Per-game stake state (persists when switching games)
  const [gameStakes, setGameStakes] = useState<Record<GameId, number>>({
    crash: 100,
    wheel: 100,
    lotto: 50,
    football: 50,
  });
  const currentStake = gameStakes[activeGame] ?? 100;
  const setCurrentStake = useCallback((stake: number) => {
    setGameStakes((prev) => ({ ...prev, [activeGame]: stake }));
  }, [activeGame]);

  const reducedMotion = useReducedMotion(prefs.reducedMotionOverride);
  const isGameBusy = isWheelBusy || isCrashBusy;

  useEffect(() => {
    let active = true;
    fetchAppState()
      .then((data) => {
        if (!active) return;
        if (data.wallet && typeof data.wallet.balance === 'number') {
          setWallet(data.wallet);
        }
        if (data.config) setConfig(data.config);
        if (Array.isArray(data.configLogs)) setConfigLogs(data.configLogs);
        if (Array.isArray(data.withdrawals)) setWithdrawals(data.withdrawals);
        if (Array.isArray(data.mpesaDeposits)) {
          setMpesaDeposits(
            data.mpesaDeposits.filter(
              (d): d is MpesaDepositRecord =>
                Boolean(
                  d &&
                    typeof d.checkoutRequestId === 'string' &&
                    typeof d.status === 'string'
                )
            )
          );
        }
        if (data.mpesaStatus) {
          setMpesaStatus(data.mpesaStatus);
        }
        setActiveCrash(data.activeCrash ?? null);
        if (data.missions) {
          setMissions(data.missions);
        }
        setServerLoaded(true);
      })
      .catch(() => {
        if (active) setServerLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (config.sessionReminderMinutes <= 0) {
      setShowBreakReminder(false);
      return;
    }

    const checkReminder = () => {
      const baselineIso = prefs.lastReminderDismissedAt ?? prefs.sessionStartIso;
      const baselineMs = new Date(baselineIso).getTime();
      if (!Number.isFinite(baselineMs)) return;
      const elapsedMinutes = (Date.now() - baselineMs) / 60_000;
      if (elapsedMinutes >= config.sessionReminderMinutes) {
        setShowBreakReminder(true);
      }
    };

    checkReminder();
    const id = window.setInterval(checkReminder, 30_000);
    return () => window.clearInterval(id);
  }, [
    config.sessionReminderMinutes,
    prefs.lastReminderDismissedAt,
    prefs.sessionStartIso,
  ]);

  const updatePrefs = useCallback((patch: Partial<SessionPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveSessionPreferences(next);
      return next;
    });
  }, []);

  const handleNavigate = useCallback((route: NavRoute) => {
    setActiveRoute(route);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handlePlayGame = useCallback((game: GameId) => {
    setActiveGame(game);
    setActiveRoute('games');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handlePlayWheelRound = useCallback(
    async (
      stake: number
    ): Promise<
      { ok: true; outcome: SpinRoundOutcome } | { ok: false; error: string }
    > => {
      try {
        const res = await postSpinWheel(stake);
        setWallet(res.wallet);
        if (res.missions) setMissions(res.missions);
        return { ok: true, outcome: res.outcome };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Spin request failed.',
        };
      }
    },
    []
  );

  const handleWheelSpin = useCallback(() => {
    void handlePlayWheelRound(currentStake);
  }, [currentStake, handlePlayWheelRound]);

  const handleStartCrashRound = useCallback(
    async (
      stake: number,
      autoCashOut: number | null
    ): Promise<
      { ok: true; round: PublicCrashRound } | { ok: false; error: string }
    > => {
      try {
        const res = await postStartCrash(stake, autoCashOut);
        setWallet(res.wallet);
        setActiveCrash(res.round);
        return { ok: true, round: res.round };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not start flight.',
        };
      }
    },
    []
  );

  const handleCrashStart = useCallback(() => {
    void handleStartCrashRound(currentStake, null);
  }, [currentStake, handleStartCrashRound]);

  const handleTickCrashRound = useCallback(async (): Promise<
    | { ok: true; round: PublicCrashRound | null; settled: boolean }
    | { ok: false; error: string }
  > => {
    try {
      const res = await postTickCrash();
      setWallet(res.wallet);
      setActiveCrash(res.settled ? null : res.round);
      if (res.missions) setMissions(res.missions);
      return { ok: true, round: res.round, settled: res.settled };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Flight tick error.',
      };
    }
  }, []);

  const handleCashoutCrashRound = useCallback(async (): Promise<
    { ok: true; round: PublicCrashRound } | { ok: false; error: string }
  > => {
    try {
      const res = await postCashoutCrash();
      setWallet(res.wallet);
      setActiveCrash(null);
      if (res.missions) setMissions(res.missions);
      return { ok: true, round: res.round };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Cash-out failed.',
      };
    }
  }, []);

  const handlePlayLottoRound = useCallback(
    async (
      selectedNumbers: number[]
    ): Promise<
      { ok: true; outcome: LottoRoundOutcome } | { ok: false; error: string }
    > => {
      try {
        const res = await postDrawLotto(selectedNumbers);
        setWallet(res.wallet);
        if (res.missions) setMissions(res.missions);
        return { ok: true, outcome: res.outcome };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Draw request failed.',
        };
      }
    },
    []
  );

  const handleLottoDraw = useCallback(() => {
    // This will be called from the LottoGame component with selected numbers
    // The action bar just triggers the draw - the component handles the numbers
  }, []);

  const handleClaimMission = useCallback(
    async (
      missionId: MissionId
    ): Promise<
      { ok: true; reward: number; title: string } | { ok: false; error: string }
    > => {
      try {
        const res = await postClaimMission(missionId);
        setWallet(res.wallet);
        setMissions(res.missions);
        return { ok: true, reward: res.reward, title: res.title };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not claim mission reward.',
        };
      }
    },
    []
  );

  const upsertMpesaDeposit = useCallback((deposit: MpesaDepositRecord) => {
    if (
      !deposit ||
      typeof deposit.checkoutRequestId !== 'string' ||
      typeof deposit.status !== 'string'
    ) {
      return;
    }
    setMpesaDeposits((prev) => {
      const cleanPrev = prev.filter(
        (d): d is MpesaDepositRecord =>
          Boolean(d && typeof d.checkoutRequestId === 'string' && typeof d.status === 'string')
      );
      const idx = cleanPrev.findIndex(
        (d) => d.checkoutRequestId === deposit.checkoutRequestId
      );
      if (idx === -1) return [deposit, ...cleanPrev].slice(0, 30);
      const next = [...cleanPrev];
      next[idx] = deposit;
      return next;
    });
  }, []);

  const handleMpesaStkDeposit = useCallback(
    async (
      amount: number,
      phone: string
    ): Promise<
      { ok: true; deposit: MpesaDepositRecord } | { ok: false; error: string }
    > => {
      try {
        const res = await postMpesaStkPush(amount, phone);
        if (res?.wallet && typeof res.wallet.balance === 'number') {
          setWallet(res.wallet);
        }
        if (
          !res?.deposit ||
          typeof res.deposit.checkoutRequestId !== 'string' ||
          typeof res.deposit.status !== 'string'
        ) {
          return {
            ok: false,
            error: 'M-Pesa request did not return a valid transaction record.',
          };
        }
        upsertMpesaDeposit(res.deposit);
        return { ok: true, deposit: res.deposit };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'M-Pesa STK Push request failed.',
        };
      }
    },
    [upsertMpesaDeposit]
  );

  const handlePollMpesaDeposit = useCallback(
    async (
      checkoutRequestId: string
    ): Promise<
      { ok: true; deposit: MpesaDepositRecord } | { ok: false; error: string }
    > => {
      try {
        const res = await fetchMpesaStkStatus(checkoutRequestId);
        if (res?.wallet && typeof res.wallet.balance === 'number') {
          setWallet(res.wallet);
        }
        if (
          !res?.deposit ||
          typeof res.deposit.checkoutRequestId !== 'string' ||
          typeof res.deposit.status !== 'string'
        ) {
          return {
            ok: false,
            error: 'Could not read M-Pesa transaction status.',
          };
        }
        upsertMpesaDeposit(res.deposit);
        return { ok: true, deposit: res.deposit };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not check M-Pesa payment status.',
        };
      }
    },
    [upsertMpesaDeposit]
  );

  const pendingMpesaIdsKey = mpesaDeposits
    .filter(
      (d): d is MpesaDepositRecord =>
        Boolean(d && d.status === 'PENDING' && typeof d.checkoutRequestId === 'string')
    )
    .map((d) => d.checkoutRequestId)
    .join(',');

  useEffect(() => {
    if (!pendingMpesaIdsKey) return;
    const ids = pendingMpesaIdsKey.split(',').filter(Boolean);
    let cancelled = false;
    let ticks = 0;

    const timer = window.setInterval(() => {
      if (cancelled) return;
      ticks += 1;
      if (ticks > 36) {
        window.clearInterval(timer);
        return;
      }
      ids.forEach((id) => {
        void handlePollMpesaDeposit(id);
      });
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pendingMpesaIdsKey, handlePollMpesaDeposit]);

  const handleSimulatedTopUp = useCallback(
    async (
      amount: number,
      phoneRef?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await postTopUpDemo(amount, phoneRef);
        setWallet(res.wallet);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Simulated top-up failed.',
        };
      }
    },
    []
  );

  const handleRequestWithdrawal = useCallback(
    async (
      amount: number,
      accountRef: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await postRequestWithdrawal(amount, accountRef);
        setWallet(res.wallet);
        setWithdrawals(res.withdrawals);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Withdrawal request failed.',
        };
      }
    },
    []
  );

  const handleConfirmReset = useCallback(async () => {
    try {
      const res = await postResetWallet();
      setWallet(res.wallet);
      setWithdrawals(res.withdrawals);
      setMpesaDeposits((prev) =>
        prev
          .filter((d): d is MpesaDepositRecord => Boolean(d && typeof d.status === 'string'))
          .map((d) =>
            d.status === 'PENDING'
              ? { ...d, status: 'CANCELLED', resultDesc: 'Cancelled on wallet reset' }
              : d
          )
      );
      setActiveCrash(null);
    } finally {
      setIsWheelBusy(false);
      setIsCrashBusy(false);
      setIsResetModalOpen(false);
    }
  }, []);

  const handleSaveConfigLocal = useCallback(
    (nextConfig: DemoConfig, summary: string) => {
      setConfig(nextConfig);
      const nextLog: ConfigChangeLog = {
        id: createUniqueId('cfg'),
        timestamp: new Date().toISOString(),
        summary,
      };
      setConfigLogs((prev) => [nextLog, ...prev].slice(0, 50));
    },
    []
  );

  const handleSyncPublicState = useCallback(
    (data: {
      wallet: WalletState;
      config: DemoConfig;
      configLogs: ConfigChangeLog[];
      withdrawals: SimulatedWithdrawalRequest[];
      mpesaDeposits?: MpesaDepositRecord[];
      mpesaStatus?: MpesaDarajaStatus;
    }) => {
      setWallet(data.wallet);
      setConfig(data.config);
      setConfigLogs(data.configLogs);
      setWithdrawals(data.withdrawals);
      if (Array.isArray(data.mpesaDeposits)) {
        setMpesaDeposits(
          data.mpesaDeposits.filter(
            (d): d is MpesaDepositRecord =>
              Boolean(
                d && typeof d.checkoutRequestId === 'string' && typeof d.status === 'string'
              )
          )
        );
      }
      if (data.mpesaStatus) {
        setMpesaStatus(data.mpesaStatus);
      }
    },
    []
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F1F3F6] text-[#111827]">
      <Header
        activeRoute={activeRoute}
        onNavigate={handleNavigate}
        balance={wallet.balance}
        missionsReadyCount={missions.readyToClaimCount}
        onOpenResetModal={() => setIsResetModalOpen(true)}
        onOpenCashier={(mode) => setCashierModalMode(mode)}
      />

      <main className="mx-auto w-full max-w-[1220px] flex-1 space-y-6 px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
        <ResponsiblePlayNotice compact onNavigate={handleNavigate} />

        {showBreakReminder && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-white px-4 py-3 text-sm shadow-xs"
          >
            <p className="text-[#111827]">
              Demo break check-in: You have been active for{' '}
              <span className="font-mono-tabular font-bold text-[#159E0D]">
                {config.sessionReminderMinutes}+ minutes
              </span>
              . Consider taking a short break.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  updatePrefs({ pausedForBreak: true });
                  setShowBreakReminder(false);
                }}
                className="rounded-lg bg-[#159E0D] px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap"
              >
                Pause Play
              </button>
              <button
                type="button"
                onClick={() => {
                  updatePrefs({
                    lastReminderDismissedAt: new Date().toISOString(),
                  });
                  setShowBreakReminder(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] whitespace-nowrap"
              >
                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dismiss</span>
              </button>
            </div>
          </div>
        )}

        {prefs.pausedForBreak && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm shadow-xs"
          >
            <p className="text-[#111827]">
              Demo play is currently paused for a break. Game actions are
              locked until you resume.
            </p>
            <button
              type="button"
              onClick={() => updatePrefs({ pausedForBreak: false })}
              className="rounded-lg bg-[#D97706] px-3.5 py-1.5 text-xs font-bold text-white whitespace-nowrap"
            >
              Resume Play
            </button>
          </div>
        )}

        {activeRoute === 'lobby' && (
          <LobbyView
            balance={wallet.balance}
            adSlots={config.adSlots}
            roundsPlayed={wallet.activity.length}
            recentActivity={wallet.activity}
            withdrawals={withdrawals}
            mpesaDeposits={mpesaDeposits}
            missions={missions}
            mpesaStatus={mpesaStatus}
            onPlayGame={handlePlayGame}
            onNavigate={handleNavigate}
            onOpenResetModal={() => setIsResetModalOpen(true)}
            onOpenCashier={(mode) => setCashierModalMode(mode)}
            onClaimMission={handleClaimMission}
            onMpesaStkDeposit={handleMpesaStkDeposit}
            onSimulatedTopUp={handleSimulatedTopUp}
            onRequestWithdrawal={handleRequestWithdrawal}
          />
        )}

        {activeRoute === 'missions' && (
          <MissionsView
            snapshot={missions}
            onClaimMission={handleClaimMission}
            onPlayGame={handlePlayGame}
          />
        )}

        {activeRoute === 'games' && serverLoaded && (
          <>
            <div className="space-y-5 pb-28 sm:pb-32 lg:pb-24">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <GameTabs
                  activeGame={activeGame}
                  onSelectGame={setActiveGame}
                  disabled={isGameBusy}
                />

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() =>
                      updatePrefs({ soundEnabled: !prefs.soundEnabled })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E7EE] bg-white px-3.5 py-2 text-xs font-semibold text-[#374151] shadow-xs hover:border-[#159E0D] hover:text-[#159E0D] min-h-[40px] whitespace-nowrap"
                  >
                    {prefs.soundEnabled ? (
                      <Volume2 className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Sound: {prefs.soundEnabled ? 'On' : 'Off'}</span>
                  </button>
                </div>
              </div>

              {activeGame === 'wheel' && (
                <WheelGame
                  balance={wallet.balance}
                  segments={config.wheelSegments}
                  recentRounds={wallet.activity.filter((a) => a.game === 'wheel')}
                  pausedForBreak={prefs.pausedForBreak}
                  reducedMotion={reducedMotion}
                  soundEnabled={prefs.soundEnabled}
                  onPlayWheelRound={handlePlayWheelRound}
                  onNavigate={handleNavigate}
                  onSpinStateChange={setIsWheelBusy}
                />
              )}

              {activeGame === 'crash' && (
                <CrashGame
                  balance={wallet.balance}
                  recentRounds={wallet.activity.filter((a) => a.game === 'crash')}
                  initialActiveCrash={activeCrash}
                  pausedForBreak={prefs.pausedForBreak}
                  reducedMotion={reducedMotion}
                  soundEnabled={prefs.soundEnabled}
                  onStartCrashRound={handleStartCrashRound}
                  onTickCrashRound={handleTickCrashRound}
                  onCashoutCrashRound={handleCashoutCrashRound}
                  onNavigate={handleNavigate}
                  onActiveStateChange={(active) => {
                    setIsCrashBusy(active);
                    setIsCrashActive(active);
                  }}
                />
              )}

              {activeGame === 'lotto' && (
                <LottoGame
                  balance={wallet.balance}
                  entryCost={config.lottoEntryCost}
                  rewardTable={config.lottoRewardTable}
                  pausedForBreak={prefs.pausedForBreak}
                  reducedMotion={reducedMotion}
                  soundEnabled={prefs.soundEnabled}
                  onPlayLottoRound={handlePlayLottoRound}
                  onNavigate={handleNavigate}
                />
              )}

              {activeGame === 'football' && (
                <FootballGame
                  balance={wallet.balance}
                  config={config.football}
                  pausedForBreak={prefs.pausedForBreak}
                  onWalletChange={setWallet}
                />
              )}
            </div>

            {/* Sticky Game Action Bar - Near-the-action controls */}
            <GameActionBar
              activeGame={activeGame}
              balance={wallet.balance}
              stake={currentStake}
              onStakeChange={setCurrentStake}
              onGameChange={setActiveGame}
              onPrimaryAction={
                activeGame === 'wheel'
                  ? handleWheelSpin
                  : activeGame === 'crash'
                  ? (isCrashActive ? handleCashoutCrashRound : handleCrashStart)
                  : activeGame === 'lotto'
                  ? () => {} // LottoGame handles its own draw with selected numbers
                  : undefined
              }
              primaryActionLabel={
                activeGame === 'wheel'
                  ? isWheelBusy
                    ? 'Spinning...'
                    : 'Spin Wheel'
                  : activeGame === 'crash'
                  ? isCrashActive
                    ? 'Cash Out'
                    : 'Start Flight'
                  : activeGame === 'lotto'
                  ? 'Run Draw'
                  : 'Play'
              }
              primaryActionDisabled={
                activeGame === 'wheel'
                  ? isWheelBusy || wallet.balance < MIN_DEMO_STAKE
                  : activeGame === 'crash'
                  ? isCrashActive
                    ? false
                    : wallet.balance < MIN_DEMO_STAKE
                  : activeGame === 'lotto'
                  ? false // Handled by LottoGame internally
                  : true
              }
              primaryActionIcon={
                activeGame === 'wheel'
                  ? <RotateCw className="h-5 w-5" aria-hidden="true" />
                  : activeGame === 'crash'
                  ? isCrashActive
                    ? <HandCoins className="h-5 w-5" aria-hidden="true" />
                    : <Play className="h-5 w-5" aria-hidden="true" />
                  : activeGame === 'lotto'
                  ? <Sparkles className="h-5 w-5" aria-hidden="true" />
                  : <Gamepad2 className="h-5 w-5" aria-hidden="true" />
              }
              isSpinning={isWheelBusy}
              pausedForBreak={prefs.pausedForBreak}
              reducedMotionOverride={prefs.reducedMotionOverride}
              onNavigate={handleNavigate}
            />
          </>
        )}

        {activeRoute === 'activity' && (
          <ActivityTable
            activity={wallet.activity}
            ledger={wallet.ledger}
            balance={wallet.balance}
            onOpenResetModal={() => setIsResetModalOpen(true)}
          />
        )}

        {activeRoute === 'rules' && (
          <RulesView config={config} onPlayGame={handlePlayGame} />
        )}

        {activeRoute === 'responsible' && (
          <ResponsiblePlayView
            balance={wallet.balance}
            initialBalance={config.initialBalance}
            roundsPlayed={wallet.activity.length}
            prefs={prefs}
            reminderMinutes={config.sessionReminderMinutes}
            onUpdatePrefs={updatePrefs}
            onUpdateReminderMinutes={(mins) =>
              handleSaveConfigLocal(
                { ...config, sessionReminderMinutes: mins },
                `Set break reminder interval to ${mins === 0 ? 'Off' : `${mins} minutes`}`
              )
            }
            onOpenResetModal={() => setIsResetModalOpen(true)}
          />
        )}

        {activeRoute === 'config' && (
          <ConfigView
            config={config}
            logs={configLogs}
            onSaveConfig={handleSaveConfigLocal}
            onOpenResetModal={() => setIsResetModalOpen(true)}
          />
        )}

        {activeRoute === 'admin' && (
          <AdminView
            adminToken={adminToken}
            onSetAdminToken={setAdminToken}
            onSyncPublicState={handleSyncPublicState}
          />
        )}
      </main>

      <Footer onNavigate={handleNavigate} />
      <MobileBottomNav activeRoute={activeRoute} onNavigate={handleNavigate} />

      <ResetConfirmModal
        isOpen={isResetModalOpen}
        currentBalance={wallet.balance}
        initialBalance={config.initialBalance}
        activityCount={wallet.activity.length}
        onConfirm={() => void handleConfirmReset()}
        onCancel={() => setIsResetModalOpen(false)}
        onOpenCashier={(mode) => setCashierModalMode(mode)}
      />

      <CashierModal
        isOpen={cashierModalMode !== null}
        mode={cashierModalMode ?? 'deposit'}
        balance={wallet.balance}
        mpesaStatus={mpesaStatus}
        mpesaDeposits={mpesaDeposits}
        onChangeMode={(mode) => setCashierModalMode(mode)}
        onMpesaStkDeposit={handleMpesaStkDeposit}
        onPollMpesaDeposit={handlePollMpesaDeposit}
        onSimulatedTopUp={handleSimulatedTopUp}
        onRequestWithdrawal={handleRequestWithdrawal}
        onClose={() => setCashierModalMode(null)}
      />
    </div>
  );
}

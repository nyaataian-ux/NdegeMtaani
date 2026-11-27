import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateCrashTick,
  multiplierAtElapsedMs,
  settleManualCashOut,
  createCrashRound,
  validateAutoCashOut,
  type CrashRound,
} from '../src/games/crash/crashEngine.ts';
import { evaluateLottoRound, type LottoRoundOutcome } from '../src/games/lotto/lottoEngine.ts';
import {
  createSpinOutcome,
  validateWheelSegments,
  type SpinRoundOutcome,
} from '../src/games/wheel/wheelEngine.ts';
import { getDefaultDemoConfig } from '../src/storage/demoStorage.ts';
import type {
  AdminGameBreakdown,
  AdminOverviewData,
  ConfigChangeLog,
  DemoConfig,
  GameId,
  MissionId,
  MissionsSnapshot,
  SimulatedWithdrawalRequest,
  StoredMissionState,
  WalletState,
} from '../src/types/index.ts';
import {
  buildMissionsSnapshot,
  claimMissionStateReward,
  createInitialMissionState,
  normalizeMissionState,
  recordGameMissionProgress,
  syncDailyCheckIn,
} from '../src/missions/dailyMissions.ts';
import { createUniqueId } from '../src/utils/random.ts';
import { verifyLedgerIntegrity } from '../src/wallet/demoLedger.ts';
import {
  applySimulatedTopUp,
  awardMissionBonus,
  createInitialWalletState,
  createSimulatedWithdrawal,
  recordInstantRound,
  reserveRoundStake,
  resetWalletState,
  resolveSimulatedWithdrawal,
  settleReservedRound,
} from '../src/wallet/demoWallet.ts';

export interface PublicCrashRound {
  roundId: string;
  stake: number;
  autoCashOut: number | null;
  status: CrashRound['status'];
  settled: boolean;
  cashoutMultiplier: number | null;
  crashPoint: number | null;
  demoReturn: number;
  netChange: number;
  startedAtMs: number;
  settledAtIso: string | null;
  currentMultiplier: number;
}

interface AdminAuthRecord {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface PersistedServerState {
  version: 1;
  wallet: WalletState;
  config: DemoConfig;
  configLogs: ConfigChangeLog[];
  withdrawals: SimulatedWithdrawalRequest[];
  activeCrashRound: CrashRound | null;
  adminAuth: AdminAuthRecord | null;
  missions: StoredMissionState;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'spinx-state.json');

if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid state file path configuration.');
}

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  return fromEnv && fromEnv.length >= 16 ? fromEnv : EPHEMERAL_SESSION_SECRET;
}

function getEnvAdminPasscode(): string | null {
  const raw = process.env.ADMIN_PASSCODE?.trim();
  return raw && raw.length > 0 ? raw : null;
}

function toPublicCrashRound(
  round: CrashRound,
  currentMultiplier: number
): PublicCrashRound {
  const isSettled = round.status !== 'RUNNING' && round.settled;
  return {
    roundId: round.roundId,
    stake: round.stake,
    autoCashOut: round.autoCashOut,
    status: round.status,
    settled: round.settled,
    cashoutMultiplier: round.cashoutMultiplier,
    crashPoint: isSettled ? round.crashPoint : null,
    demoReturn: round.demoReturn,
    netChange: round.netChange,
    startedAtMs: round.startedAtMs,
    settledAtIso: round.settledAtIso,
    currentMultiplier,
  };
}

function createFreshState(): PersistedServerState {
  const config = getDefaultDemoConfig();
  return {
    version: 1,
    wallet: createInitialWalletState(config.initialBalance),
    config,
    configLogs: [],
    withdrawals: [],
    activeCrashRound: null,
    adminAuth: null,
    missions: createInitialMissionState(),
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadState(): PersistedServerState {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const fresh = createFreshState();
    saveState(fresh);
    return fresh;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedServerState>;
    const defaults = getDefaultDemoConfig();

    const config: DemoConfig = {
      initialBalance:
        typeof parsed.config?.initialBalance === 'number' &&
        Number.isInteger(parsed.config.initialBalance) &&
        parsed.config.initialBalance >= 100 &&
        parsed.config.initialBalance <= 1_000_000
          ? parsed.config.initialBalance
          : defaults.initialBalance,
      wheelSegments:
        parsed.config?.wheelSegments &&
        validateWheelSegments(parsed.config.wheelSegments).valid
          ? parsed.config.wheelSegments
          : defaults.wheelSegments,
      lottoEntryCost:
        typeof parsed.config?.lottoEntryCost === 'number' &&
        Number.isInteger(parsed.config.lottoEntryCost) &&
        parsed.config.lottoEntryCost >= 0 &&
        parsed.config.lottoEntryCost <= 5000
          ? parsed.config.lottoEntryCost
          : defaults.lottoEntryCost,
      lottoRewardTable:
        parsed.config?.lottoRewardTable &&
        typeof parsed.config.lottoRewardTable === 'object'
          ? { ...defaults.lottoRewardTable, ...parsed.config.lottoRewardTable }
          : defaults.lottoRewardTable,
      sessionReminderMinutes:
        typeof parsed.config?.sessionReminderMinutes === 'number' &&
        Number.isInteger(parsed.config.sessionReminderMinutes) &&
        parsed.config.sessionReminderMinutes >= 0 &&
        parsed.config.sessionReminderMinutes <= 180
          ? parsed.config.sessionReminderMinutes
          : defaults.sessionReminderMinutes,
    };

    let wallet = createInitialWalletState(config.initialBalance);
    if (
      parsed.wallet &&
      Array.isArray(parsed.wallet.ledger) &&
      Array.isArray(parsed.wallet.activity) &&
      parsed.wallet.ledger.length > 0
    ) {
      const check = verifyLedgerIntegrity(parsed.wallet.ledger);
      if (check.valid) {
        wallet = {
          balance: check.computedBalance,
          ledger: parsed.wallet.ledger,
          activity: parsed.wallet.activity,
        };
      }
    }

    return {
      version: 1,
      wallet,
      config,
      configLogs: Array.isArray(parsed.configLogs) ? parsed.configLogs.slice(0, 50) : [],
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
      activeCrashRound:
        parsed.activeCrashRound &&
        parsed.activeCrashRound.status === 'RUNNING' &&
        !parsed.activeCrashRound.settled
          ? parsed.activeCrashRound
          : null,
      adminAuth:
        parsed.adminAuth &&
        typeof parsed.adminAuth.salt === 'string' &&
        typeof parsed.adminAuth.hash === 'string'
          ? parsed.adminAuth
          : null,
      missions: normalizeMissionState(parsed.missions),
    };
  } catch {
    const fresh = createFreshState();
    saveState(fresh);
    return fresh;
  }
}

function saveState(state: PersistedServerState): void {
  ensureDataDir();
  const tmpFile = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, STATE_FILE);
}

let cachedState: PersistedServerState = loadState();

function persistAndUpdate(next: PersistedServerState): void {
  saveState(next);
  cachedState = next;
}

function settleCrashIfDue(state: PersistedServerState): {
  state: PersistedServerState;
  publicRound: PublicCrashRound | null;
  settled: boolean;
} {
  const round = state.activeCrashRound;
  if (!round) {
    return { state, publicRound: null, settled: false };
  }

  const elapsedMs = Math.max(0, Date.now() - round.startedAtMs);
  const tick = evaluateCrashTick(round, elapsedMs);
  if (!tick.justSettled) {
    return {
      state,
      publicRound: toPublicCrashRound(round, tick.currentMultiplier),
      settled: false,
    };
  }

  const settledRound = tick.round;
  const summary =
    settledRound.status === 'CASHED_OUT' && settledRound.cashoutMultiplier !== null
      ? `Cashed out at ${settledRound.cashoutMultiplier.toFixed(2)}×`
      : `Crashed at ${settledRound.crashPoint.toFixed(2)}×`;

  const settledRes = settleReservedRound(state.wallet, {
    roundId: settledRound.roundId,
    game: 'crash',
    gameName: 'Ndege Mtaani',
    stake: settledRound.stake,
    payout: settledRound.demoReturn,
    resultSummary: summary,
    timestamp: settledRound.settledAtIso ?? new Date().toISOString(),
    auditDetails: {
      crashPoint: settledRound.crashPoint,
      autoCashOut: settledRound.autoCashOut,
      cashoutMultiplier: settledRound.cashoutMultiplier,
      status: settledRound.status,
    },
  });

  if (!settledRes.ok) {
    const cleared: PersistedServerState = {
      ...state,
      activeCrashRound: null,
    };
    persistAndUpdate(cleared);
    return {
      state: cleared,
      publicRound: toPublicCrashRound(settledRound, tick.currentMultiplier),
      settled: true,
    };
  }

  const nextState: PersistedServerState = {
    ...state,
    wallet: settledRes.state,
    activeCrashRound: null,
    missions: recordGameMissionProgress(state.missions, 'crash'),
  };
  persistAndUpdate(nextState);
  return {
    state: nextState,
    publicRound: toPublicCrashRound(settledRound, tick.currentMultiplier),
    settled: true,
  };
}

export function getPublicAppState() {
  const check = settleCrashIfDue(cachedState);
  const synced = syncDailyCheckIn(check.state.missions);
  let state = check.state;
  if (synced.changed) {
    state = { ...state, missions: synced.state };
    persistAndUpdate(state);
  }
  return {
    wallet: state.wallet,
    config: state.config,
    configLogs: state.configLogs,
    withdrawals: state.withdrawals,
    activeCrash: check.publicRound,
    missions: buildMissionsSnapshot(state.missions),
  };
}

export function playWheelRoundServer(
  stake: number
):
  | { ok: true; wallet: WalletState; outcome: SpinRoundOutcome; missions: MissionsSnapshot }
  | { ok: false; error: string } {
  const spinRes = createSpinOutcome(
    stake,
    cachedState.wallet.balance,
    cachedState.config.wheelSegments
  );
  if (!spinRes.ok) {
    return spinRes;
  }

  const { outcome } = spinRes;
  const commit = recordInstantRound(cachedState.wallet, {
    roundId: outcome.roundId,
    game: 'wheel',
    gameName: 'Spin & Win',
    stake: outcome.stake,
    payout: outcome.demoReturn,
    resultSummary: `Landed on ${outcome.segment.label}`,
    timestamp: outcome.timestamp,
    auditDetails: {
      segmentId: outcome.segment.id,
      multiplier: outcome.segment.multiplier,
    },
  });

  if (!commit.ok) {
    return { ok: false, error: commit.error };
  }

  const nextMissions = recordGameMissionProgress(cachedState.missions, 'wheel');
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: commit.state,
    missions: nextMissions,
  };
  persistAndUpdate(nextState);
  return {
    ok: true,
    wallet: nextState.wallet,
    outcome,
    missions: buildMissionsSnapshot(nextMissions),
  };
}

export function startCrashRoundServer(
  stake: number,
  autoCashOut: number | null
):
  | { ok: true; wallet: WalletState; round: PublicCrashRound }
  | { ok: false; error: string } {
  // Settle any overdue active round first
  const preCheck = settleCrashIfDue(cachedState);
  if (preCheck.state.activeCrashRound) {
    return { ok: false, error: 'A Ndege Mtaani flight round is already active.' };
  }

  const autoCheck = validateAutoCashOut(autoCashOut);
  if (!autoCheck.valid) {
    return { ok: false, error: autoCheck.error ?? 'Invalid auto cash-out.' };
  }

  const created = createCrashRound(
    stake,
    preCheck.state.wallet.balance,
    autoCashOut,
    Date.now()
  );
  if (!created.ok) {
    return created;
  }

  const reserved = reserveRoundStake(preCheck.state.wallet, {
    roundId: created.round.roundId,
    gameName: 'Ndege Mtaani',
    stake: created.round.stake,
    timestamp: new Date(created.round.startedAtMs).toISOString(),
  });
  if (!reserved.ok) {
    return { ok: false, error: reserved.error };
  }

  const nextState: PersistedServerState = {
    ...preCheck.state,
    wallet: reserved.state,
    activeCrashRound: created.round,
  };
  persistAndUpdate(nextState);

  return {
    ok: true,
    wallet: nextState.wallet,
    round: toPublicCrashRound(created.round, multiplierAtElapsedMs(0)),
  };
}

export function tickCrashRoundServer(): {
  ok: true;
  wallet: WalletState;
  round: PublicCrashRound | null;
  settled: boolean;
  missions: MissionsSnapshot;
} {
  const res = settleCrashIfDue(cachedState);
  return {
    ok: true,
    wallet: res.state.wallet,
    round: res.publicRound,
    settled: res.settled,
    missions: buildMissionsSnapshot(res.state.missions),
  };
}

export function cashoutCrashRoundServer():
  | { ok: true; wallet: WalletState; round: PublicCrashRound; missions: MissionsSnapshot }
  | { ok: false; error: string } {
  const round = cachedState.activeCrashRound;
  if (!round || round.status !== 'RUNNING' || round.settled) {
    return { ok: false, error: 'No active Ndege Mtaani round to cash out.' };
  }

  const elapsedMs = Math.max(0, Date.now() - round.startedAtMs);
  // Check auto cashout boundary first if elapsed already crossed autoCashOut before crashPoint
  const tickFirst = evaluateCrashTick(round, elapsedMs);
  let finalRound: CrashRound;
  if (tickFirst.justSettled) {
    finalRound = tickFirst.round;
  } else {
    const manualRes = settleManualCashOut(round, elapsedMs);
    if (!manualRes.ok) {
      return manualRes;
    }
    finalRound = manualRes.round;
  }

  const summary =
    finalRound.status === 'CASHED_OUT' && finalRound.cashoutMultiplier !== null
      ? `Cashed out at ${finalRound.cashoutMultiplier.toFixed(2)}×`
      : `Crashed at ${finalRound.crashPoint.toFixed(2)}×`;

  const settledRes = settleReservedRound(cachedState.wallet, {
    roundId: finalRound.roundId,
    game: 'crash',
    gameName: 'Ndege Mtaani',
    stake: finalRound.stake,
    payout: finalRound.demoReturn,
    resultSummary: summary,
    timestamp: finalRound.settledAtIso ?? new Date().toISOString(),
    auditDetails: {
      crashPoint: finalRound.crashPoint,
      autoCashOut: finalRound.autoCashOut,
      cashoutMultiplier: finalRound.cashoutMultiplier,
      status: finalRound.status,
    },
  });

  if (!settledRes.ok) {
    return { ok: false, error: settledRes.error };
  }

  const nextMissions = recordGameMissionProgress(cachedState.missions, 'crash');
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: settledRes.state,
    activeCrashRound: null,
    missions: nextMissions,
  };
  persistAndUpdate(nextState);

  const mult =
    finalRound.status === 'CASHED_OUT' && finalRound.cashoutMultiplier !== null
      ? finalRound.cashoutMultiplier
      : finalRound.crashPoint;

  return {
    ok: true,
    wallet: nextState.wallet,
    round: toPublicCrashRound(finalRound, mult),
    missions: buildMissionsSnapshot(nextMissions),
  };
}

export function playLottoRoundServer(
  selectedNumbers: number[]
):
  | { ok: true; wallet: WalletState; outcome: LottoRoundOutcome; missions: MissionsSnapshot }
  | { ok: false; error: string } {
  const evalRes = evaluateLottoRound(
    selectedNumbers,
    cachedState.config.lottoEntryCost,
    cachedState.wallet.balance,
    cachedState.config.lottoRewardTable
  );
  if (!evalRes.ok) {
    return evalRes;
  }

  const { outcome } = evalRes;
  const commit = recordInstantRound(cachedState.wallet, {
    roundId: outcome.roundId,
    game: 'lotto',
    gameName: 'Lucky Lotto',
    stake: outcome.entryCost,
    payout: outcome.demoReturn,
    resultSummary: `${outcome.matchCount} ${outcome.matchCount === 1 ? 'match' : 'matches'} (${outcome.drawNumbers.join(', ')})`,
    timestamp: outcome.timestamp,
    auditDetails: {
      selectedNumbers: outcome.selectedNumbers,
      drawNumbers: outcome.drawNumbers,
      matchedNumbers: outcome.matchedNumbers,
      matchCount: outcome.matchCount,
    },
  });

  if (!commit.ok) {
    return { ok: false, error: commit.error };
  }

  const nextMissions = recordGameMissionProgress(cachedState.missions, 'lotto');
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: commit.state,
    missions: nextMissions,
  };
  persistAndUpdate(nextState);
  return {
    ok: true,
    wallet: nextState.wallet,
    outcome,
    missions: buildMissionsSnapshot(nextMissions),
  };
}

export function claimMissionRewardServer(
  missionId: string
):
  | {
      ok: true;
      wallet: WalletState;
      missions: MissionsSnapshot;
      reward: number;
      title: string;
    }
  | { ok: false; error: string } {
  const claimRes = claimMissionStateReward(
    cachedState.missions,
    missionId as MissionId
  );
  if (!claimRes.ok) {
    return claimRes;
  }

  const walletRes = awardMissionBonus(
    cachedState.wallet,
    missionId,
    claimRes.title,
    claimRes.reward
  );
  if (!walletRes.ok) {
    return walletRes;
  }

  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: walletRes.state,
    missions: claimRes.state,
  };
  persistAndUpdate(nextState);

  return {
    ok: true,
    wallet: nextState.wallet,
    missions: buildMissionsSnapshot(claimRes.state),
    reward: claimRes.reward,
    title: claimRes.title,
  };
}

export function topUpDemoServer(
  amount: number,
  phoneRef?: string
): { ok: true; wallet: WalletState } | { ok: false; error: string } {
  const res = applySimulatedTopUp(cachedState.wallet, amount, phoneRef);
  if (!res.ok) return res;

  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: res.state,
  };
  persistAndUpdate(nextState);
  return { ok: true, wallet: nextState.wallet };
}

export function requestWithdrawalServer(
  amount: number,
  accountRef: string
):
  | {
      ok: true;
      wallet: WalletState;
      request: SimulatedWithdrawalRequest;
      withdrawals: SimulatedWithdrawalRequest[];
    }
  | { ok: false; error: string } {
  const res = createSimulatedWithdrawal(cachedState.wallet, amount, accountRef);
  if (!res.ok) return res;

  const nextWithdrawals = [res.request, ...cachedState.withdrawals];
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: res.state,
    withdrawals: nextWithdrawals,
  };
  persistAndUpdate(nextState);
  return {
    ok: true,
    wallet: nextState.wallet,
    request: res.request,
    withdrawals: nextWithdrawals,
  };
}

export function resetWalletServer(): {
  ok: true;
  wallet: WalletState;
  withdrawals: SimulatedWithdrawalRequest[];
} {
  const nextWallet = resetWalletState(cachedState.config.initialBalance);
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: nextWallet,
    withdrawals: [],
    activeCrashRound: null,
  };
  persistAndUpdate(nextState);
  return {
    ok: true,
    wallet: nextState.wallet,
    withdrawals: nextState.withdrawals,
  };
}

// --- Admin Authentication & Control Plane ---

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function hashPasscodeWithScrypt(passcode: string, salt: string): string {
  return crypto.scryptSync(passcode, salt, 64).toString('hex');
}

export function getAdminAuthStatus(): { configured: boolean; viaEnv: boolean } {
  if (getEnvAdminPasscode() !== null) {
    return { configured: true, viaEnv: true };
  }
  return {
    configured: cachedState.adminAuth !== null,
    viaEnv: false,
  };
}

export function issueAdminToken(): string {
  const payload = {
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as { role?: string; exp?: number };
    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export function claimAdminPasscodeServer(
  passcode: string
): { ok: true; token: string } | { ok: false; status: number; error: string } {
  const status = getAdminAuthStatus();
  if (status.configured) {
    return {
      ok: false,
      status: 409,
      error: 'Admin passcode is already configured.',
    };
  }

  const trimmed = passcode.trim();
  if (trimmed.length < 8 || trimmed.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Passcode must be between 8 and 128 characters.',
    };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasscodeWithScrypt(trimmed, salt);
  const nextState: PersistedServerState = {
    ...cachedState,
    adminAuth: {
      salt,
      hash,
      claimedAt: new Date().toISOString(),
    },
  };
  persistAndUpdate(nextState);
  return { ok: true, token: issueAdminToken() };
}

export function loginAdminServer(
  passcode: string
): { ok: true; token: string } | { ok: false; status: number; error: string } {
  const envPass = getEnvAdminPasscode();
  const trimmed = passcode.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Enter your Admin passcode.' };
  }

  if (envPass !== null) {
    const a = sha256Digest(trimmed);
    const b = sha256Digest(envPass);
    if (!crypto.timingSafeEqual(a, b)) {
      return { ok: false, status: 401, error: 'Invalid Admin passcode.' };
    }
    return { ok: true, token: issueAdminToken() };
  }

  if (!cachedState.adminAuth) {
    return {
      ok: false,
      status: 400,
      error: 'Admin passcode has not been initialized yet.',
    };
  }

  const candidateHex = hashPasscodeWithScrypt(trimmed, cachedState.adminAuth.salt);
  const candidateBuf = Buffer.from(candidateHex, 'hex');
  const storedBuf = Buffer.from(cachedState.adminAuth.hash, 'hex');
  if (
    candidateBuf.length !== storedBuf.length ||
    !crypto.timingSafeEqual(candidateBuf, storedBuf)
  ) {
    return { ok: false, status: 401, error: 'Invalid Admin passcode.' };
  }

  return { ok: true, token: issueAdminToken() };
}

export function buildAdminOverview(): AdminOverviewData {
  const check = settleCrashIfDue(cachedState);
  const state = check.state;
  const activity = state.wallet.activity;

  const gameMeta: { game: GameId; gameName: string }[] = [
    { game: 'crash', gameName: 'Ndege Mtaani' },
    { game: 'wheel', gameName: 'Spin & Win' },
    { game: 'lotto', gameName: 'Lucky Lotto' },
  ];

  const gameBreakdown: AdminGameBreakdown[] = gameMeta.map(({ game, gameName }) => {
    const rows = activity.filter((a) => a.game === game);
    const totalStaked = rows.reduce((sum, r) => sum + r.stake, 0);
    const totalReturned = rows.reduce((sum, r) => sum + r.payout, 0);
    const grossRevenue = totalStaked - totalReturned;
    const houseEdgePct =
      totalStaked > 0 ? Number(((grossRevenue / totalStaked) * 100).toFixed(2)) : 0;

    return {
      game,
      gameName,
      rounds: rows.length,
      totalStaked,
      totalReturned,
      grossRevenue,
      houseEdgePct,
    };
  });

  const totalStaked = activity.reduce((sum, r) => sum + r.stake, 0);
  const totalReturned = activity.reduce((sum, r) => sum + r.payout, 0);
  const grossGamingRevenue = totalStaked - totalReturned;
  const houseEdgePct =
    totalStaked > 0
      ? Number(((grossGamingRevenue / totalStaked) * 100).toFixed(2))
      : 0;

  const pendingWithdrawals = state.withdrawals.filter((w) => w.status === 'PENDING');
  const approvedWithdrawals = state.withdrawals.filter((w) => w.status === 'APPROVED');
  const totalTopUpsVolume = state.wallet.ledger
    .filter((e) => e.type === 'SIMULATED_TOPUP')
    .reduce((sum, e) => sum + e.amount, 0);

  const ledgerCheck = verifyLedgerIntegrity(state.wallet.ledger);

  return {
    metrics: {
      totalStaked,
      totalReturned,
      grossGamingRevenue,
      houseEdgePct,
      roundCount: activity.length,
      pendingWithdrawalsCount: pendingWithdrawals.length,
      pendingWithdrawalsVolume: pendingWithdrawals.reduce((s, w) => s + w.amount, 0),
      approvedWithdrawalsVolume: approvedWithdrawals.reduce((s, w) => s + w.amount, 0),
      totalTopUpsVolume,
      currentPlayerBalance: state.wallet.balance,
      ledgerValid: ledgerCheck.valid && ledgerCheck.computedBalance === state.wallet.balance,
      ledgerComputedBalance: ledgerCheck.computedBalance,
    },
    gameBreakdown,
    wallet: state.wallet,
    withdrawals: state.withdrawals,
    config: state.config,
    configLogs: state.configLogs,
  };
}

export function reviewWithdrawalAdmin(
  id: string,
  action: 'APPROVE' | 'REJECT',
  adminNote?: string
): { ok: true; overview: AdminOverviewData } | { ok: false; error: string } {
  const target = cachedState.withdrawals.find((w) => w.id === id);
  if (!target) {
    return { ok: false, error: 'Withdrawal request not found.' };
  }

  const res = resolveSimulatedWithdrawal(cachedState.wallet, target, action, adminNote);
  if (!res.ok) {
    return res;
  }

  const nextWithdrawals = cachedState.withdrawals.map((w) =>
    w.id === id ? res.request : w
  );
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: res.state,
    withdrawals: nextWithdrawals,
  };
  persistAndUpdate(nextState);
  return { ok: true, overview: buildAdminOverview() };
}

export function updateConfigAdmin(
  nextConfig: DemoConfig,
  summary: string
): { ok: true; overview: AdminOverviewData } | { ok: false; error: string } {
  if (
    !Number.isInteger(nextConfig.initialBalance) ||
    nextConfig.initialBalance < 100 ||
    nextConfig.initialBalance > 1_000_000
  ) {
    return {
      ok: false,
      error: 'Initial balance must be an integer between 100 and 1,000,000 Ksh.',
    };
  }
  if (
    !Number.isInteger(nextConfig.lottoEntryCost) ||
    nextConfig.lottoEntryCost < 0 ||
    nextConfig.lottoEntryCost > 5000
  ) {
    return {
      ok: false,
      error: 'Lotto entry cost must be an integer between 0 and 5,000 Ksh.',
    };
  }
  const segValidation = validateWheelSegments(nextConfig.wheelSegments);
  if (!segValidation.valid) {
    return { ok: false, error: segValidation.error ?? 'Invalid wheel segments.' };
  }
  if (
    !Number.isInteger(nextConfig.sessionReminderMinutes) ||
    nextConfig.sessionReminderMinutes < 0 ||
    nextConfig.sessionReminderMinutes > 180
  ) {
    return { ok: false, error: 'Break reminder minutes must be between 0 and 180.' };
  }

  for (let m = 0; m <= 5; m++) {
    const val = nextConfig.lottoRewardTable?.[m];
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > 1_000_000) {
      return {
        ok: false,
        error: `Lotto reward for ${m} matches must be a non-negative integer.`,
      };
    }
  }

  const cleanSummary =
    summary.trim().slice(0, 200) || 'Updated Bet Mtaani server demo configuration';
  const nextLog: ConfigChangeLog = {
    id: createUniqueId('cfg'),
    timestamp: new Date().toISOString(),
    summary: cleanSummary,
  };

  const nextState: PersistedServerState = {
    ...cachedState,
    config: nextConfig,
    configLogs: [nextLog, ...cachedState.configLogs].slice(0, 50),
  };
  persistAndUpdate(nextState);
  return { ok: true, overview: buildAdminOverview() };
}

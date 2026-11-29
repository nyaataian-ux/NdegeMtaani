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
import { normalizeAdSlots, validateAdSlots } from '../src/ads/adConfig.ts';
import {
  DEFAULT_FOOTBALL_CONFIG,
  createFootballMatch,
  getFootballBettingMarket,
  getFootballLeagueId,
  getNextFootballKickoffAtMs,
  getFootballMatchStatus,
  buildFootballStandings,
  getFootballSelectionResult,
  normalizeFootballConfig,
  toPublicFootballMatch,
  validateFootballConfig,
  FOOTBALL_ODDS,
} from '../src/games/football/footballEngine.ts';
import type {
  AdminGameBreakdown,
  AdminOverviewData,
  ConfigChangeLog,
  DemoConfig,
  FootballConfig,
  GameId,
  FootballBet,
  FootballMatch,
  FootballSelection,
  FootballStateSnapshot,
  MissionId,
  MissionsSnapshot,
  MpesaCallbackOutcome,
  MpesaCallbackRecord,
  MpesaDepositRecord,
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
  applyMpesaDeposit,
  applySimulatedTopUp,
  awardMissionBonus,
  createInitialWalletState,
  createSimulatedWithdrawal,
  MAX_MPESA_DEPOSIT,
  MIN_MPESA_DEPOSIT,
  recordInstantRound,
  refundFailedB2CWithdrawal,
  reserveRoundStake,
  resetWalletState,
  resolveSimulatedWithdrawal,
  settleReservedRound,
} from '../src/wallet/demoWallet.ts';
import {
  doesCallbackPhoneMatch,
  formatDarajaResultMessage,
  getMpesaDarajaStatus,
  initiateB2CPayout,
  initiateStkPush,
  maskKenyanMsisdn,
  normalizeKenyanMsisdn,
  parseB2CResultPayload,
  parseStkCallbackPayload,
  queryStkPushStatus,
  testDarajaOAuthConnection,
} from './mpesaDaraja.ts';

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
  withdrawalMsisdnById: Record<string, string>;
  mpesaDepositMsisdnById: Record<string, string>;
  mpesaDeposits: MpesaDepositRecord[];
  mpesaCallbacks: MpesaCallbackRecord[];
  activeCrashRound: CrashRound | null;
  footballMatches: FootballMatch[];
  footballBets: FootballBet[];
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
    withdrawalMsisdnById: {},
    mpesaDepositMsisdnById: {},
    mpesaDeposits: [],
    mpesaCallbacks: [],
    activeCrashRound: null,
    footballMatches: [],
    footballBets: [],
    adminAuth: null,
    missions: createInitialMissionState(),
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function isFootballMatchRecord(value: unknown): value is FootballMatch {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const match = value as Record<string, unknown>;
  if (
    typeof match.id !== 'string' ||
    typeof match.leagueId !== 'string' ||
    typeof match.leagueName !== 'string' ||
    typeof match.homeTeam !== 'string' ||
    typeof match.awayTeam !== 'string' ||
    typeof match.kickoffAtMs !== 'number' ||
    typeof match.endsAtMs !== 'number' ||
    typeof match.createdAtMs !== 'number' ||
    !Number.isFinite(match.kickoffAtMs) ||
    !Number.isFinite(match.endsAtMs) ||
    !Number.isFinite(match.createdAtMs) ||
    match.endsAtMs <= match.kickoffAtMs ||
    !['UPCOMING', 'IN_PLAY', 'FINISHED'].includes(String(match.status)) ||
    !Array.isArray(match.goals) ||
    match.goals.length > 10 ||
    typeof match.finalScore !== 'object' ||
    match.finalScore === null ||
    Array.isArray(match.finalScore)
  ) {
    return false;
  }

  const score = match.finalScore as Record<string, unknown>;
  if (
    !Number.isInteger(score.home) ||
    !Number.isInteger(score.away) ||
    Number(score.home) < 0 ||
    Number(score.away) < 0
  ) {
    return false;
  }

  let homeGoals = 0;
  let awayGoals = 0;
  const goalIds = new Set<string>();
  for (const rawGoal of match.goals) {
    if (typeof rawGoal !== 'object' || rawGoal === null || Array.isArray(rawGoal)) {
      return false;
    }
    const goal = rawGoal as Record<string, unknown>;
    if (
      typeof goal.id !== 'string' ||
      typeof goal.atMs !== 'number' ||
      !Number.isInteger(goal.atMs) ||
      goal.atMs < 0 ||
      goal.atMs >= match.endsAtMs - match.kickoffAtMs ||
      (goal.team !== 'HOME' && goal.team !== 'AWAY') ||
      goalIds.has(goal.id)
    ) {
      return false;
    }
    goalIds.add(goal.id);
    if (goal.team === 'HOME') homeGoals += 1;
    else awayGoals += 1;
  }
  if (match.events !== undefined) {
    if (!Array.isArray(match.events) || match.events.length > 100) return false;
    const eventIds = new Set<string>();
    for (const rawEvent of match.events) {
      if (typeof rawEvent !== 'object' || rawEvent === null || Array.isArray(rawEvent)) {
        return false;
      }
      const event = rawEvent as Record<string, unknown>;
      if (
        typeof event.id !== 'string' ||
        typeof event.atMs !== 'number' ||
        !Number.isInteger(event.atMs) ||
        event.atMs < 0 ||
        event.atMs >= match.endsAtMs - match.kickoffAtMs ||
        !['HOME', 'AWAY', 'NEUTRAL'].includes(String(event.team)) ||
        ![
          'KICK_OFF',
          'GOAL',
          'SAVE',
          'SHOT_WIDE',
          'CORNER',
          'FOUL',
          'YELLOW_CARD',
          'SUBSTITUTION',
          'HALF_TIME',
          'FULL_TIME',
        ].includes(String(event.type)) ||
        typeof event.detail !== 'string' ||
        event.detail.length > 200 ||
        eventIds.has(event.id)
      ) {
        return false;
      }
      eventIds.add(event.id);
    }
  }
  return score.home === homeGoals && score.away === awayGoals;
}

function isFootballBetRecord(value: unknown): value is FootballBet {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const bet = value as Record<string, unknown>;
  const validStatus = ['OPEN', 'WON', 'LOST', 'VOID'].includes(String(bet.status));
  const validSelection =
    bet.selection === 'HOME' || bet.selection === 'DRAW' || bet.selection === 'AWAY';
  const validMarket = bet.market === 'PRE_MATCH' || bet.market === 'IN_PLAY';
  if (
    typeof bet.id !== 'string' ||
    typeof bet.matchId !== 'string' ||
    typeof bet.stake !== 'number' ||
    !Number.isInteger(bet.stake) ||
    bet.stake < 10 ||
    typeof bet.odds !== 'number' ||
    typeof bet.payout !== 'number' ||
    !Number.isInteger(bet.payout) ||
    bet.payout < 0 ||
    typeof bet.createdAt !== 'string' ||
    !validStatus ||
    !validSelection ||
    !validMarket ||
    bet.odds !== FOOTBALL_ODDS[bet.selection as FootballSelection]
  ) {
    return false;
  }
  return (
    (bet.status === 'OPEN' && bet.payout === 0 && bet.settledAt === null) ||
    (bet.status !== 'OPEN' && typeof bet.settledAt === 'string')
  );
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
      adSlots: normalizeAdSlots(parsed.config?.adSlots),
      football: (() => {
        const normalizedFootball = normalizeFootballConfig(parsed.config?.football);
        const legacyDefault = ['Nairobi Premier', 'Coastal League', 'Great Rift League'];
        const isLegacyDefault =
          normalizedFootball.leagueNames.length === legacyDefault.length &&
          normalizedFootball.leagueNames.every((name, idx) => name === legacyDefault[idx]);
        return isLegacyDefault
          ? { ...normalizedFootball, leagueNames: [...DEFAULT_FOOTBALL_CONFIG.leagueNames] }
          : normalizedFootball;
      })(),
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

    const footballMatches = Array.isArray(parsed.footballMatches)
      ? parsed.footballMatches.filter(isFootballMatchRecord)
      : [];
    const matchIds = new Set(footballMatches.map((match) => match.id));
    const footballBets = Array.isArray(parsed.footballBets)
      ? parsed.footballBets.filter(
          (bet): bet is FootballBet =>
            isFootballBetRecord(bet) &&
            matchIds.has(bet.matchId) &&
            (bet.status !== 'OPEN' ||
              (wallet.ledger.some(
                (entry) => entry.roundId === bet.id && entry.type === 'DEMO_STAKE'
              ) &&
                !wallet.activity.some((entry) => entry.roundId === bet.id)))
        )
      : [];

    return {
      version: 1,
      wallet,
      config,
      configLogs: Array.isArray(parsed.configLogs) ? parsed.configLogs.slice(0, 50) : [],
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
      withdrawalMsisdnById:
        parsed.withdrawalMsisdnById &&
        typeof parsed.withdrawalMsisdnById === 'object' &&
        !Array.isArray(parsed.withdrawalMsisdnById)
          ? (parsed.withdrawalMsisdnById as Record<string, string>)
          : {},
      mpesaDepositMsisdnById:
        parsed.mpesaDepositMsisdnById &&
        typeof parsed.mpesaDepositMsisdnById === 'object' &&
        !Array.isArray(parsed.mpesaDepositMsisdnById)
          ? (parsed.mpesaDepositMsisdnById as Record<string, string>)
          : {},
      mpesaDeposits: Array.isArray(parsed.mpesaDeposits)
        ? parsed.mpesaDeposits.slice(0, 100)
        : [],
      mpesaCallbacks: Array.isArray(parsed.mpesaCallbacks)
        ? parsed.mpesaCallbacks.slice(0, 100)
        : [],
      activeCrashRound:
        parsed.activeCrashRound &&
        parsed.activeCrashRound.status === 'RUNNING' &&
        !parsed.activeCrashRound.settled
          ? parsed.activeCrashRound
          : null,
      footballMatches,
      footballBets,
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

function ensureFootballSchedule(state: PersistedServerState, nowMs: number): {
  matches: FootballMatch[];
  changed: boolean;
} {
  const matches = [...state.footballMatches];
  let changed = false;
  const config = state.config.football ?? DEFAULT_FOOTBALL_CONFIG;

  config.leagueNames.forEach((leagueName, leagueIndex) => {
    const leagueId = getFootballLeagueId(leagueName, leagueIndex);
    const leagueMatches = () =>
      matches
        .filter((match) => match.leagueId === leagueId)
        .sort((a, b) => a.kickoffAtMs - b.kickoffAtMs);
    const orderedMatches = leagueMatches();
    for (let index = 1; index < orderedMatches.length; index += 1) {
      const previous = orderedMatches[index - 1];
      const current = orderedMatches[index];
      if (getFootballMatchStatus(current, nowMs) !== 'UPCOMING') continue;
      const minimumKickoff = Math.max(
        previous.kickoffAtMs + config.scheduleIntervalSeconds * 1000,
        previous.endsAtMs + config.betweenMatchBreakSeconds * 1000
      );
      if (current.kickoffAtMs >= minimumKickoff) continue;

      const durationMs = current.endsAtMs - current.kickoffAtMs;
      const shifted = {
        ...current,
        kickoffAtMs: minimumKickoff,
        endsAtMs: minimumKickoff + durationMs,
      };
      matches[matches.findIndex((match) => match.id === current.id)] = shifted;
      orderedMatches[index] = shifted;
      changed = true;
    }
    const scheduledCount = () =>
      leagueMatches().filter(
        (match) => getFootballMatchStatus(match, nowMs) === 'UPCOMING'
      ).length;

    while (scheduledCount() < 2) {
      const currentLeagueMatches = leagueMatches();
      const latest = currentLeagueMatches[currentLeagueMatches.length - 1];
      const kickoffAtMs = getNextFootballKickoffAtMs(
        latest ?? null,
        nowMs,
        config.scheduleIntervalSeconds,
        config.betweenMatchBreakSeconds
      );
      matches.push(
        createFootballMatch(
          leagueName,
          leagueIndex,
          currentLeagueMatches.length,
          kickoffAtMs,
          config.durationSeconds
        )
      );
      changed = true;
    }
  });

  return { matches, changed };
}

function advanceFootballState(state: PersistedServerState, nowMs: number): {
  state: PersistedServerState;
  changed: boolean;
} {
  let changed = false;
  let wallet = state.wallet;
  let matches = state.footballMatches.map((match) => {
    const status = getFootballMatchStatus(match, nowMs);
    if (match.status !== status) {
      changed = true;
      return { ...match, status };
    }
    return match;
  });
  let bets = [...state.footballBets];

  const completedMatchIds = new Set(
    matches.filter((match) => match.status === 'FINISHED').map((match) => match.id)
  );
  bets = bets.map((bet) => {
    if (bet.status !== 'OPEN' || !completedMatchIds.has(bet.matchId)) return bet;
    const match = matches.find((item) => item.id === bet.matchId);
    if (!match) {
      throw new Error(`Football settlement cannot find match ${bet.matchId}.`);
    }
    const result = getFootballSelectionResult(match.finalScore);
    const won = bet.selection === result;
    const payout = won ? Math.floor(bet.stake * bet.odds) : 0;
    const settledAt = new Date(match.endsAtMs).toISOString();
    const settlement = settleReservedRound(wallet, {
      roundId: bet.id,
      game: 'football',
      gameName: `Virtual Football · ${match.leagueName}`,
      stake: bet.stake,
      payout,
      resultSummary: `${match.homeTeam} ${match.finalScore.home}–${match.finalScore.away} ${match.awayTeam}; ${bet.selection} ${won ? 'won' : 'lost'}`,
      timestamp: settledAt,
      auditDetails: {
        matchId: match.id,
        league: match.leagueName,
        selection: bet.selection,
        result,
        odds: bet.odds,
        homeScore: match.finalScore.home,
        awayScore: match.finalScore.away,
        market: bet.market,
      },
    });
    if (!settlement.ok) {
      throw new Error(`Football bet ${bet.id} settlement failed: ${settlement.error}`);
    }
    wallet = settlement.state;
    changed = true;
    return {
      ...bet,
      status: won ? 'WON' : 'LOST',
      payout,
      settledAt,
    };
  });

  const scheduled = ensureFootballSchedule(
    { ...state, footballMatches: matches },
    nowMs
  );
  matches = scheduled.matches;
  changed = changed || scheduled.changed;

  const settledMatches = matches
    .filter((match) => match.status === 'FINISHED')
    .sort((a, b) => b.kickoffAtMs - a.kickoffAtMs);
  const keepFinished = new Set(settledMatches.slice(0, 1000).map((match) => match.id));
  const openMatchIds = new Set(
    bets.filter((bet) => bet.status === 'OPEN').map((bet) => bet.matchId)
  );
  const retainedMatches = matches.filter(
    (match) =>
      match.status !== 'FINISHED' ||
      keepFinished.has(match.id) ||
      openMatchIds.has(match.id)
  );
  if (retainedMatches.length !== matches.length) {
    matches = retainedMatches;
    changed = true;
  }

  const retainedBets = bets.filter(
    (bet, index) => bet.status === 'OPEN' || index < 500
  );
  if (retainedBets.length !== bets.length) changed = true;
  bets = retainedBets;

  if (!changed) return { state, changed: false };
  return {
    state: {
      ...state,
      wallet,
      footballMatches: matches,
      footballBets: bets,
    },
    changed: true,
  };
}

export function advanceFootballServer(): void {
  const result = advanceFootballState(cachedState, Date.now());
  if (result.changed) persistAndUpdate(result.state);
}

function createFootballSnapshot(
  state: PersistedServerState,
  nowMs: number
): FootballStateSnapshot {
  const activeMatches = state.footballMatches
    .filter((match) => match.status !== 'FINISHED')
    .sort((a, b) => a.kickoffAtMs - b.kickoffAtMs);
  const recentMatches = state.footballMatches
    .filter((match) => match.status === 'FINISHED')
    .sort((a, b) => b.kickoffAtMs - a.kickoffAtMs)
    .slice(0, 12);
  const matches = [...activeMatches, ...recentMatches]
    .map((match) => toPublicFootballMatch(match, nowMs))
    .sort((a, b) => a.kickoffAtMs - b.kickoffAtMs);

  return {
    serverTimeMs: nowMs,
    matches,
    standings: buildFootballStandings(
      state.footballMatches,
      (state.config.football ?? DEFAULT_FOOTBALL_CONFIG).leagueNames,
      nowMs
    ),
    bets: state.footballBets.slice(0, 30),
  };
}

export function getFootballStateServer(): {
  state: FootballStateSnapshot;
  wallet: WalletState;
  config: FootballConfig;
} {
  advanceFootballServer();
  const nowMs = Date.now();
  return {
    state: createFootballSnapshot(cachedState, nowMs),
    wallet: cachedState.wallet,
    config: cachedState.config.football,
  };
}

export function placeFootballBetServer(input: {
  matchId: unknown;
  selection: unknown;
  stake: unknown;
}):
  | {
      ok: true;
      wallet: WalletState;
      state: FootballStateSnapshot;
    }
  | { ok: false; error: string } {
  advanceFootballServer();
  const nowMs = Date.now();
  if (
    typeof input.matchId !== 'string' ||
    (input.selection !== 'HOME' &&
      input.selection !== 'DRAW' &&
      input.selection !== 'AWAY')
  ) {
    return { ok: false, error: 'Select a match and a valid 1X2 outcome.' };
  }
  if (typeof input.stake !== 'number' || !Number.isInteger(input.stake)) {
    return { ok: false, error: 'Enter a whole-number virtual Ksh stake.' };
  }

  const match = cachedState.footballMatches.find((item) => item.id === input.matchId);
  if (!match) return { ok: false, error: 'Match not found or no longer available.' };

  const market = getFootballBettingMarket(match, cachedState.config.football, nowMs);
  if (!market) {
    return { ok: false, error: 'Betting is suspended for this match.' };
  }

  const selection = input.selection as FootballSelection;
  const betId = createUniqueId('fbbet');
  const reserved = reserveRoundStake(cachedState.wallet, {
    roundId: betId,
    gameName: `Virtual Football · ${match.leagueName}`,
    stake: input.stake,
    timestamp: new Date(nowMs).toISOString(),
  });
  if (!reserved.ok) return { ok: false, error: reserved.error };

  const bet: FootballBet = {
    id: betId,
    matchId: match.id,
    selection,
    market,
    stake: input.stake,
    odds: FOOTBALL_ODDS[selection],
    status: 'OPEN',
    payout: 0,
    createdAt: new Date(nowMs).toISOString(),
    settledAt: null,
  };
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: reserved.state,
    footballBets: [bet, ...cachedState.footballBets],
  };
  persistAndUpdate(nextState);

  return {
    ok: true,
    wallet: nextState.wallet,
    state: createFootballSnapshot(nextState, nowMs),
  };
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

export function getPublicAppState(requestOrigin?: string) {
  advanceFootballServer();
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
    mpesaDeposits: state.mpesaDeposits.slice(0, 15),
    mpesaStatus: getMpesaDarajaStatus(requestOrigin),
    activeCrash: check.publicRound,
    missions: buildMissionsSnapshot(state.missions),
    football: createFootballSnapshot(state, Date.now()),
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
  accountRef: string,
  requestOrigin?: string
):
  | {
      ok: true;
      wallet: WalletState;
      request: SimulatedWithdrawalRequest;
      withdrawals: SimulatedWithdrawalRequest[];
    }
  | { ok: false; error: string } {
  const mpesaStatus = getMpesaDarajaStatus(requestOrigin);
  const normalizedPhone = normalizeKenyanMsisdn(accountRef);
  if (mpesaStatus.b2cConfigured && !normalizedPhone.ok) {
    return { ok: false, error: normalizedPhone.error };
  }

  const refToStore = normalizedPhone.ok ? normalizedPhone.masked : accountRef;
  const res = createSimulatedWithdrawal(cachedState.wallet, amount, refToStore);
  if (!res.ok) return res;

  const enrichedRequest: SimulatedWithdrawalRequest = {
    ...res.request,
    payoutChannel: mpesaStatus.b2cConfigured ? 'MPESA_B2C' : 'DEMO',
    b2cStatus: 'NOT_SENT',
  };

  const nextMsisdnMap = { ...cachedState.withdrawalMsisdnById };
  if (normalizedPhone.ok) {
    nextMsisdnMap[enrichedRequest.id] = normalizedPhone.msisdn;
  }

  const nextWithdrawals = [enrichedRequest, ...cachedState.withdrawals];
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: res.state,
    withdrawals: nextWithdrawals,
    withdrawalMsisdnById: nextMsisdnMap,
  };
  persistAndUpdate(nextState);
  return {
    ok: true,
    wallet: nextState.wallet,
    request: enrichedRequest,
    withdrawals: nextWithdrawals,
  };
}

export async function initiateMpesaStkDepositServer(
  amount: number,
  phoneInput: string,
  requestOrigin?: string
): Promise<
  | { ok: true; deposit: MpesaDepositRecord; wallet: WalletState }
  | { ok: false; status: number; error: string }
> {
  if (
    typeof amount !== 'number' ||
    !Number.isInteger(amount) ||
    amount < MIN_MPESA_DEPOSIT ||
    amount > MAX_MPESA_DEPOSIT
  ) {
    return {
      ok: false,
      status: 400,
      error: `M-Pesa deposit amount must be a whole number between ${MIN_MPESA_DEPOSIT} and ${MAX_MPESA_DEPOSIT.toLocaleString()} Ksh.`,
    };
  }

  const normalized = normalizeKenyanMsisdn(phoneInput);
  if (!normalized.ok) {
    return { ok: false, status: 400, error: normalized.error };
  }

  const status = getMpesaDarajaStatus(requestOrigin);
  if (!status.stkConfigured) {
    return {
      ok: false,
      status: 503,
      error: `Live M-Pesa STK Push is not configured on the server yet (${status.missingStkVars.join(', ')}).`,
    };
  }

  try {
    const stk = await initiateStkPush({
      amount,
      msisdn: normalized.msisdn,
      accountReference: 'BetMtaani',
      transactionDesc: 'Bet Mtaani Deposit',
      requestOrigin,
    });

    const nowIso = new Date().toISOString();
    const record: MpesaDepositRecord = {
      id: createUniqueId('mpesa'),
      checkoutRequestId: stk.checkoutRequestId,
      merchantRequestId: stk.merchantRequestId,
      amount,
      maskedPhone: normalized.masked,
      status: 'PENDING',
      mpesaReceiptNumber: null,
      transactionDate: null,
      callbackReceivedAt: null,
      resultCode: null,
      resultDesc: stk.responseDescription,
      customerMessage: stk.customerMessage,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextDepositMsisdnById = {
      ...cachedState.mpesaDepositMsisdnById,
      [stk.checkoutRequestId]: normalized.msisdn,
    };

    const nextState: PersistedServerState = {
      ...cachedState,
      mpesaDepositMsisdnById: nextDepositMsisdnById,
      mpesaDeposits: [record, ...cachedState.mpesaDeposits].slice(0, 100),
    };
    persistAndUpdate(nextState);

    return { ok: true, deposit: record, wallet: nextState.wallet };
  } catch (error) {
    return {
      ok: false,
      status: 502,
      error:
        error instanceof Error
          ? error.message
          : 'Safaricom M-Pesa STK Push request failed.',
    };
  }
}

function logStructuredMpesaEvent(
  level: 'info' | 'warn',
  event: string,
  details: Record<string, string | number | boolean | null | undefined>
): void {
  const payload = JSON.stringify({
    timestamp: new Date().toISOString(),
    component: 'mpesa-daraja',
    event,
    ...details,
  });
  if (level === 'warn') {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

function recordCallbackAudit(
  state: PersistedServerState,
  entry: Omit<MpesaCallbackRecord, 'id' | 'receivedAt'>,
  receivedAt = new Date().toISOString()
): PersistedServerState {
  const audit: MpesaCallbackRecord = {
    id: createUniqueId('mpesacb'),
    ...entry,
    receivedAt,
  };
  return {
    ...state,
    mpesaCallbacks: [audit, ...state.mpesaCallbacks].slice(0, 100),
  };
}

function finalizeMpesaDepositSuccess(params: {
  checkoutRequestId: string;
  mpesaReceiptNumber: string | null;
  transactionDate?: string | null;
  resultDesc: string;
  callbackAmount?: number | null;
  callbackPhone?: string | null;
  source: 'CALLBACK' | 'STK_QUERY';
}): {
  updated: boolean;
  outcome: MpesaCallbackOutcome;
  deposit: MpesaDepositRecord | null;
  wallet: WalletState;
} {
  const index = cachedState.mpesaDeposits.findIndex(
    (d) => d.checkoutRequestId === params.checkoutRequestId
  );
  if (index === -1) {
    return {
      updated: false,
      outcome: 'UNKNOWN_REQUEST',
      deposit: null,
      wallet: cachedState.wallet,
    };
  }

  const existing = cachedState.mpesaDeposits[index];
  if (existing.status !== 'PENDING') {
    return {
      updated: false,
      outcome: 'DUPLICATE_IGNORED',
      deposit: existing,
      wallet: cachedState.wallet,
    };
  }

  const nowIso = new Date().toISOString();

  if (params.source === 'CALLBACK') {
    if (
      typeof params.callbackAmount !== 'number' ||
      !Number.isFinite(params.callbackAmount) ||
      Math.round(params.callbackAmount) !== existing.amount
    ) {
      const failedRecord: MpesaDepositRecord = {
        ...existing,
        status: 'FAILED',
        resultCode: -1,
        resultDesc: 'Callback amount verification failed.',
        transactionDate: params.transactionDate ?? existing.transactionDate ?? null,
        callbackReceivedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextDeposits = [...cachedState.mpesaDeposits];
      nextDeposits[index] = failedRecord;
      const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
      delete nextMsisdnMap[existing.checkoutRequestId];
      persistAndUpdate({
        ...cachedState,
        mpesaDeposits: nextDeposits,
        mpesaDepositMsisdnById: nextMsisdnMap,
      });
      return {
        updated: true,
        outcome: 'AMOUNT_MISMATCH',
        deposit: failedRecord,
        wallet: cachedState.wallet,
      };
    }

    const expectedMsisdn = cachedState.mpesaDepositMsisdnById[existing.checkoutRequestId];
    if (expectedMsisdn && !doesCallbackPhoneMatch(expectedMsisdn, params.callbackPhone ?? null)) {
      const failedRecord: MpesaDepositRecord = {
        ...existing,
        status: 'FAILED',
        resultCode: -2,
        resultDesc: 'Callback phone number verification failed.',
        transactionDate: params.transactionDate ?? existing.transactionDate ?? null,
        callbackReceivedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextDeposits = [...cachedState.mpesaDeposits];
      nextDeposits[index] = failedRecord;
      const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
      delete nextMsisdnMap[existing.checkoutRequestId];
      persistAndUpdate({
        ...cachedState,
        mpesaDeposits: nextDeposits,
        mpesaDepositMsisdnById: nextMsisdnMap,
      });
      return {
        updated: true,
        outcome: 'PHONE_MISMATCH',
        deposit: failedRecord,
        wallet: cachedState.wallet,
      };
    }

    const receipt = params.mpesaReceiptNumber?.trim() ?? '';
    if (!/^[A-Z0-9_-]{6,32}$/i.test(receipt)) {
      const failedRecord: MpesaDepositRecord = {
        ...existing,
        status: 'FAILED',
        resultCode: -3,
        resultDesc: 'Callback missing valid MpesaReceiptNumber reference.',
        transactionDate: params.transactionDate ?? existing.transactionDate ?? null,
        callbackReceivedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextDeposits = [...cachedState.mpesaDeposits];
      nextDeposits[index] = failedRecord;
      const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
      delete nextMsisdnMap[existing.checkoutRequestId];
      persistAndUpdate({
        ...cachedState,
        mpesaDeposits: nextDeposits,
        mpesaDepositMsisdnById: nextMsisdnMap,
      });
      return {
        updated: true,
        outcome: 'INVALID_REFERENCE',
        deposit: failedRecord,
        wallet: cachedState.wallet,
      };
    }

    const duplicateReceipt = cachedState.mpesaDeposits.some(
      (d) =>
        d.checkoutRequestId !== existing.checkoutRequestId &&
        d.status === 'COMPLETED' &&
        d.mpesaReceiptNumber?.toUpperCase() === receipt.toUpperCase()
    );
    if (duplicateReceipt) {
      const failedRecord: MpesaDepositRecord = {
        ...existing,
        status: 'FAILED',
        resultCode: -4,
        resultDesc: 'Duplicate MpesaReceiptNumber rejected.',
        mpesaReceiptNumber: receipt,
        transactionDate: params.transactionDate ?? existing.transactionDate ?? null,
        callbackReceivedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextDeposits = [...cachedState.mpesaDeposits];
      nextDeposits[index] = failedRecord;
      const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
      delete nextMsisdnMap[existing.checkoutRequestId];
      persistAndUpdate({
        ...cachedState,
        mpesaDeposits: nextDeposits,
        mpesaDepositMsisdnById: nextMsisdnMap,
      });
      return {
        updated: true,
        outcome: 'DUPLICATE_IGNORED',
        deposit: failedRecord,
        wallet: cachedState.wallet,
      };
    }
  }

  const creditRes = applyMpesaDeposit(cachedState.wallet, {
    checkoutRequestId: existing.checkoutRequestId,
    amount: existing.amount,
    mpesaReceiptNumber: params.mpesaReceiptNumber,
    maskedPhone: existing.maskedPhone,
    timestamp: nowIso,
  });

  if (!creditRes.ok) {
    return {
      updated: false,
      outcome: 'DUPLICATE_IGNORED',
      deposit: existing,
      wallet: cachedState.wallet,
    };
  }

  const completedRecord: MpesaDepositRecord = {
    ...existing,
    status: 'COMPLETED',
    mpesaReceiptNumber: params.mpesaReceiptNumber ?? existing.mpesaReceiptNumber,
    transactionDate: params.transactionDate ?? existing.transactionDate ?? null,
    callbackReceivedAt: params.source === 'CALLBACK' ? nowIso : existing.callbackReceivedAt ?? null,
    resultCode: 0,
    resultDesc: params.resultDesc || 'M-Pesa payment confirmed.',
    updatedAt: nowIso,
  };

  const nextDeposits = [...cachedState.mpesaDeposits];
  nextDeposits[index] = completedRecord;
  const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
  delete nextMsisdnMap[existing.checkoutRequestId];

  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: creditRes.state,
    mpesaDeposits: nextDeposits,
    mpesaDepositMsisdnById: nextMsisdnMap,
  };
  persistAndUpdate(nextState);

  return {
    updated: true,
    outcome: 'CREDITED',
    deposit: completedRecord,
    wallet: nextState.wallet,
  };
}

export function getPaymentCallbackHealth(requestOrigin?: string): {
  ok: boolean;
  endpoint: string;
  acceptsMethod: 'POST';
  contentType: 'application/json';
  environment: 'sandbox' | 'production';
  callbackSecretConfigured: boolean;
  callbackUrlReady: boolean;
  callbackUrl: string | null;
  shortcodeFormatValid: boolean;
  totalCallbacksReceived: number;
  lastCallbackAt: string | null;
} {
  const status = getMpesaDarajaStatus(requestOrigin);
  return {
    ok: status.callbackSecretConfigured && status.callbackUrlReady,
    endpoint: '/api/payments/callback',
    acceptsMethod: 'POST',
    contentType: 'application/json',
    environment: status.environment,
    callbackSecretConfigured: status.callbackSecretConfigured,
    callbackUrlReady: status.callbackUrlReady,
    callbackUrl: status.callbackUrlDisplay ?? null,
    shortcodeFormatValid: !status.missingStkVars.some((v) => v.startsWith('MPESA_SHORTCODE')),
    totalCallbacksReceived: cachedState.mpesaCallbacks.length,
    lastCallbackAt: cachedState.mpesaCallbacks[0]?.receivedAt ?? null,
  };
}

export function getAdminMpesaCallbacks(): MpesaCallbackRecord[] {
  return cachedState.mpesaCallbacks;
}

export function dryRunTestCallbackPayloadServer(payload: unknown): {
  ok: boolean;
  simulated: true;
  genuinePayment: false;
  walletCredited: false;
  error?: string;
  parsed?: {
    merchantRequestId: string;
    checkoutRequestId: string;
    resultCode: number;
    resultDesc: string;
    amount: number | null;
    mpesaReceiptNumber: string | null;
    transactionDate: string | null;
    maskedPhone: string | null;
  };
  validationPreview?: {
    matchedDepositId: string | null;
    depositStatus: string | null;
    wouldOutcome: MpesaCallbackOutcome;
  };
} {
  const parsed = parseStkCallbackPayload(payload);
  if (!parsed) {
    logStructuredMpesaEvent('warn', 'mpesa_simulated_callback_invalid', {
      simulated: true,
      genuinePayment: false,
    });
    return {
      ok: false,
      simulated: true,
      genuinePayment: false,
      walletCredited: false,
      error: 'Invalid Safaricom STK callback JSON structure (missing Body.stkCallback).',
    };
  }

  const maskedPhone = parsed.phoneNumber ? maskKenyanMsisdn(parsed.phoneNumber) : null;
  const existing = cachedState.mpesaDeposits.find(
    (d) => d.checkoutRequestId === parsed.checkoutRequestId
  );

  let wouldOutcome: MpesaCallbackOutcome = 'UNKNOWN_REQUEST';
  if (existing) {
    if (
      existing.merchantRequestId &&
      parsed.merchantRequestId &&
      existing.merchantRequestId !== parsed.merchantRequestId
    ) {
      wouldOutcome = 'MERCHANT_MISMATCH';
    } else if (existing.status !== 'PENDING') {
      wouldOutcome = 'DUPLICATE_IGNORED';
    } else if (parsed.resultCode !== 0) {
      wouldOutcome = 'FAILED_OR_CANCELLED';
    } else if (
      typeof parsed.amount !== 'number' ||
      !Number.isFinite(parsed.amount) ||
      Math.round(parsed.amount) !== existing.amount
    ) {
      wouldOutcome = 'AMOUNT_MISMATCH';
    } else {
      const expectedMsisdn = cachedState.mpesaDepositMsisdnById[existing.checkoutRequestId];
      if (expectedMsisdn && !doesCallbackPhoneMatch(expectedMsisdn, parsed.phoneNumber)) {
        wouldOutcome = 'PHONE_MISMATCH';
      } else if (
        !parsed.mpesaReceiptNumber ||
        !/^[A-Z0-9_-]{6,32}$/i.test(parsed.mpesaReceiptNumber)
      ) {
        wouldOutcome = 'INVALID_REFERENCE';
      } else {
        wouldOutcome = 'CREDITED';
      }
    }
  }

  logStructuredMpesaEvent('info', 'mpesa_simulated_callback_tested', {
    simulated: true,
    genuinePayment: false,
    checkoutRequestId: parsed.checkoutRequestId,
    merchantRequestId: parsed.merchantRequestId || null,
    resultCode: parsed.resultCode,
    wouldOutcome,
    maskedPhone,
  });

  return {
    ok: true,
    simulated: true,
    genuinePayment: false,
    walletCredited: false,
    parsed: {
      merchantRequestId: parsed.merchantRequestId,
      checkoutRequestId: parsed.checkoutRequestId,
      resultCode: parsed.resultCode,
      resultDesc: parsed.resultDesc,
      amount: parsed.amount,
      mpesaReceiptNumber: parsed.mpesaReceiptNumber,
      transactionDate: parsed.transactionDate,
      maskedPhone,
    },
    validationPreview: {
      matchedDepositId: existing?.id ?? null,
      depositStatus: existing?.status ?? null,
      wouldOutcome,
    },
  };
}

export function getPaymentGatewayStatusSummary(requestOrigin?: string): {
  daraja: ReturnType<typeof getMpesaDarajaStatus>;
  recentDeposits: MpesaDepositRecord[];
  recentCallbacks: MpesaCallbackRecord[];
} {
  return {
    daraja: getMpesaDarajaStatus(requestOrigin),
    recentDeposits: cachedState.mpesaDeposits.slice(0, 15),
    recentCallbacks: cachedState.mpesaCallbacks.slice(0, 15),
  };
}

export async function refreshMpesaStkStatusServer(
  checkoutRequestId: string,
  requestOrigin?: string
): Promise<
  | {
      ok: true;
      deposit: MpesaDepositRecord;
      lastCallback: MpesaCallbackRecord | null;
      wallet: WalletState;
    }
  | { ok: false; status: number; error: string }
> {
  const existing = cachedState.mpesaDeposits.find(
    (d) => d.checkoutRequestId === checkoutRequestId
  );
  if (!existing) {
    return { ok: false, status: 404, error: 'M-Pesa deposit request not found.' };
  }

  const findLastCallback = () =>
    cachedState.mpesaCallbacks.find((c) => c.checkoutRequestId === checkoutRequestId) ?? null;

  if (existing.status !== 'PENDING') {
    return {
      ok: true,
      deposit: existing,
      lastCallback: findLastCallback(),
      wallet: cachedState.wallet,
    };
  }

  const ageMs = Date.now() - new Date(existing.createdAt).getTime();
  if (ageMs >= 3000 && getMpesaDarajaStatus(requestOrigin).stkConfigured) {
    try {
      const queried = await queryStkPushStatus(checkoutRequestId, requestOrigin);
      if (queried.state === 'COMPLETED') {
        const finalized = finalizeMpesaDepositSuccess({
          checkoutRequestId,
          mpesaReceiptNumber: existing.mpesaReceiptNumber,
          resultDesc: queried.resultDesc,
          source: 'STK_QUERY',
        });
        if (finalized.deposit) {
          logStructuredMpesaEvent('info', 'mpesa_stk_query_confirmed', {
            checkoutRequestId,
            merchantRequestId: existing.merchantRequestId || null,
            resultCode: queried.resultCode,
            outcome: finalized.outcome,
            amount: finalized.deposit.amount,
          });
          return {
            ok: true,
            deposit: finalized.deposit,
            lastCallback: findLastCallback(),
            wallet: finalized.wallet,
          };
        }
      } else if (queried.state === 'CANCELLED' || queried.state === 'FAILED') {
        const index = cachedState.mpesaDeposits.findIndex(
          (d) => d.checkoutRequestId === checkoutRequestId
        );
        if (index !== -1 && cachedState.mpesaDeposits[index].status === 'PENDING') {
          const updatedRecord: MpesaDepositRecord = {
            ...cachedState.mpesaDeposits[index],
            status: queried.state,
            resultCode: queried.resultCode,
            resultDesc: queried.resultDesc,
            updatedAt: new Date().toISOString(),
          };
          const nextDeposits = [...cachedState.mpesaDeposits];
          nextDeposits[index] = updatedRecord;
          const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
          delete nextMsisdnMap[checkoutRequestId];
          persistAndUpdate({
            ...cachedState,
            mpesaDeposits: nextDeposits,
            mpesaDepositMsisdnById: nextMsisdnMap,
          });
          logStructuredMpesaEvent('info', 'mpesa_stk_query_settled_non_credit', {
            checkoutRequestId,
            merchantRequestId: existing.merchantRequestId || null,
            resultCode: queried.resultCode,
            status: queried.state,
          });
          return {
            ok: true,
            deposit: updatedRecord,
            lastCallback: findLastCallback(),
            wallet: cachedState.wallet,
          };
        }
      }
    } catch (error) {
      logStructuredMpesaEvent('warn', 'mpesa_stk_query_error', {
        checkoutRequestId,
        error: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  const latest =
    cachedState.mpesaDeposits.find((d) => d.checkoutRequestId === checkoutRequestId) ??
    existing;
  return {
    ok: true,
    deposit: latest,
    lastCallback: findLastCallback(),
    wallet: cachedState.wallet,
  };
}

export function handleMpesaStkCallbackServer(payload: unknown): {
  accepted: boolean;
  duplicate?: boolean;
  outcome?: MpesaCallbackOutcome;
  reason?: string;
} {
  const parsed = parseStkCallbackPayload(payload);
  if (!parsed) {
    logStructuredMpesaEvent('warn', 'mpesa_callback_malformed', {
      status: 'REJECTED_MALFORMED',
    });
    return { accepted: false, reason: 'Invalid STK callback payload.' };
  }

  const safePhone = parsed.phoneNumber ? maskKenyanMsisdn(parsed.phoneNumber) : null;
  const receivedAt = new Date().toISOString();

  const index = cachedState.mpesaDeposits.findIndex(
    (d) => d.checkoutRequestId === parsed.checkoutRequestId
  );
  if (index === -1) {
    logStructuredMpesaEvent('warn', 'mpesa_callback_processed', {
      checkoutRequestId: parsed.checkoutRequestId,
      merchantRequestId: parsed.merchantRequestId || null,
      resultCode: parsed.resultCode,
      outcome: 'UNKNOWN_REQUEST',
      maskedPhone: safePhone,
    });
    persistAndUpdate(
      recordCallbackAudit(
        cachedState,
        {
          merchantRequestId: parsed.merchantRequestId,
          checkoutRequestId: parsed.checkoutRequestId,
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc,
          mpesaReceiptNumber: parsed.mpesaReceiptNumber,
          amount: parsed.amount,
          transactionDate: parsed.transactionDate,
          maskedPhone: safePhone,
          outcome: 'UNKNOWN_REQUEST',
        },
        receivedAt
      )
    );
    return {
      accepted: true,
      outcome: 'UNKNOWN_REQUEST',
      reason: 'Unknown CheckoutRequestID ignored.',
    };
  }

  const existing = cachedState.mpesaDeposits[index];
  if (
    existing.merchantRequestId &&
    parsed.merchantRequestId &&
    existing.merchantRequestId !== parsed.merchantRequestId
  ) {
    logStructuredMpesaEvent('warn', 'mpesa_callback_processed', {
      checkoutRequestId: parsed.checkoutRequestId,
      merchantRequestId: parsed.merchantRequestId || null,
      resultCode: parsed.resultCode,
      outcome: 'MERCHANT_MISMATCH',
      maskedPhone: safePhone,
    });
    persistAndUpdate(
      recordCallbackAudit(
        cachedState,
        {
          merchantRequestId: parsed.merchantRequestId,
          checkoutRequestId: parsed.checkoutRequestId,
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc,
          mpesaReceiptNumber: parsed.mpesaReceiptNumber,
          amount: parsed.amount,
          transactionDate: parsed.transactionDate,
          maskedPhone: safePhone,
          outcome: 'MERCHANT_MISMATCH',
        },
        receivedAt
      )
    );
    return {
      accepted: false,
      outcome: 'MERCHANT_MISMATCH',
      reason: 'MerchantRequestID mismatch.',
    };
  }

  if (existing.status !== 'PENDING') {
    logStructuredMpesaEvent('info', 'mpesa_callback_processed', {
      checkoutRequestId: parsed.checkoutRequestId,
      merchantRequestId: parsed.merchantRequestId || null,
      resultCode: parsed.resultCode,
      outcome: 'DUPLICATE_IGNORED',
      currentStatus: existing.status,
      maskedPhone: safePhone ?? existing.maskedPhone,
    });
    persistAndUpdate(
      recordCallbackAudit(
        cachedState,
        {
          merchantRequestId: parsed.merchantRequestId,
          checkoutRequestId: parsed.checkoutRequestId,
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc,
          mpesaReceiptNumber: parsed.mpesaReceiptNumber,
          amount: parsed.amount,
          transactionDate: parsed.transactionDate,
          maskedPhone: safePhone ?? existing.maskedPhone,
          outcome: 'DUPLICATE_IGNORED',
        },
        receivedAt
      )
    );
    return {
      accepted: true,
      duplicate: true,
      outcome: 'DUPLICATE_IGNORED',
      reason:
        existing.status === 'COMPLETED'
          ? 'Already credited.'
          : `Transaction already finalized as ${existing.status}.`,
    };
  }

  if (parsed.resultCode === 0) {
    const finalized = finalizeMpesaDepositSuccess({
      checkoutRequestId: parsed.checkoutRequestId,
      mpesaReceiptNumber: parsed.mpesaReceiptNumber,
      transactionDate: parsed.transactionDate,
      resultDesc: formatDarajaResultMessage(0, parsed.resultDesc),
      callbackAmount: parsed.amount,
      callbackPhone: parsed.phoneNumber,
      source: 'CALLBACK',
    });

    persistAndUpdate(
      recordCallbackAudit(
        cachedState,
        {
          merchantRequestId: parsed.merchantRequestId,
          checkoutRequestId: parsed.checkoutRequestId,
          resultCode: parsed.resultCode,
          resultDesc: parsed.resultDesc,
          mpesaReceiptNumber: parsed.mpesaReceiptNumber,
          amount: parsed.amount,
          transactionDate: parsed.transactionDate,
          maskedPhone: safePhone ?? existing.maskedPhone,
          outcome: finalized.outcome,
        },
        receivedAt
      )
    );

    logStructuredMpesaEvent(finalized.outcome === 'CREDITED' ? 'info' : 'warn', 'mpesa_callback_processed', {
      checkoutRequestId: parsed.checkoutRequestId,
      merchantRequestId: parsed.merchantRequestId || null,
      resultCode: parsed.resultCode,
      outcome: finalized.outcome,
      amount: existing.amount,
      receipt: parsed.mpesaReceiptNumber || null,
      maskedPhone: existing.maskedPhone,
    });

    return {
      accepted: true,
      duplicate: finalized.outcome === 'DUPLICATE_IGNORED',
      outcome: finalized.outcome,
    };
  }

  const nextStatus = parsed.resultCode === 1032 ? 'CANCELLED' : 'FAILED';
  const nextDeposits = [...cachedState.mpesaDeposits];
  nextDeposits[index] = {
    ...existing,
    status: nextStatus,
    resultCode: parsed.resultCode,
    resultDesc: formatDarajaResultMessage(parsed.resultCode, parsed.resultDesc),
    transactionDate: parsed.transactionDate ?? existing.transactionDate ?? null,
    callbackReceivedAt: receivedAt,
    maskedPhone: safePhone ?? existing.maskedPhone,
    updatedAt: receivedAt,
  };
  const nextMsisdnMap = { ...cachedState.mpesaDepositMsisdnById };
  delete nextMsisdnMap[existing.checkoutRequestId];

  const withStatusUpdate: PersistedServerState = {
    ...cachedState,
    mpesaDeposits: nextDeposits,
    mpesaDepositMsisdnById: nextMsisdnMap,
  };
  persistAndUpdate(
    recordCallbackAudit(
      withStatusUpdate,
      {
        merchantRequestId: parsed.merchantRequestId,
        checkoutRequestId: parsed.checkoutRequestId,
        resultCode: parsed.resultCode,
        resultDesc: parsed.resultDesc,
        mpesaReceiptNumber: parsed.mpesaReceiptNumber,
        amount: parsed.amount,
        transactionDate: parsed.transactionDate,
        maskedPhone: safePhone ?? existing.maskedPhone,
        outcome: 'FAILED_OR_CANCELLED',
      },
      receivedAt
    )
  );
  logStructuredMpesaEvent('info', 'mpesa_callback_processed', {
    checkoutRequestId: parsed.checkoutRequestId,
    merchantRequestId: parsed.merchantRequestId || null,
    resultCode: parsed.resultCode,
    outcome: 'FAILED_OR_CANCELLED',
    depositStatus: nextStatus,
    maskedPhone: safePhone ?? existing.maskedPhone,
  });
  return { accepted: true, outcome: 'FAILED_OR_CANCELLED' };
}

export function handleMpesaB2CResultServer(payload: unknown): { accepted: boolean } {
  const parsed = parseB2CResultPayload(payload);
  if (!parsed) return { accepted: false };

  const index = cachedState.withdrawals.findIndex(
    (w) =>
      (parsed.originatorConversationId &&
        w.mpesaOriginatorConversationId === parsed.originatorConversationId) ||
      (parsed.conversationId && w.mpesaConversationId === parsed.conversationId)
  );
  if (index === -1) return { accepted: true };

  const target = cachedState.withdrawals[index];
  if (target.b2cStatus === 'COMPLETED' || target.status === 'REJECTED') {
    return { accepted: true };
  }

  if (parsed.resultCode === 0) {
    const nextWithdrawals = [...cachedState.withdrawals];
    nextWithdrawals[index] = {
      ...target,
      b2cStatus: 'COMPLETED',
      mpesaTransactionId: parsed.transactionId ?? target.mpesaTransactionId ?? null,
      adminNote: parsed.transactionId
        ? `M-Pesa B2C Paid · Tx ${parsed.transactionId}`
        : `M-Pesa B2C Paid · ${parsed.resultDesc}`,
    };
    persistAndUpdate({ ...cachedState, withdrawals: nextWithdrawals });
    return { accepted: true };
  }

  const refundRes = refundFailedB2CWithdrawal(
    cachedState.wallet,
    target,
    parsed.resultDesc || `Code ${parsed.resultCode}`
  );
  if (!refundRes.ok) return { accepted: true };

  const nextWithdrawals = [...cachedState.withdrawals];
  nextWithdrawals[index] = refundRes.request;
  persistAndUpdate({
    ...cachedState,
    wallet: refundRes.state,
    withdrawals: nextWithdrawals,
  });
  return { accepted: true };
}

export function handleMpesaB2CTimeoutServer(payload: unknown): { accepted: boolean } {
  const parsed = parseB2CResultPayload(payload);
  if (!parsed) return { accepted: false };

  const index = cachedState.withdrawals.findIndex(
    (w) =>
      (parsed.originatorConversationId &&
        w.mpesaOriginatorConversationId === parsed.originatorConversationId) ||
      (parsed.conversationId && w.mpesaConversationId === parsed.conversationId)
  );
  if (index === -1) return { accepted: true };

  const target = cachedState.withdrawals[index];
  if (target.b2cStatus === 'COMPLETED' || target.status === 'REJECTED') {
    return { accepted: true };
  }

  const refundRes = refundFailedB2CWithdrawal(
    cachedState.wallet,
    target,
    parsed.resultDesc || 'Safaricom B2C queue timeout'
  );
  if (!refundRes.ok) return { accepted: true };

  const nextWithdrawals = [...cachedState.withdrawals];
  nextWithdrawals[index] = refundRes.request;
  persistAndUpdate({
    ...cachedState,
    wallet: refundRes.state,
    withdrawals: nextWithdrawals,
  });
  return { accepted: true };
}

export function resetWalletServer(): {
  ok: true;
  wallet: WalletState;
  withdrawals: SimulatedWithdrawalRequest[];
} {
  const nextWallet = resetWalletState(cachedState.config.initialBalance);
  const nextDeposits = cachedState.mpesaDeposits.map((d) =>
    d.status === 'PENDING'
      ? {
          ...d,
          status: 'CANCELLED' as const,
          resultDesc: 'Cancelled on wallet reset',
          updatedAt: new Date().toISOString(),
        }
      : d
  );
  const nextState: PersistedServerState = {
    ...cachedState,
    wallet: nextWallet,
    withdrawals: [],
    withdrawalMsisdnById: {},
    mpesaDepositMsisdnById: {},
    mpesaDeposits: nextDeposits,
    activeCrashRound: null,
    footballBets: cachedState.footballBets.map((bet) =>
      bet.status === 'OPEN'
        ? { ...bet, status: 'VOID', payout: 0, settledAt: new Date().toISOString() }
        : bet
    ),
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

export function buildAdminOverview(requestOrigin?: string): AdminOverviewData {
  advanceFootballServer();
  const check = settleCrashIfDue(cachedState);
  const state = check.state;
  const activity = state.wallet.activity;

  const gameMeta: { game: GameId; gameName: string }[] = [
    { game: 'crash', gameName: 'Ndege Mtaani' },
    { game: 'wheel', gameName: 'Spin & Win' },
    { game: 'lotto', gameName: 'Lucky Lotto' },
    { game: 'football', gameName: 'Virtual Football' },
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
    .filter((e) => e.type === 'SIMULATED_TOPUP' || e.type === 'MPESA_DEPOSIT')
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
    mpesaDeposits: state.mpesaDeposits.slice(0, 30),
    mpesaCallbacks: state.mpesaCallbacks.slice(0, 30),
    mpesaStatus: getMpesaDarajaStatus(requestOrigin),
    config: state.config,
    configLogs: state.configLogs,
  };
}

export async function testMpesaAuthAdmin(requestOrigin?: string): Promise<{
  ok: boolean;
  environment: 'sandbox' | 'production';
  message: string;
}> {
  return testDarajaOAuthConnection(requestOrigin);
}

export async function reviewWithdrawalAdmin(
  id: string,
  action: 'APPROVE' | 'REJECT',
  adminNote?: string,
  requestOrigin?: string
): Promise<{ ok: true; overview: AdminOverviewData } | { ok: false; error: string }> {
  const target = cachedState.withdrawals.find((w) => w.id === id);
  if (!target) {
    return { ok: false, error: 'Withdrawal request not found.' };
  }

  if (action === 'REJECT') {
    const res = resolveSimulatedWithdrawal(cachedState.wallet, target, 'REJECT', adminNote);
    if (!res.ok) return res;
    const nextMsisdnMap = { ...cachedState.withdrawalMsisdnById };
    delete nextMsisdnMap[id];
    const nextWithdrawals = cachedState.withdrawals.map((w) =>
      w.id === id ? res.request : w
    );
    persistAndUpdate({
      ...cachedState,
      wallet: res.state,
      withdrawals: nextWithdrawals,
      withdrawalMsisdnById: nextMsisdnMap,
    });
    return { ok: true, overview: buildAdminOverview(requestOrigin) };
  }

  if (target.status !== 'PENDING') {
    return { ok: false, error: 'Withdrawal request has already been reviewed.' };
  }

  const mpesaStatus = getMpesaDarajaStatus(requestOrigin);
  if (mpesaStatus.b2cConfigured) {
    const msisdn = cachedState.withdrawalMsisdnById[id];
    if (!msisdn) {
      return {
        ok: false,
        error:
          'No verified Safaricom MSISDN stored on this request. Reject it and ask the player to resubmit a valid 254/07xx number.',
      };
    }

    const originatorConversationId = createUniqueId('b2c');
    try {
      const payout = await initiateB2CPayout({
        amount: target.amount,
        msisdn,
        originatorConversationId,
        remarks: adminNote?.trim() || 'Bet Mtaani Payout',
        occasion: target.id,
        requestOrigin,
      });

      const nowIso = new Date().toISOString();
      const updatedRequest: SimulatedWithdrawalRequest = {
        ...target,
        status: 'APPROVED',
        reviewedAt: nowIso,
        payoutChannel: 'MPESA_B2C',
        b2cStatus: 'SUBMITTED',
        mpesaConversationId: payout.conversationId,
        mpesaOriginatorConversationId: payout.originatorConversationId,
        adminNote:
          adminNote?.trim().slice(0, 140) ||
          `Sent to M-Pesa B2C (${payout.responseDescription})`,
      };

      const nextMsisdnMap = { ...cachedState.withdrawalMsisdnById };
      delete nextMsisdnMap[id];
      const nextWithdrawals = cachedState.withdrawals.map((w) =>
        w.id === id ? updatedRequest : w
      );
      persistAndUpdate({
        ...cachedState,
        withdrawals: nextWithdrawals,
        withdrawalMsisdnById: nextMsisdnMap,
      });
      return { ok: true, overview: buildAdminOverview(requestOrigin) };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to submit M-Pesa B2C payout.',
      };
    }
  }

  const res = resolveSimulatedWithdrawal(cachedState.wallet, target, 'APPROVE', adminNote);
  if (!res.ok) {
    return res;
  }

  const nextMsisdnMap = { ...cachedState.withdrawalMsisdnById };
  delete nextMsisdnMap[id];
  const nextWithdrawals = cachedState.withdrawals.map((w) =>
    w.id === id
      ? {
          ...res.request,
          payoutChannel: 'DEMO' as const,
          b2cStatus: 'NOT_SENT' as const,
        }
      : w
  );
  persistAndUpdate({
    ...cachedState,
    wallet: res.state,
    withdrawals: nextWithdrawals,
    withdrawalMsisdnById: nextMsisdnMap,
  });
  return { ok: true, overview: buildAdminOverview(requestOrigin) };
}

export function updateConfigAdmin(
  nextConfig: DemoConfig,
  summary: string,
  requestOrigin?: string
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
  const footballValidation = validateFootballConfig(nextConfig.football);
  if (!footballValidation.valid) {
    return { ok: false, error: footballValidation.error };
  }
  const adValidation = validateAdSlots(nextConfig.adSlots);
  if (!adValidation.valid) {
    return { ok: false, error: adValidation.error };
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
  return { ok: true, overview: buildAdminOverview(requestOrigin) };
}

import { DEFAULT_LOTTO_REWARD_TABLE } from '../games/lotto/lottoEngine.ts';
import { DEFAULT_WHEEL_SEGMENTS, validateWheelSegments } from '../games/wheel/wheelEngine.ts';
import { getDefaultAdSlots, normalizeAdSlots } from '../ads/adConfig.ts';
import {
  DEFAULT_FOOTBALL_CONFIG,
  normalizeFootballConfig,
} from '../games/football/footballEngine.ts';
import type {
  ConfigChangeLog,
  DemoConfig,
  SessionPreferences,
  WalletState,
} from '../types/index.ts';
import { verifyLedgerIntegrity } from '../wallet/demoLedger.ts';
import { createInitialWalletState, DEFAULT_INITIAL_CREDITS } from '../wallet/demoWallet.ts';
import type { CrashRound } from '../games/crash/crashEngine.ts';

const WALLET_KEY = 'spinx_demo_wallet_v1';
const CONFIG_KEY = 'spinx_demo_config_v1';
const CONFIG_LOG_KEY = 'spinx_demo_config_log_v1';
const PREFS_KEY = 'spinx_session_prefs_v1';
const ACTIVE_CRASH_KEY = 'spinx_active_crash_round_v1';

export function getDefaultDemoConfig(): DemoConfig {
  return {
    initialBalance: DEFAULT_INITIAL_CREDITS,
    wheelSegments: DEFAULT_WHEEL_SEGMENTS,
    lottoEntryCost: 0,
    lottoRewardTable: { ...DEFAULT_LOTTO_REWARD_TABLE },
    sessionReminderMinutes: 20,
    adSlots: getDefaultAdSlots(),
    football: {
      ...DEFAULT_FOOTBALL_CONFIG,
      leagueNames: [...DEFAULT_FOOTBALL_CONFIG.leagueNames],
    },
  };
}

export function getDefaultSessionPreferences(): SessionPreferences {
  return {
    soundEnabled: true,
    reducedMotionOverride: false,
    sessionStartIso: new Date().toISOString(),
    lastReminderDismissedAt: null,
    pausedForBreak: false,
  };
}

function safeReadJson<T>(key: string): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / private browsing storage failures gracefully
  }
}

export function loadDemoConfig(): DemoConfig {
  const stored = safeReadJson<Partial<DemoConfig>>(CONFIG_KEY);
  const defaults = getDefaultDemoConfig();
  if (!stored) return defaults;

  const initialBalance =
    typeof stored.initialBalance === 'number' &&
    Number.isInteger(stored.initialBalance) &&
    stored.initialBalance >= 100 &&
    stored.initialBalance <= 1_000_000
      ? stored.initialBalance
      : defaults.initialBalance;

  const wheelSegments =
    stored.wheelSegments && validateWheelSegments(stored.wheelSegments).valid
      ? stored.wheelSegments.map((seg, i) =>
          seg.id === 'seg-0' && seg.color === '#1A2133'
            ? { ...seg, color: defaults.wheelSegments[i]?.color ?? seg.color }
            : stored.wheelSegments![0]?.color === '#1A2133' &&
                defaults.wheelSegments[i]
              ? { ...seg, color: defaults.wheelSegments[i].color }
              : seg
        )
      : defaults.wheelSegments;

  const lottoEntryCost =
    typeof stored.lottoEntryCost === 'number' &&
    Number.isInteger(stored.lottoEntryCost) &&
    stored.lottoEntryCost >= 0 &&
    stored.lottoEntryCost <= 5000
      ? stored.lottoEntryCost
      : defaults.lottoEntryCost;

  const lottoRewardTable =
    stored.lottoRewardTable && typeof stored.lottoRewardTable === 'object'
      ? { ...defaults.lottoRewardTable, ...stored.lottoRewardTable }
      : defaults.lottoRewardTable;

  const sessionReminderMinutes =
    typeof stored.sessionReminderMinutes === 'number' &&
    Number.isInteger(stored.sessionReminderMinutes) &&
    stored.sessionReminderMinutes >= 0 &&
    stored.sessionReminderMinutes <= 180
      ? stored.sessionReminderMinutes
      : defaults.sessionReminderMinutes;

  return {
    initialBalance,
    wheelSegments,
    lottoEntryCost,
    lottoRewardTable,
    sessionReminderMinutes,
    adSlots: normalizeAdSlots(stored.adSlots),
    football: normalizeFootballConfig(stored.football),
  };
}

export function saveDemoConfig(config: DemoConfig): void {
  safeWriteJson(CONFIG_KEY, config);
}

export function loadConfigLogs(): ConfigChangeLog[] {
  const stored = safeReadJson<ConfigChangeLog[]>(CONFIG_LOG_KEY);
  return Array.isArray(stored) ? stored : [];
}

export function saveConfigLogs(logs: ConfigChangeLog[]): void {
  safeWriteJson(CONFIG_LOG_KEY, logs.slice(0, 50));
}

export function loadWalletState(initialBalance: number): WalletState {
  const stored = safeReadJson<WalletState>(WALLET_KEY);
  if (
    stored &&
    Array.isArray(stored.ledger) &&
    Array.isArray(stored.activity) &&
    stored.ledger.length > 0
  ) {
    const check = verifyLedgerIntegrity(stored.ledger);
    if (check.valid) {
      return {
        balance: check.computedBalance,
        ledger: stored.ledger,
        activity: stored.activity,
      };
    }
  }
  const fresh = createInitialWalletState(initialBalance);
  saveWalletState(fresh);
  return fresh;
}

export function saveWalletState(state: WalletState): void {
  safeWriteJson(WALLET_KEY, state);
}

export function loadSessionPreferences(): SessionPreferences {
  const stored = safeReadJson<Partial<SessionPreferences>>(PREFS_KEY);
  const defaults = getDefaultSessionPreferences();
  if (!stored) return defaults;
  return {
    soundEnabled:
      typeof stored.soundEnabled === 'boolean'
        ? stored.soundEnabled
        : defaults.soundEnabled,
    reducedMotionOverride:
      typeof stored.reducedMotionOverride === 'boolean'
        ? stored.reducedMotionOverride
        : defaults.reducedMotionOverride,
    sessionStartIso:
      typeof stored.sessionStartIso === 'string'
        ? stored.sessionStartIso
        : defaults.sessionStartIso,
    lastReminderDismissedAt:
      typeof stored.lastReminderDismissedAt === 'string'
        ? stored.lastReminderDismissedAt
        : null,
    pausedForBreak:
      typeof stored.pausedForBreak === 'boolean'
        ? stored.pausedForBreak
        : defaults.pausedForBreak,
  };
}

export function saveSessionPreferences(prefs: SessionPreferences): void {
  safeWriteJson(PREFS_KEY, prefs);
}

export function loadPendingCrashRound(): CrashRound | null {
  const stored = safeReadJson<CrashRound>(ACTIVE_CRASH_KEY);
  if (!stored || stored.status !== 'RUNNING' || stored.settled) {
    return null;
  }
  return stored;
}

export function savePendingCrashRound(round: CrashRound | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (round === null) {
      window.localStorage.removeItem(ACTIVE_CRASH_KEY);
    } else {
      window.localStorage.setItem(ACTIVE_CRASH_KEY, JSON.stringify(round));
    }
  } catch {
    // Ignore storage error
  }
}

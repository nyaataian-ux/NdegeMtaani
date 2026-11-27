export type GameId = 'wheel' | 'crash' | 'lotto';

export type NavRoute =
  | 'lobby'
  | 'games'
  | 'missions'
  | 'activity'
  | 'rules'
  | 'responsible'
  | 'config'
  | 'admin';

export interface WheelSegment {
  id: string;
  label: string;
  multiplier: number;
  color: string;
}

export type LedgerTransactionType =
  | 'INITIAL_GRANT'
  | 'DEMO_STAKE'
  | 'DEMO_RETURN'
  | 'DEMO_RESET'
  | 'SIMULATED_TOPUP'
  | 'SIMULATED_WITHDRAWAL_HOLD'
  | 'SIMULATED_WITHDRAWAL_REFUND'
  | 'MISSION_BONUS';

export type MissionId =
  | 'daily_checkin'
  | 'play_crash_5'
  | 'spin_wheel_3'
  | 'lotto_draw_2'
  | 'streak_3_days';

export interface StoredMissionState {
  missionsDate: string;
  lastLoginDate: string | null;
  loginStreak: number;
  dailyCounts: {
    crash: number;
    wheel: number;
    lotto: number;
  };
  claimedTodayIds: MissionId[];
  streak3LastClaimedDate: string | null;
  totalBonusEarned: number;
}

export interface MissionViewItem {
  id: MissionId;
  title: string;
  description: string;
  category: 'daily' | 'streak';
  targetGame?: GameId;
  progress: number;
  target: number;
  reward: number;
  completed: boolean;
  claimed: boolean;
  canClaim: boolean;
}

export interface MissionsSnapshot {
  missionsDate: string;
  loginStreak: number;
  totalBonusEarned: number;
  completedCount: number;
  readyToClaimCount: number;
  missions: MissionViewItem[];
}

export interface LedgerEntry {
  id: string;
  roundId: string;
  timestamp: string;
  type: LedgerTransactionType;
  amount: number;
  balanceAfter: number;
  description: string;
}

export type RoundOutcome = 'WIN' | 'LOSS' | 'BREAK_EVEN';

export interface ActivityRecord {
  roundId: string;
  game: GameId;
  gameName: string;
  timestamp: string;
  stake: number;
  resultSummary: string;
  outcome: RoundOutcome;
  payout: number;
  netChange: number;
  balanceAfter: number;
  auditDetails?: Record<string, string | number | boolean | number[] | null>;
}

export interface WalletState {
  balance: number;
  ledger: LedgerEntry[];
  activity: ActivityRecord[];
}

export type SimulatedWithdrawalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface SimulatedWithdrawalRequest {
  id: string;
  roundId: string;
  amount: number;
  accountRef: string;
  status: SimulatedWithdrawalStatus;
  createdAt: string;
  reviewedAt: string | null;
  adminNote: string | null;
}

export interface DemoConfig {
  initialBalance: number;
  wheelSegments: WheelSegment[];
  lottoEntryCost: number;
  lottoRewardTable: Record<number, number>;
  sessionReminderMinutes: number;
}

export interface ConfigChangeLog {
  id: string;
  timestamp: string;
  summary: string;
}

export interface SessionPreferences {
  soundEnabled: boolean;
  reducedMotionOverride: boolean;
  sessionStartIso: string;
  lastReminderDismissedAt: string | null;
  pausedForBreak: boolean;
}

export interface AdminGameBreakdown {
  game: GameId;
  gameName: string;
  rounds: number;
  totalStaked: number;
  totalReturned: number;
  grossRevenue: number;
  houseEdgePct: number;
}

export interface AdminOverviewData {
  metrics: {
    totalStaked: number;
    totalReturned: number;
    grossGamingRevenue: number;
    houseEdgePct: number;
    roundCount: number;
    pendingWithdrawalsCount: number;
    pendingWithdrawalsVolume: number;
    approvedWithdrawalsVolume: number;
    totalTopUpsVolume: number;
    currentPlayerBalance: number;
    ledgerValid: boolean;
    ledgerComputedBalance: number;
  };
  gameBreakdown: AdminGameBreakdown[];
  wallet: WalletState;
  withdrawals: SimulatedWithdrawalRequest[];
  config: DemoConfig;
  configLogs: ConfigChangeLog[];
}

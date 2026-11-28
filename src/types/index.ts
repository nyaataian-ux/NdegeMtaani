export type GameId = 'wheel' | 'crash' | 'lotto' | 'football';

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

export type AdSlotId =
  | 'leaderboard'
  | 'leftRail'
  | 'rightRail'
  | 'housePromo'
  | 'brandSlot'
  | 'inlineBanner'
  | 'leftRailExtra'
  | 'rightRailExtra';

export interface AdSlotConfig {
  enabled: boolean;
  eyebrow: string;
  headline: string;
  description: string;
  imageUrl: string;
  clickUrl: string;
}

export type AdSlots = Record<AdSlotId, AdSlotConfig>;

export interface FootballConfig {
  durationSeconds: number;
  scheduleIntervalSeconds: number;
  betweenMatchBreakSeconds: number;
  marketCutoffSeconds: number;
  inPlayEnabled: boolean;
  leagueNames: string[];
}

export type FootballSelection = 'HOME' | 'DRAW' | 'AWAY';
export type FootballMatchStatus = 'UPCOMING' | 'IN_PLAY' | 'FINISHED';
export type FootballBetStatus = 'OPEN' | 'WON' | 'LOST' | 'VOID';

export interface FootballScore {
  home: number;
  away: number;
}

export interface FootballGoalEvent {
  id: string;
  atMs: number;
  team: 'HOME' | 'AWAY';
}

export type FootballMatchEventType =
  | 'KICK_OFF'
  | 'GOAL'
  | 'SAVE'
  | 'SHOT_WIDE'
  | 'CORNER'
  | 'FOUL'
  | 'YELLOW_CARD'
  | 'SUBSTITUTION'
  | 'HALF_TIME'
  | 'FULL_TIME';

export interface FootballMatchEvent {
  id: string;
  atMs: number;
  team: 'HOME' | 'AWAY' | 'NEUTRAL';
  type: FootballMatchEventType;
  detail: string;
}

export interface FootballTeamStats {
  possession: number;
  shots: number;
  shotsOnTarget: number;
  corners: number;
  fouls: number;
  yellowCards: number;
  saves: number;
}

export interface FootballMatchStats {
  home: FootballTeamStats;
  away: FootballTeamStats;
}

export interface FootballStanding {
  leagueId: string;
  leagueName: string;
  position: number;
  team: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  form: ('W' | 'D' | 'L')[];
}

export interface FootballMatch {
  id: string;
  leagueId: string;
  leagueName: string;
  homeTeam: string;
  awayTeam: string;
  kickoffAtMs: number;
  endsAtMs: number;
  status: FootballMatchStatus;
  goals: FootballGoalEvent[];
  finalScore: FootballScore;
  createdAtMs: number;
  events?: FootballMatchEvent[];
}

export interface PublicFootballMatch {
  id: string;
  leagueId: string;
  leagueName: string;
  homeTeam: string;
  awayTeam: string;
  kickoffAtMs: number;
  endsAtMs: number;
  status: FootballMatchStatus;
  goals: FootballGoalEvent[];
  currentScore: FootballScore;
  finalScore: FootballScore | null;
  events: FootballMatchEvent[];
  stats: FootballMatchStats;
}

export interface FootballBet {
  id: string;
  matchId: string;
  selection: FootballSelection;
  market: 'PRE_MATCH' | 'IN_PLAY';
  stake: number;
  odds: number;
  status: FootballBetStatus;
  payout: number;
  createdAt: string;
  settledAt: string | null;
}

export interface FootballStateSnapshot {
  serverTimeMs: number;
  matches: PublicFootballMatch[];
  standings: FootballStanding[];
  bets: FootballBet[];
}

export type LedgerTransactionType =
  | 'INITIAL_GRANT'
  | 'DEMO_STAKE'
  | 'DEMO_RETURN'
  | 'DEMO_RESET'
  | 'SIMULATED_TOPUP'
  | 'MPESA_DEPOSIT'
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

export type MpesaDepositStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

export interface MpesaDepositRecord {
  id: string;
  checkoutRequestId: string;
  merchantRequestId: string;
  amount: number;
  maskedPhone: string;
  status: MpesaDepositStatus;
  mpesaReceiptNumber: string | null;
  transactionDate?: string | null;
  callbackReceivedAt?: string | null;
  resultCode: number | null;
  resultDesc: string | null;
  customerMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MpesaCallbackOutcome =
  | 'CREDITED'
  | 'DUPLICATE_IGNORED'
  | 'FAILED_OR_CANCELLED'
  | 'AMOUNT_MISMATCH'
  | 'PHONE_MISMATCH'
  | 'INVALID_REFERENCE'
  | 'MERCHANT_MISMATCH'
  | 'UNKNOWN_REQUEST';

export interface MpesaCallbackRecord {
  id: string;
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  mpesaReceiptNumber: string | null;
  amount: number | null;
  transactionDate: string | null;
  maskedPhone: string | null;
  outcome: MpesaCallbackOutcome;
  receivedAt: string;
}

export interface MpesaDarajaStatus {
  environment: 'sandbox' | 'production';
  stkConfigured: boolean;
  b2cConfigured: boolean;
  callbackSecretConfigured: boolean;
  callbackUrlReady: boolean;
  callbackUrlDisplay?: string | null;
  shortcodeMasked: string | null;
  missingStkVars: string[];
  missingB2cVars: string[];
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
  payoutChannel?: 'MPESA_B2C' | 'DEMO';
  b2cStatus?: 'NOT_SENT' | 'SUBMITTED' | 'COMPLETED' | 'FAILED' | null;
  mpesaConversationId?: string | null;
  mpesaOriginatorConversationId?: string | null;
  mpesaTransactionId?: string | null;
}

export interface DemoConfig {
  initialBalance: number;
  wheelSegments: WheelSegment[];
  lottoEntryCost: number;
  lottoRewardTable: Record<number, number>;
  sessionReminderMinutes: number;
  adSlots: AdSlots;
  football: FootballConfig;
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
  mpesaDeposits: MpesaDepositRecord[];
  mpesaCallbacks: MpesaCallbackRecord[];
  mpesaStatus: MpesaDarajaStatus;
  config: DemoConfig;
  configLogs: ConfigChangeLog[];
}

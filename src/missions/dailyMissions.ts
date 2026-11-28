import type {
  GameId,
  MissionId,
  MissionsSnapshot,
  MissionViewItem,
  StoredMissionState,
} from '../types/index.ts';

interface MissionDefinition {
  id: MissionId;
  title: string;
  description: string;
  category: 'daily' | 'streak';
  targetGame?: GameId;
  target: number;
  reward: number;
}

export const MISSION_DEFINITIONS: MissionDefinition[] = [
  {
    id: 'daily_checkin',
    title: 'Daily Karibu Check-In',
    description: 'Visit Bet Mtaani today to keep your daily streak active.',
    category: 'daily',
    target: 1,
    reward: 25,
  },
  {
    id: 'play_crash_5',
    title: 'Play 5 Ndege Mtaani Games',
    description: 'Complete 5 Ndege Mtaani flight rounds today (win or crash).',
    category: 'daily',
    targetGame: 'crash',
    target: 5,
    reward: 50,
  },
  {
    id: 'spin_wheel_3',
    title: 'Spin the Wheel 3 Times',
    description: 'Complete 3 Spin & Win rounds today.',
    category: 'daily',
    targetGame: 'wheel',
    target: 3,
    reward: 35,
  },
  {
    id: 'lotto_draw_2',
    title: 'Play 2 Lucky Lotto Draws',
    description: 'Submit 2 Lucky Lotto 5-of-30 sphere draws today.',
    category: 'daily',
    targetGame: 'lotto',
    target: 2,
    reward: 30,
  },
  {
    id: 'streak_3_days',
    title: 'Log In 3 Days in a Row',
    description: 'Build a 3-day consecutive Nairobi login streak.',
    category: 'streak',
    target: 3,
    reward: 100,
  },
];

export function getNairobiDateKey(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export function createInitialMissionState(
  todayKey = getNairobiDateKey()
): StoredMissionState {
  return {
    missionsDate: todayKey,
    lastLoginDate: todayKey,
    loginStreak: 1,
    dailyCounts: {
      crash: 0,
      wheel: 0,
      lotto: 0,
    },
    claimedTodayIds: [],
    streak3LastClaimedDate: null,
    totalBonusEarned: 0,
  };
}

export function normalizeMissionState(
  raw: Partial<StoredMissionState> | undefined,
  todayKey = getNairobiDateKey()
): StoredMissionState {
  if (!raw || typeof raw !== 'object') {
    return createInitialMissionState(todayKey);
  }
  const base = createInitialMissionState(todayKey);
  return {
    missionsDate:
      typeof raw.missionsDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.missionsDate)
        ? raw.missionsDate
        : base.missionsDate,
    lastLoginDate:
      typeof raw.lastLoginDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastLoginDate)
        ? raw.lastLoginDate
        : null,
    loginStreak:
      typeof raw.loginStreak === 'number' && Number.isInteger(raw.loginStreak) && raw.loginStreak >= 0
        ? raw.loginStreak
        : 0,
    dailyCounts: {
      crash:
        typeof raw.dailyCounts?.crash === 'number' && raw.dailyCounts.crash >= 0
          ? Math.floor(raw.dailyCounts.crash)
          : 0,
      wheel:
        typeof raw.dailyCounts?.wheel === 'number' && raw.dailyCounts.wheel >= 0
          ? Math.floor(raw.dailyCounts.wheel)
          : 0,
      lotto:
        typeof raw.dailyCounts?.lotto === 'number' && raw.dailyCounts.lotto >= 0
          ? Math.floor(raw.dailyCounts.lotto)
          : 0,
    },
    claimedTodayIds: Array.isArray(raw.claimedTodayIds)
      ? raw.claimedTodayIds.filter((id): id is MissionId => typeof id === 'string')
      : [],
    streak3LastClaimedDate:
      typeof raw.streak3LastClaimedDate === 'string' ? raw.streak3LastClaimedDate : null,
    totalBonusEarned:
      typeof raw.totalBonusEarned === 'number' && raw.totalBonusEarned >= 0
        ? Math.floor(raw.totalBonusEarned)
        : 0,
  };
}

/**
 * Ensures daily rollover and consecutive Nairobi login streak updates on visit/activity.
 */
export function syncDailyCheckIn(
  state: StoredMissionState,
  todayKey = getNairobiDateKey()
): { state: StoredMissionState; changed: boolean } {
  let next = state;
  let changed = false;

  if (next.missionsDate !== todayKey) {
    next = {
      ...next,
      missionsDate: todayKey,
      dailyCounts: { crash: 0, wheel: 0, lotto: 0 },
      claimedTodayIds: [],
    };
    changed = true;
  }

  if (next.lastLoginDate !== todayKey) {
    const yesterdayKey = getPreviousDateKey(todayKey);
    const nextStreak =
      next.lastLoginDate === yesterdayKey ? next.loginStreak + 1 : 1;
    // Reset 3-day milestone claim eligibility when starting a fresh streak cycle after a gap
    const nextStreakClaimedDate =
      nextStreak === 1 ? null : next.streak3LastClaimedDate;

    next = {
      ...next,
      lastLoginDate: todayKey,
      loginStreak: nextStreak,
      streak3LastClaimedDate: nextStreakClaimedDate,
    };
    changed = true;
  }

  return { state: next, changed };
}

export function recordGameMissionProgress(
  state: StoredMissionState,
  game: Exclude<GameId, 'football'>,
  todayKey = getNairobiDateKey()
): StoredMissionState {
  const synced = syncDailyCheckIn(state, todayKey).state;
  return {
    ...synced,
    dailyCounts: {
      ...synced.dailyCounts,
      [game]: synced.dailyCounts[game] + 1,
    },
  };
}

export function buildMissionsSnapshot(
  state: StoredMissionState,
  todayKey = getNairobiDateKey()
): MissionsSnapshot {
  const synced = syncDailyCheckIn(state, todayKey).state;

  const missions: MissionViewItem[] = MISSION_DEFINITIONS.map((def) => {
    let progress = 0;
    let claimed = false;

    if (def.id === 'daily_checkin') {
      progress = synced.lastLoginDate === todayKey ? 1 : 0;
      claimed = synced.claimedTodayIds.includes(def.id);
    } else if (def.id === 'play_crash_5') {
      progress = Math.min(def.target, synced.dailyCounts.crash);
      claimed = synced.claimedTodayIds.includes(def.id);
    } else if (def.id === 'spin_wheel_3') {
      progress = Math.min(def.target, synced.dailyCounts.wheel);
      claimed = synced.claimedTodayIds.includes(def.id);
    } else if (def.id === 'lotto_draw_2') {
      progress = Math.min(def.target, synced.dailyCounts.lotto);
      claimed = synced.claimedTodayIds.includes(def.id);
    } else if (def.id === 'streak_3_days') {
      progress = Math.min(def.target, synced.loginStreak);
      claimed = synced.streak3LastClaimedDate !== null && synced.loginStreak >= 3;
    }

    const completed = progress >= def.target;
    const canClaim = completed && !claimed;

    return {
      id: def.id,
      title: def.title,
      description: def.description,
      category: def.category,
      targetGame: def.targetGame,
      progress,
      target: def.target,
      reward: def.reward,
      completed,
      claimed,
      canClaim,
    };
  });

  return {
    missionsDate: synced.missionsDate,
    loginStreak: synced.loginStreak,
    totalBonusEarned: synced.totalBonusEarned,
    completedCount: missions.filter((m) => m.completed).length,
    readyToClaimCount: missions.filter((m) => m.canClaim).length,
    missions,
  };
}

export function claimMissionStateReward(
  state: StoredMissionState,
  missionId: MissionId,
  todayKey = getNairobiDateKey()
):
  | { ok: true; state: StoredMissionState; reward: number; title: string }
  | { ok: false; error: string } {
  const synced = syncDailyCheckIn(state, todayKey).state;
  const snapshot = buildMissionsSnapshot(synced, todayKey);
  const item = snapshot.missions.find((m) => m.id === missionId);

  if (!item) {
    return { ok: false, error: 'Mission not found.' };
  }
  if (!item.completed) {
    return {
      ok: false,
      error: `Complete "${item.title}" (${item.progress}/${item.target}) before claiming.`,
    };
  }
  if (item.claimed) {
    return { ok: false, error: 'Mission reward has already been claimed.' };
  }

  const nextState: StoredMissionState = {
    ...synced,
    claimedTodayIds:
      missionId === 'streak_3_days'
        ? synced.claimedTodayIds
        : [...synced.claimedTodayIds, missionId],
    streak3LastClaimedDate:
      missionId === 'streak_3_days' ? todayKey : synced.streak3LastClaimedDate,
    totalBonusEarned: synced.totalBonusEarned + item.reward,
  };

  return {
    ok: true,
    state: nextState,
    reward: item.reward,
    title: item.title,
  };
}

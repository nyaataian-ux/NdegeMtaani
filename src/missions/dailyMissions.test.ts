import { describe, expect, it } from 'vitest';
import { createInitialWalletState, awardMissionBonus } from '../wallet/demoWallet';
import { verifyLedgerIntegrity } from '../wallet/demoLedger';
import {
  buildMissionsSnapshot,
  claimMissionStateReward,
  createInitialMissionState,
  recordGameMissionProgress,
  syncDailyCheckIn,
} from './dailyMissions';

describe('Daily Missions & Streak Engine', () => {
  it('completes daily check-in on visit and allows claiming once', () => {
    const state = createInitialMissionState('2026-11-27');
    const snap = buildMissionsSnapshot(state, '2026-11-27');
    const checkIn = snap.missions.find((m) => m.id === 'daily_checkin');
    expect(checkIn?.completed).toBe(true);
    expect(checkIn?.canClaim).toBe(true);

    const claim1 = claimMissionStateReward(state, 'daily_checkin', '2026-11-27');
    expect(claim1.ok).toBe(true);
    if (claim1.ok) {
      expect(claim1.reward).toBe(25);
      const claim2 = claimMissionStateReward(claim1.state, 'daily_checkin', '2026-11-27');
      expect(claim2.ok).toBe(false);
    }
  });

  it('tracks 5 Ndege Mtaani rounds and awards virtual Ksh bonus cleanly', () => {
    let state = createInitialMissionState('2026-11-27');
    for (let i = 0; i < 5; i++) {
      state = recordGameMissionProgress(state, 'crash', '2026-11-27');
    }

    const snap = buildMissionsSnapshot(state, '2026-11-27');
    const crashMission = snap.missions.find((m) => m.id === 'play_crash_5');
    expect(crashMission?.progress).toBe(5);
    expect(crashMission?.canClaim).toBe(true);

    const claimed = claimMissionStateReward(state, 'play_crash_5', '2026-11-27');
    expect(claimed.ok).toBe(true);
    if (claimed.ok) {
      const wallet = createInitialWalletState(10_000);
      const credited = awardMissionBonus(wallet, 'play_crash_5', claimed.title, claimed.reward);
      expect(credited.ok).toBe(true);
      if (credited.ok) {
        expect(credited.state.balance).toBe(10_050);
        const check = verifyLedgerIntegrity(credited.state.ledger);
        expect(check.valid).toBe(true);
        expect(check.computedBalance).toBe(10_050);
      }
    }
  });

  it('increments consecutive daily login streak across 3 days and resets on a gap', () => {
    const day1 = createInitialMissionState('2026-11-25');
    const day2 = syncDailyCheckIn(day1, '2026-11-26').state;
    expect(day2.loginStreak).toBe(2);

    const day3 = syncDailyCheckIn(day2, '2026-11-27').state;
    expect(day3.loginStreak).toBe(3);

    const snap3 = buildMissionsSnapshot(day3, '2026-11-27');
    const streakMission = snap3.missions.find((m) => m.id === 'streak_3_days');
    expect(streakMission?.canClaim).toBe(true);

    const claimStreak = claimMissionStateReward(day3, 'streak_3_days', '2026-11-27');
    expect(claimStreak.ok).toBe(true);

    // Skipping Nov 28 and returning Nov 29 resets streak to 1 and resets daily missions
    const afterGap = syncDailyCheckIn(
      claimStreak.ok ? claimStreak.state : day3,
      '2026-11-29'
    ).state;
    expect(afterGap.loginStreak).toBe(1);
    expect(afterGap.dailyCounts.crash).toBe(0);
    expect(afterGap.claimedTodayIds).toEqual([]);
  });
});

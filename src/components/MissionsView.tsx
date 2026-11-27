import { useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Disc,
  Flame,
  Gift,
  Plane,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { GameId, MissionId, MissionsSnapshot, MissionViewItem } from '../types';

interface MissionsViewProps {
  snapshot: MissionsSnapshot;
  onClaimMission: (
    missionId: MissionId
  ) => Promise<{ ok: true; reward: number; title: string } | { ok: false; error: string }>;
  onPlayGame: (game: GameId) => void;
}

function getMissionIcon(item: MissionViewItem) {
  if (item.id === 'daily_checkin') return CalendarCheck;
  if (item.id === 'streak_3_days') return Flame;
  if (item.targetGame === 'crash') return Plane;
  if (item.targetGame === 'wheel') return Disc;
  if (item.targetGame === 'lotto') return Sparkles;
  return Trophy;
}

export function MissionsView({
  snapshot,
  onClaimMission,
  onPlayGame,
}: MissionsViewProps) {
  const [busyId, setBusyId] = useState<MissionId | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const handleClaim = async (id: MissionId) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await onClaimMission(id);
      if (res.ok) {
        setFeedback({
          type: 'ok',
          text: `Claimed +${res.reward.toLocaleString()} bonus Ksh for "${res.title}".`,
        });
      } else {
        setFeedback({ type: 'error', text: res.error });
      }
    } finally {
      setBusyId(null);
    }
  };

  const streakDays = [1, 2, 3];

  return (
    <div className="space-y-6">
      {/* Top Stadium Summary & Streak Ladder */}
      <section className="overflow-hidden rounded-xl border border-[#24303F] bg-[#111821] [background-image:repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0px,rgba(255,255,255,0.025)_1px,transparent_1px,transparent_14px)] text-white shadow-[0_10px_28px_-10px_rgba(15,23,42,0.45)]">
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-gradient-to-r from-[#159E0D] via-[#FDE047] to-[#DC2626]"
        />
        <div className="grid grid-cols-1 gap-6 p-5 sm:p-7 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-2.5">
            <p className="text-[11px] font-bold tracking-[0.06em] text-[#FDE047] uppercase">
              Nairobi Daily Reset · {snapshot.missionsDate}
            </p>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Daily Missions & Login Streaks
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#CBD5E1]">
              Complete simple daily play goals and consecutive check-ins to unlock
              small bonus virtual Ksh credits directly into your ledger.
            </p>
          </div>

          <div className="lg:col-span-5 grid grid-cols-3 gap-3 rounded-xl border border-white/10 bg-[#0B1016]/85 p-4">
            <div>
              <p className="text-[10px] font-semibold tracking-[0.06em] text-[#94A3B8] uppercase">
                Login Streak
              </p>
              <p className="mt-1 font-mono-tabular text-xl font-extrabold text-[#FDE047]">
                {snapshot.loginStreak}d
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold tracking-[0.06em] text-[#94A3B8] uppercase">
                Completed
              </p>
              <p className="mt-1 font-mono-tabular text-xl font-extrabold text-white">
                {snapshot.completedCount}/{snapshot.missions.length}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold tracking-[0.06em] text-[#94A3B8] uppercase">
                Bonus Earned
              </p>
              <p className="mt-1 font-mono-tabular text-xl font-extrabold text-[#4ADE80]">
                +{snapshot.totalBonusEarned.toLocaleString()}
              </p>
            </div>
          </div>
        </div>

        {/* 3-Day Consecutive Login Ladder */}
        <div className="border-t border-white/10 bg-[#0B1016]/70 px-5 py-4 sm:px-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Flame className="h-4 w-4 text-[#FDE047]" aria-hidden="true" />
              <span className="text-xs font-bold text-white">
                3-Day Consecutive Login Ladder
              </span>
              <span className="font-mono-tabular text-xs text-[#94A3B8]">
                ({Math.min(snapshot.loginStreak, 3)} of 3 days reached)
              </span>
            </div>

            <div className="flex items-center gap-2">
              {streakDays.map((day) => {
                const active = snapshot.loginStreak >= day;
                return (
                  <div
                    key={day}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono-tabular text-xs font-bold ${
                      active
                        ? 'border-[#159E0D] bg-[#159E0D]/20 text-[#4ADE80]'
                        : 'border-white/15 bg-white/5 text-[#94A3B8]'
                    }`}
                  >
                    <span>Day {day}</span>
                    {day === 3 && (
                      <span className="text-[10px] text-[#FDE047]">· +100 Ksh</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold shadow-xs ${
            feedback.type === 'ok'
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Missions Grid */}
      <section aria-label="Available daily missions" className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {snapshot.missions.map((mission) => {
          const Icon = getMissionIcon(mission);
          const pct = Math.min(
            100,
            Math.round((mission.progress / mission.target) * 100)
          );
          const topBorderColor = mission.claimed
            ? 'bg-[#CBD5E1]'
            : mission.canClaim
              ? 'bg-[#159E0D]'
              : mission.category === 'streak'
                ? 'bg-[#F59E0B]'
                : 'bg-[#111821]';

          return (
            <article
              key={mission.id}
              className="flex flex-col justify-between overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]"
            >
              <div>
                <div className={`h-[3px] w-full ${topBorderColor}`} />
                <div className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Icon
                        className={`mt-0.5 h-5 w-5 shrink-0 ${
                          mission.claimed
                            ? 'text-[#64748B]'
                            : mission.canClaim
                              ? 'text-[#159E0D]'
                              : 'text-[#0F172A]'
                        }`}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-[10px] font-bold tracking-[0.06em] text-[#64748B] uppercase">
                          {mission.category === 'streak'
                            ? 'Streak Milestone'
                            : 'Daily Task'}
                        </p>
                        <h2 className="font-display text-base font-bold text-[#0F172A]">
                          {mission.title}
                        </h2>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-semibold text-[#64748B] uppercase">
                        Reward
                      </p>
                      <p className="font-mono-tabular text-sm font-extrabold text-[#159E0D]">
                        +{mission.reward} Ksh
                      </p>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[#475569]">
                    {mission.description}
                  </p>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#475569]">Progress</span>
                      <span className="font-mono-tabular font-bold text-[#0F172A]">
                        {mission.progress} / {mission.target}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div
                        className={`h-full transition-all duration-300 ${
                          mission.claimed
                            ? 'bg-[#64748B]'
                            : mission.completed
                              ? 'bg-[#159E0D]'
                              : 'bg-[#F59E0B]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-[#EDF0F4] bg-[#FAFBFD] px-5 py-3.5">
                {mission.claimed ? (
                  <div className="inline-flex w-full items-center justify-center gap-1.5 py-1.5 text-xs font-bold text-[#64748B]">
                    <CheckCircle2 className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
                    <span>Bonus Claimed (+{mission.reward} Ksh)</span>
                  </div>
                ) : mission.canClaim ? (
                  <button
                    type="button"
                    disabled={busyId === mission.id}
                    onClick={() => void handleClaim(mission.id)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-2.5 text-xs font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors hover:bg-[#12850B] disabled:opacity-50 min-h-[40px]"
                  >
                    <Gift className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {busyId === mission.id
                        ? 'Crediting Bonus...'
                        : `Claim +${mission.reward} Ksh`}
                    </span>
                  </button>
                ) : mission.targetGame ? (
                  <button
                    type="button"
                    onClick={() => onPlayGame(mission.targetGame!)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#111821] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#1E293B] min-h-[40px]"
                  >
                    <span>
                      Play{' '}
                      {mission.targetGame === 'crash'
                        ? 'Ndege Mtaani'
                        : mission.targetGame === 'wheel'
                          ? 'Spin & Win'
                          : 'Lucky Lotto'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <p className="py-1.5 text-center text-xs font-semibold text-[#64748B]">
                    Come back tomorrow to advance your streak ({mission.progress}/
                    {mission.target} days)
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}

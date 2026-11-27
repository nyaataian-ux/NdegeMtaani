import { useEffect, useState } from 'react';
import { Clock, PauseCircle, PlayCircle, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { SessionPreferences } from '../types';

interface ResponsiblePlayViewProps {
  balance: number;
  initialBalance: number;
  roundsPlayed: number;
  prefs: SessionPreferences;
  reminderMinutes: number;
  onUpdatePrefs: (patch: Partial<SessionPreferences>) => void;
  onUpdateReminderMinutes: (minutes: number) => void;
  onOpenResetModal: () => void;
}

export function ResponsiblePlayView({
  balance,
  initialBalance,
  roundsPlayed,
  prefs,
  reminderMinutes,
  onUpdatePrefs,
  onUpdateReminderMinutes,
  onOpenResetModal,
}: ResponsiblePlayViewProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const update = () => {
      const start = new Date(prefs.sessionStartIso).getTime();
      if (!Number.isFinite(start)) return;
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [prefs.sessionStartIso]);

  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const formattedTimer = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const netDelta = balance - initialBalance;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#111827] sm:text-3xl">
          Responsible Play & Session Controls
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#4B5563]">
          Bet Mtaani uses non-transferable virtual Ksh strictly for
          software and UX demonstration. Even in simulated mode, healthy pacing,
          clear disclosures, and pause controls are built in.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 space-y-5 rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-bold text-[#111827]">
            Current Demo Session
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-4">
              <p className="text-xs font-medium text-[#4B5563]">Session Time</p>
              <p className="mt-1 flex items-center gap-2 font-mono-tabular text-xl font-bold text-[#111827]">
                <Clock className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
                <span>{formattedTimer}</span>
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-4">
              <p className="text-xs font-medium text-[#4B5563]">Rounds Played</p>
              <p className="mt-1 font-mono-tabular text-xl font-bold text-[#111827]">
                {roundsPlayed}
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-4">
              <p className="text-xs font-medium text-[#4B5563]">Net vs Initial</p>
              <p
                className={`mt-1 font-mono-tabular text-xl font-bold ${
                  netDelta > 0
                    ? 'text-[#159E0D]'
                    : netDelta < 0
                      ? 'text-[#DC2626]'
                      : 'text-[#D97706]'
                }`}
              >
                {netDelta > 0 ? '+' : netDelta < 0 ? '−' : ''}
                {Math.abs(netDelta).toLocaleString()} Ksh
              </p>
            </div>
          </div>

          <div className="space-y-3 border-t border-[#EDF0F4] pt-5">
            <label
              htmlFor="break-reminder-select"
              className="block text-sm font-semibold text-[#111827]"
            >
              Demo Break Reminder Interval
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {[0, 10, 20, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onUpdateReminderMinutes(m)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-bold min-h-[40px] whitespace-nowrap ${
                    reminderMinutes === m
                      ? 'bg-[#159E0D] text-white'
                      : 'border border-[#E2E7EE] bg-[#F8FAFC] text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  {m === 0 ? 'Off' : `Every ${m} min`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#EDF0F4] pt-5">
            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({ pausedForBreak: !prefs.pausedForBreak })
              }
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold min-h-[44px] ${
                prefs.pausedForBreak
                  ? 'bg-[#159E0D] text-white'
                  : 'border border-[#D1D8E2] bg-white text-[#111827] hover:border-[#159E0D]'
              }`}
            >
              {prefs.pausedForBreak ? (
                <>
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Resume Demo Play</span>
                </>
              ) : (
                <>
                  <PauseCircle className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                  <span>Pause Play for a Break</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenResetModal}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D1D8E2] bg-white px-4 py-2.5 text-sm font-semibold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] min-h-[44px]"
            >
              <RotateCcw className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
              <span>Reset Demo Wallet</span>
            </button>
          </div>
        </section>

        <section className="lg:col-span-5 space-y-5 rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-bold text-[#111827]">
            Demo Guardrails & Accessibility
          </h2>

          <ul className="space-y-3 text-sm leading-relaxed text-[#4B5563]">
            <li>
              <strong className="text-[#111827]">No cash value:</strong> Virtual
              Ksh cannot be converted into real money, M-Pesa payouts, or prizes.
            </li>
            <li>
              <strong className="text-[#111827]">No income claims:</strong>{' '}
              Chance-based games are simulations and never offer guaranteed
              returns.
            </li>
            <li>
              <strong className="text-[#111827]">Take regular breaks:</strong>{' '}
              Use the pause toggle or reset your session whenever you want to
              step away.
            </li>
          </ul>

          <div className="space-y-3 border-t border-[#EDF0F4] pt-5">
            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({ soundEnabled: !prefs.soundEnabled })
              }
              className="flex w-full items-center justify-between rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-4 py-3 text-sm font-medium text-[#111827] hover:border-[#159E0D] min-h-[46px]"
            >
              <span className="inline-flex items-center gap-2.5">
                {prefs.soundEnabled ? (
                  <Volume2 className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                )}
                <span>Synthesized Sound Effects</span>
              </span>
              <span className="font-mono-tabular text-xs font-bold text-[#159E0D]">
                {prefs.soundEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({
                  reducedMotionOverride: !prefs.reducedMotionOverride,
                })
              }
              className="flex w-full items-center justify-between rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-4 py-3 text-sm font-medium text-[#111827] hover:border-[#159E0D] min-h-[46px]"
            >
              <span>Reduced Motion Mode</span>
              <span className="font-mono-tabular text-xs font-bold text-[#D97706]">
                {prefs.reducedMotionOverride ? 'ON' : 'AUTO'}
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

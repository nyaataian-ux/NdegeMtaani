import { useEffect, useRef, useState } from 'react';
import { Check, Shuffle, Sparkles, Trash2 } from 'lucide-react';
import { ResultMessage } from '../../components/ResultMessage';
import type { NavRoute, RoundOutcome } from '../../types';
import {
  playBallPop,
  playLossTone,
  playTone,
  playWinChime,
} from '../../utils/soundFx';
import {
  generateUniqueLottoNumbers,
  LOTTO_MAX_NUMBER,
  LOTTO_MIN_NUMBER,
  LOTTO_PICK_COUNT,
  validateLottoSelection,
  type LottoRoundOutcome,
} from './lottoEngine';
import { validateStake } from '../../wallet/demoWallet';

interface LottoGameProps {
  balance: number;
  entryCost: number;
  rewardTable: Record<number, number>;
  pausedForBreak: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  onPlayLottoRound: (
    selectedNumbers: number[]
  ) => Promise<{ ok: true; outcome: LottoRoundOutcome } | { ok: false; error: string }>;
  onNavigate: (route: NavRoute) => void;
}

const ALL_NUMBERS = Array.from(
  { length: LOTTO_MAX_NUMBER - LOTTO_MIN_NUMBER + 1 },
  (_, idx) => idx + LOTTO_MIN_NUMBER
);

const LOTTO_BG_IMAGE = '/src/assets/images/card_lucky_lotto_1795808812201.jpg';

const CHAMBER_SPHERES = [
  { label: 7, color: '#16C172', rOffset: 24, speed: 0.0055, phase: 0.2 },
  { label: 14, color: '#F59E0B', rOffset: 19, speed: -0.0068, phase: 1.4 },
  { label: 22, color: '#0EA5E9', rOffset: 27, speed: 0.0049, phase: 2.7 },
  { label: 3, color: '#E11D48', rOffset: 15, speed: -0.0075, phase: 3.9 },
  { label: 29, color: '#A855F7', rOffset: 23, speed: 0.0062, phase: 5.1 },
  { label: 18, color: '#FDE047', rOffset: 18, speed: -0.0052, phase: 0.9 },
];

function RealisticLottoBall({
  value,
  tone,
  matched,
  dropping,
}: {
  value: number | undefined;
  tone: 'gold' | 'green' | 'empty';
  matched?: boolean;
  dropping?: boolean;
}) {
  const outerStyle = matched
    ? 'bg-[radial-gradient(circle_at_32%_28%,#A7F3D0_0%,#16C172_42%,#074D2C_100%)] border-[#16C172] shadow-[0_8px_16px_rgba(0,0,0,0.65),inset_0_-3px_6px_rgba(0,0,0,0.45)]'
    : tone === 'gold' && value !== undefined
      ? 'bg-[radial-gradient(circle_at_32%_28%,#FFF7D6_0%,#E6A82E_45%,#6E4704_100%)] border-[#F7B500] shadow-[0_8px_16px_rgba(0,0,0,0.65),inset_0_-3px_6px_rgba(0,0,0,0.45)]'
      : tone === 'green' && value !== undefined
        ? 'bg-[radial-gradient(circle_at_32%_28%,#CCFBF1_0%,#0F9E8E_45%,#083D38_100%)] border-[#2DD4BF] shadow-[0_8px_16px_rgba(0,0,0,0.65),inset_0_-3px_6px_rgba(0,0,0,0.45)]'
        : 'bg-[#10151F] border-[#252E3F] shadow-inner';

  return (
    <div
      className={`relative flex h-13 w-13 items-center justify-center rounded-full border transition-transform duration-200 ${outerStyle} ${
        dropping ? 'scale-110' : 'scale-100'
      }`}
    >
      {value !== undefined && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1.5 h-2.5 w-4 rotate-[-28deg] rounded-full bg-white/45 blur-[0.5px]"
        />
      )}
      <div
        className={`flex h-7 w-7 items-center justify-center rounded-full font-mono-tabular text-xs font-extrabold ${
          value !== undefined
            ? 'bg-[#FAF8F2] text-[#070A0F] shadow-xs'
            : 'bg-transparent text-[#9AA6BA]/35'
        }`}
      >
        {value ?? '–'}
      </div>
      {matched && (
        <Check
          aria-label="Matched"
          className="absolute -right-1 -top-1 h-4 w-4 rounded-full bg-[#16C172] p-0.5 text-[#06150D] ring-2 ring-[#070A0F]"
        />
      )}
    </div>
  );
}

export function LottoGame({
  balance,
  entryCost,
  rewardTable,
  pausedForBreak,
  reducedMotion,
  soundEnabled,
  onPlayLottoRound,
  onNavigate,
}: LottoGameProps) {
  const [selected, setSelected] = useState<number[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [revealedCount, setRevealedCount] = useState(LOTTO_PICK_COUNT);
  const [tumblerTimeMs, setTumblerTimeMs] = useState(0);
  const [latestOutcome, setLatestOutcome] = useState<LottoRoundOutcome | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bgFailed, setBgFailed] = useState(false);

  const drawLockRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);

  const clearScheduled = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearScheduled();
    };
  }, []);

  // Animate swirling pneumatic drum while drawing
  useEffect(() => {
    if (!isDrawing || reducedMotion) return;
    let id = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setTumblerTimeMs(now - start);
      id = window.requestAnimationFrame(tick);
      rafRef.current = id;
    };
    id = window.requestAnimationFrame(tick);
    rafRef.current = id;
    return () => {
      if (id) window.cancelAnimationFrame(id);
    };
  }, [isDrawing, reducedMotion]);

  const toggleNumber = (num: number) => {
    if (isDrawing || pausedForBreak) return;
    setErrorMsg(null);
    setSelected((prev) => {
      if (prev.includes(num)) {
        return prev.filter((n) => n !== num);
      }
      if (prev.length >= LOTTO_PICK_COUNT) {
        setErrorMsg(`You already picked ${LOTTO_PICK_COUNT} numbers. Deselect one to swap.`);
        return prev;
      }
      playTone(soundEnabled, 480, 0.05, 'sine', 0.03);
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleQuickPick = () => {
    if (isDrawing || pausedForBreak) return;
    setErrorMsg(null);
    setSelected(generateUniqueLottoNumbers());
    playTone(soundEnabled, 560, 0.07, 'triangle', 0.035);
  };

  const handleClear = () => {
    if (isDrawing) return;
    setErrorMsg(null);
    setSelected([]);
  };

  const handleDraw = async () => {
    if (drawLockRef.current || isDrawing || pausedForBreak) return;
    setErrorMsg(null);

    const selCheck = validateLottoSelection(selected);
    if (!selCheck.valid) {
      setErrorMsg(selCheck.error ?? 'Select 5 unique numbers.');
      return;
    }
    const costCheck = validateStake(entryCost, balance, true);
    if (!costCheck.valid) {
      setErrorMsg(costCheck.error ?? 'Insufficient Ksh.');
      return;
    }

    clearScheduled();
    drawLockRef.current = true;
    setIsDrawing(true);

    const drawResult = await onPlayLottoRound(selected);
    if (!drawResult.ok) {
      drawLockRef.current = false;
      setIsDrawing(false);
      setErrorMsg(drawResult.error);
      return;
    }

    const { outcome } = drawResult;
    setLatestOutcome(outcome);

    if (reducedMotion) {
      setRevealedCount(LOTTO_PICK_COUNT);
      const id = window.setTimeout(() => {
        if (outcome.demoReturn > 0) {
          playWinChime(soundEnabled);
        } else {
          playLossTone(soundEnabled);
        }
        drawLockRef.current = false;
        setIsDrawing(false);
      }, 120);
      timersRef.current.push(id);
      return;
    }

    // Reveal each drawn sphere sequentially from the pneumatic tumbler
    setRevealedCount(0);
    for (let i = 0; i < LOTTO_PICK_COUNT; i++) {
      const stepDelay = 420 + i * 360;
      const id = window.setTimeout(() => {
        setRevealedCount(i + 1);
        playBallPop(soundEnabled, i);
      }, stepDelay);
      timersRef.current.push(id);
    }

    const finishDelay = 420 + LOTTO_PICK_COUNT * 360 + 180;
    const doneId = window.setTimeout(() => {
      if (outcome.demoReturn > 0) {
        playWinChime(soundEnabled);
      } else {
        playLossTone(soundEnabled);
      }
      drawLockRef.current = false;
      setIsDrawing(false);
    }, finishDelay);
    timersRef.current.push(doneId);
  };

  const visibleDrawnNumbers = latestOutcome
    ? latestOutcome.drawNumbers.slice(0, revealedCount)
    : [];
  const visibleMatchedNumbers = latestOutcome
    ? latestOutcome.matchedNumbers.filter((n) => visibleDrawnNumbers.includes(n))
    : [];

  const resultOutcome: RoundOutcome | null =
    !isDrawing && latestOutcome
      ? latestOutcome.netChange > 0
        ? 'WIN'
        : latestOutcome.netChange < 0
          ? 'LOSS'
          : 'BREAK_EVEN'
      : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Left: Crisp White Board + Animated Pneumatic Glass Draw Chamber */}
      <div className="lg:col-span-7 space-y-6 rounded-xl border border-[#E2E7EE] bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#111827]">
              Lucky Lotto
            </h2>
            <p className="mt-0.5 text-xs text-[#4B5563]">
              Pick {LOTTO_PICK_COUNT} unique numbers from {LOTTO_MIN_NUMBER} to{' '}
              {LOTTO_MAX_NUMBER} ·{' '}
              <span className="font-mono-tabular font-bold text-[#159E0D]">
                {selected.length}/{LOTTO_PICK_COUNT} selected
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isDrawing || pausedForBreak}
              onClick={handleQuickPick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#159E0D] bg-[#F0FDF4] px-3.5 py-2 text-xs font-bold text-[#159E0D] hover:bg-[#159E0D] hover:text-white disabled:opacity-40 min-h-[40px] whitespace-nowrap transition-colors"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quick Pick</span>
            </button>
            <button
              type="button"
              disabled={isDrawing || selected.length === 0}
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#4B5563] hover:text-[#111827] disabled:opacity-40 min-h-[40px] whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* 1-30 Tactile Number Grid */}
        <div
          role="group"
          aria-label="Lotto numbers 1 to 30"
          className="grid grid-cols-5 sm:grid-cols-6 gap-2.5"
        >
          {ALL_NUMBERS.map((num) => {
            const isSelected = selected.includes(num);
            return (
              <button
                key={num}
                type="button"
                aria-pressed={isSelected}
                disabled={isDrawing || pausedForBreak}
                onClick={() => toggleNumber(num)}
                className={`rounded-lg border py-2.5 font-mono-tabular text-sm font-bold transition-all duration-150 min-h-[46px] ${
                  isSelected
                    ? 'border-[#159E0D] bg-[#159E0D] text-white shadow-xs'
                    : 'border-[#D1D8E2] bg-[#F8FAFC] text-[#111827] hover:border-[#159E0D] hover:bg-[#F0FDF4]'
                } disabled:opacity-45`}
              >
                {num}
              </button>
            );
          })}
        </div>

        {/* Animated Pneumatic Mixing Chamber & Sequential Ball Drop */}
        <div className="relative overflow-hidden rounded-xl border border-[#1E293B] bg-[#070A0F] p-4 sm:p-5">
          {!bgFailed && (
            <img
              src={LOTTO_BG_IMAGE}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setBgFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#070A0F]/85 via-[#070A0F]/75 to-[#070A0F]/92"
          />

          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#F5F6FB]">
                {isDrawing ? 'Pneumatic Tumbler Mixing...' : 'Latest Draw Chamber'}
              </span>
              <span className="font-mono-tabular font-semibold text-[#F7B500]">
                {isDrawing
                  ? `Drawing ball ${Math.min(LOTTO_PICK_COUNT, revealedCount + 1)} of ${LOTTO_PICK_COUNT}`
                  : latestOutcome
                    ? `${latestOutcome.matchCount} of ${LOTTO_PICK_COUNT} matched`
                    : 'Select 5 numbers and start a demo draw'}
              </span>
            </div>

            {/* Live swirling glass mixer sphere */}
            <div className="flex items-center gap-4 rounded-lg border border-white/10 bg-black/35 p-3">
              <svg
                width="76"
                height="76"
                viewBox="0 0 80 80"
                aria-hidden="true"
                className="shrink-0"
              >
                <defs>
                  <radialGradient id="tumblerGlass" cx="35%" cy="30%" r="68%">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
                    <stop offset="65%" stopColor="#0F172A" stopOpacity="0.4" />
                    <stop offset="100%" stopColor="#020617" stopOpacity="0.85" />
                  </radialGradient>
                </defs>
                <circle
                  cx="40"
                  cy="40"
                  r="35"
                  fill="url(#tumblerGlass)"
                  stroke="#94A3B8"
                  strokeOpacity="0.45"
                  strokeWidth="2"
                />
                {CHAMBER_SPHERES.map((s) => {
                  const angle = isDrawing
                    ? s.phase + tumblerTimeMs * s.speed
                    : s.phase;
                  const bx = 40 + Math.cos(angle) * s.rOffset;
                  const by = 40 + Math.sin(angle * 1.3) * s.rOffset;
                  return (
                    <g key={s.label}>
                      <circle cx={bx} cy={by} r="6.2" fill={s.color} />
                      <circle cx={bx - 1.8} cy={by - 1.8} r="1.8" fill="#FFFFFF" fillOpacity="0.55" />
                    </g>
                  );
                })}
                <path
                  d="M 18 26 A 26 26 0 0 1 48 14"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity="0.35"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>

              <div className="text-xs text-[#CBD5E1] space-y-1">
                <p className="font-semibold text-white">
                  {isDrawing
                    ? 'Air jets active — dropping 5 spheres sequentially'
                    : 'Glass-and-steel air-mix drum ready'}
                </p>
                <p className="text-[#94A3B8]">
                  Matched numbers illuminate automatically with emerald checks as each sphere lands.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <p className="text-xs text-[#C4CBD8]">Your Pick</p>
                <div className="mt-2.5 flex flex-wrap gap-2.5">
                  {Array.from({ length: LOTTO_PICK_COUNT }).map((_, i) => {
                    const val = selected[i];
                    const isMatched =
                      val !== undefined &&
                      visibleMatchedNumbers.includes(val);
                    return (
                      <RealisticLottoBall
                        key={i}
                        value={val}
                        tone={val !== undefined ? 'gold' : 'empty'}
                        matched={Boolean(isMatched)}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs text-[#C4CBD8]">Drawn Numbers</p>
                <div className="mt-2.5 flex flex-wrap gap-2.5">
                  {Array.from({ length: LOTTO_PICK_COUNT }).map((_, i) => {
                    const val = visibleDrawnNumbers[i];
                    const isMatched =
                      val !== undefined &&
                      visibleMatchedNumbers.includes(val);
                    const isFreshDrop = isDrawing && i === revealedCount - 1;
                    return (
                      <RealisticLottoBall
                        key={i}
                        value={val}
                        tone={val !== undefined ? 'green' : 'empty'}
                        matched={Boolean(isMatched)}
                        dropping={isFreshDrop}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right: OdiBets-Style White Demo Lotto Slip with Vivid Green Header */}
      <div className="lg:col-span-5 overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
        <div className="flex items-center justify-between bg-[#159E0D] px-5 py-3 text-white">
          <h3 className="font-display text-base font-bold">
            Lotto Slip
          </h3>
          <span className="text-xs font-semibold text-white/90">
            Ksh
          </span>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <p className="text-xs leading-relaxed text-[#4B5563]">
            Entry cost:{' '}
            <span className="font-mono-tabular font-bold text-[#111827]">
              {entryCost === 0
                ? '0 Ksh (Free draw)'
                : `${entryCost.toLocaleString()} Ksh`}
            </span>
          </p>

          <button
            type="button"
            onClick={() => void handleDraw()}
            disabled={
              isDrawing ||
              pausedForBreak ||
              selected.length !== LOTTO_PICK_COUNT ||
              entryCost > balance
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-5 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#12850B] disabled:cursor-not-allowed disabled:opacity-45 min-h-[48px]"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>
              {pausedForBreak
                ? 'Paused for Break'
                : isDrawing
                  ? 'Drawing Spheres...'
                  : 'Run Demo Draw'}
            </span>
          </button>

          <ResultMessage
            outcome={resultOutcome}
            headline={
              isDrawing
                ? 'Drawing spheres...'
                : latestOutcome
                  ? `${latestOutcome.matchCount} ${latestOutcome.matchCount === 1 ? 'Match' : 'Matches'}`
                  : 'Pick 5 numbers'
            }
            detail={
              isDrawing
                ? `Revealed ${revealedCount} of ${LOTTO_PICK_COUNT} spheres from the mixing drum.`
                : latestOutcome
                  ? `Drawn: ${latestOutcome.drawNumbers.join(', ')} · Reward ${latestOutcome.demoReturn.toLocaleString()} Ksh`
                  : 'Use Quick Pick or tap 5 numbers from the 1–30 board to run a draw.'
            }
            netChange={!isDrawing ? latestOutcome?.netChange : undefined}
            error={errorMsg}
          />

          <div className="rounded-xl border border-[#E2E7EE] bg-[#F8FAFC] p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-bold text-[#111827]">
                Reward Table
              </h4>
              <span className="text-[11px] font-medium text-[#6B7280]">Sample Ksh values</span>
            </div>
            <table className="mt-3 w-full text-xs">
              <thead>
                <tr className="border-b border-[#E2E7EE] text-left text-[#6B7280]">
                  <th className="pb-2 font-semibold">Matches</th>
                  <th className="pb-2 text-right font-semibold">Return</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF0F4]">
                {[0, 1, 2, 3, 4, 5].map((matches) => {
                  const isHit = !isDrawing && latestOutcome?.matchCount === matches;
                  return (
                    <tr
                      key={matches}
                      className={isHit ? 'text-[#159E0D] font-bold' : 'text-[#111827]'}
                    >
                      <td className="py-2 font-mono-tabular">
                        {matches} {matches === 1 ? 'match' : 'matches'}
                      </td>
                      <td className="py-2 text-right font-mono-tabular font-semibold">
                        {(rewardTable[matches] ?? 0).toLocaleString()} Ksh
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#EDF0F4] pt-4 text-xs text-[#6B7280] flex items-center justify-between gap-4">
            <span>Virtual Ksh rewards only · No cash value</span>
            <button
              type="button"
              onClick={() => onNavigate('rules')}
              className="text-[#159E0D] hover:underline whitespace-nowrap shrink-0 font-semibold"
            >
              View Rules
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

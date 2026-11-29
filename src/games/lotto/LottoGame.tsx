import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Flame,
  History,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { ResultMessage } from '../../components/ResultMessage';
import type { ActivityRecord, NavRoute, RoundOutcome } from '../../types';
import {
  playBallMatchDing,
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
  recentRounds?: ActivityRecord[];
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
const FAVORITE_STORAGE_KEY = 'spinx_lotto_favorite_v1';

const CHAMBER_SPHERES = [
  { label: 7, color: '#16C172', rOffset: 24, speed: 0.0064, phase: 0.2 },
  { label: 14, color: '#F59E0B', rOffset: 19, speed: -0.0076, phase: 1.4 },
  { label: 22, color: '#0EA5E9', rOffset: 27, speed: 0.0056, phase: 2.7 },
  { label: 3, color: '#E11D48', rOffset: 15, speed: -0.0085, phase: 3.9 },
  { label: 29, color: '#A855F7', rOffset: 23, speed: 0.0068, phase: 5.1 },
  { label: 18, color: '#FDE047', rOffset: 18, speed: -0.0058, phase: 0.9 },
  { label: 11, color: '#22D3EE', rOffset: 26, speed: 0.0072, phase: 4.3 },
  { label: 25, color: '#FB7185', rOffset: 13, speed: -0.0061, phase: 2.1 },
];

interface ParsedLottoHistory {
  roundId: string;
  timestamp: string;
  selectedNumbers: number[];
  drawNumbers: number[];
  matchedNumbers: number[];
  matchCount: number;
  payout: number;
  netChange: number;
}

function loadFavoriteTicket(): number[] | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(FAVORITE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && validateLottoSelection(parsed).valid) {
      return [...parsed].sort((a, b) => a - b);
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function saveFavoriteTicket(numbers: number[] | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (!numbers) {
      window.localStorage.removeItem(FAVORITE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(FAVORITE_STORAGE_KEY, JSON.stringify(numbers));
    }
  } catch {
    // Ignore storage issues
  }
}

function parseNumberArray(val: unknown): number[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is number => typeof item === 'number' && Number.isInteger(item));
}

function RealisticLottoBall({
  value,
  tone,
  matched,
  dropping,
  size = 'md',
}: {
  value: number | undefined;
  tone: 'gold' | 'green' | 'empty';
  matched?: boolean;
  dropping?: boolean;
  size?: 'sm' | 'md';
}) {
  const outerStyle = matched
    ? 'bg-[radial-gradient(circle_at_32%_28%,#A7F3D0_0%,#16C172_42%,#074D2C_100%)] border-[#34D399] shadow-[0_8px_16px_rgba(0,0,0,0.65),inset_0_-3px_6px_rgba(0,0,0,0.45)] ring-2 ring-[#34D399]/50'
    : tone === 'gold' && value !== undefined
      ? 'bg-[radial-gradient(circle_at_32%_28%,#FFF7D6_0%,#E6A82E_45%,#6E4704_100%)] border-[#F7B500] shadow-[0_8px_16px_rgba(0,0,0,0.65),inset_0_-3px_6px_rgba(0,0,0,0.45)]'
      : tone === 'green' && value !== undefined
        ? 'bg-[radial-gradient(circle_at_32%_28%,#CCFBF1_0%,#0F9E8E_45%,#083D38_100%)] border-[#2DD4BF] shadow-[0_8px_16px_rgba(0,0,0,0.65),inset_0_-3px_6px_rgba(0,0,0,0.45)]'
        : 'bg-[#10151F] border-[#252E3F] shadow-inner';

  const dimClass = size === 'sm' ? 'h-10 w-10' : 'h-12 w-12';
  const coreClass = size === 'sm' ? 'h-5.5 w-5.5 text-[11px]' : 'h-6.5 w-6.5 text-xs';

  return (
    <div
      className={`relative flex items-center justify-center rounded-full border transition-transform duration-200 ${dimClass} ${outerStyle} ${
        dropping ? 'scale-110' : 'scale-100'
      }`}
    >
      {value !== undefined && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2 top-1.5 h-2 w-3.5 rotate-[-28deg] rounded-full bg-white/45 blur-[0.5px]"
        />
      )}
      <div
        className={`flex items-center justify-center rounded-full font-mono-tabular font-extrabold ${coreClass} ${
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
  recentRounds = [],
  pausedForBreak,
  reducedMotion,
  soundEnabled,
  onPlayLottoRound,
  onNavigate,
}: LottoGameProps) {
  const [selectionOrder, setSelectionOrder] = useState<number[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawSpeed, setDrawSpeed] = useState<'standard' | 'turbo'>('standard');
  const [revealedCount, setRevealedCount] = useState(LOTTO_PICK_COUNT);
  const [tumblerTimeMs, setTumblerTimeMs] = useState(0);
  const [latestOutcome, setLatestOutcome] = useState<LottoRoundOutcome | null>(null);
  const [boardHint, setBoardHint] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bgFailed, setBgFailed] = useState(false);
  const [favoriteTicket, setFavoriteTicket] = useState<number[] | null>(() => loadFavoriteTicket());
  const [slipTab, setSlipTab] = useState<'payouts' | 'history'>('payouts');

  const drawLockRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);

  const selected = useMemo(
    () => [...selectionOrder].sort((a, b) => a - b),
    [selectionOrder]
  );

  // Build draw history combining server-persisted activity + any immediate latestOutcome
  const parsedHistory = useMemo<ParsedLottoHistory[]>(() => {
    const items: ParsedLottoHistory[] = [];
    const seenIds = new Set<string>();

    if (latestOutcome && !isDrawing) {
      seenIds.add(latestOutcome.roundId);
      items.push({
        roundId: latestOutcome.roundId,
        timestamp: latestOutcome.timestamp,
        selectedNumbers: latestOutcome.selectedNumbers,
        drawNumbers: latestOutcome.drawNumbers,
        matchedNumbers: latestOutcome.matchedNumbers,
        matchCount: latestOutcome.matchCount,
        payout: latestOutcome.demoReturn,
        netChange: latestOutcome.netChange,
      });
    }

    for (const rec of recentRounds) {
      if (seenIds.has(rec.roundId)) continue;
      const details = rec.auditDetails;
      const drawNumbers = parseNumberArray(details?.drawNumbers);
      const selectedNumbers = parseNumberArray(details?.selectedNumbers);
      const matchedNumbers = parseNumberArray(details?.matchedNumbers);
      if (drawNumbers.length === 0) continue;
      seenIds.add(rec.roundId);
      items.push({
        roundId: rec.roundId,
        timestamp: rec.timestamp,
        selectedNumbers,
        drawNumbers,
        matchedNumbers,
        matchCount:
          typeof details?.matchCount === 'number'
            ? details.matchCount
            : matchedNumbers.length,
        payout: rec.payout,
        netChange: rec.netChange,
      });
    }

    return items.slice(0, 12);
  }, [latestOutcome, isDrawing, recentRounds]);

  // Real hot numbers derived strictly from actual draw history
  const hotNumbers = useMemo(() => {
    if (parsedHistory.length < 2) return new Set<number>();
    const counts = new Map<number, number>();
    for (const round of parsedHistory) {
      for (const n of round.drawNumbers) {
        counts.set(n, (counts.get(n) ?? 0) + 1);
      }
    }
    const ranked = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 5)
      .map(([n]) => n);
    return new Set(ranked);
  }, [parsedHistory]);

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearScheduled();
    };
  }, [clearScheduled]);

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

  const toggleNumber = useCallback(
    (num: number) => {
      if (isDrawing || pausedForBreak) return;
      setErrorMsg(null);
      setSelectionOrder((prev) => {
        if (prev.includes(num)) {
          setBoardHint(null);
          playTone(soundEnabled, 380, 0.04, 'sine', 0.025);
          return prev.filter((n) => n !== num);
        }
        if (prev.length >= LOTTO_PICK_COUNT) {
          const [dropped, ...rest] = prev;
          setBoardHint(`Swapped #${dropped} out for #${num}`);
          playTone(soundEnabled, 520, 0.05, 'sine', 0.03);
          return [...rest, num];
        }
        setBoardHint(null);
        playTone(soundEnabled, 480 + prev.length * 30, 0.05, 'sine', 0.03);
        return [...prev, num];
      });
    },
    [isDrawing, pausedForBreak, soundEnabled]
  );

  const handleQuickPick = useCallback(() => {
    if (isDrawing || pausedForBreak) return;
    setErrorMsg(null);
    setBoardHint(null);
    const fresh = generateUniqueLottoNumbers();
    setSelectionOrder(fresh);
    playTone(soundEnabled, 560, 0.07, 'triangle', 0.035);
    return fresh;
  }, [isDrawing, pausedForBreak, soundEnabled]);

  const handleFillRemaining = useCallback(() => {
    if (isDrawing || pausedForBreak) return;
    setErrorMsg(null);
    setBoardHint(null);
    const missing = LOTTO_PICK_COUNT - selectionOrder.length;
    if (missing <= 0) {
      return handleQuickPick();
    }
    const existing = new Set(selectionOrder);
    const candidates = generateUniqueLottoNumbers().filter((n) => !existing.has(n));
    const pool = ALL_NUMBERS.filter((n) => !existing.has(n) && !candidates.includes(n));
    const additions = [...candidates, ...pool].slice(0, missing);
    const next = [...selectionOrder, ...additions];
    setSelectionOrder(next);
    setBoardHint(`Filled ${missing} remaining ${missing === 1 ? 'slot' : 'slots'}`);
    playTone(soundEnabled, 590, 0.06, 'triangle', 0.032);
    return next;
  }, [handleQuickPick, isDrawing, pausedForBreak, selectionOrder, soundEnabled]);

  const handleHotOrBalancedPick = useCallback(() => {
    if (isDrawing || pausedForBreak) return;
    setErrorMsg(null);
    if (hotNumbers.size === LOTTO_PICK_COUNT) {
      const picks = Array.from(hotNumbers).sort((a, b) => a - b);
      setSelectionOrder(picks);
      setBoardHint('Loaded top 5 drawn numbers from recent draws');
      playTone(soundEnabled, 620, 0.07, 'triangle', 0.035);
      return;
    }
    // Balanced 2 low (1-10) + 2 mid (11-20) + 1 high (21-30)
    const rand = generateUniqueLottoNumbers();
    const low = ALL_NUMBERS.slice(0, 10).filter((n) => rand.includes(n));
    const mid = ALL_NUMBERS.slice(10, 20).filter((n) => rand.includes(n));
    const high = ALL_NUMBERS.slice(20, 30).filter((n) => rand.includes(n));
    const balanced = [...low, ...mid, ...high];
    while (balanced.length < LOTTO_PICK_COUNT) {
      const candidate = generateUniqueLottoNumbers().find((n) => !balanced.includes(n));
      if (candidate !== undefined) balanced.push(candidate);
    }
    setSelectionOrder(balanced.slice(0, LOTTO_PICK_COUNT).sort((a, b) => a - b));
    setBoardHint('Applied balanced low/mid/high spread');
    playTone(soundEnabled, 600, 0.06, 'triangle', 0.032);
  }, [hotNumbers, isDrawing, pausedForBreak, soundEnabled]);

  const handleClear = useCallback(() => {
    if (isDrawing) return;
    setErrorMsg(null);
    setBoardHint(null);
    setSelectionOrder([]);
  }, [isDrawing]);

  const handleToggleFavorite = useCallback(() => {
    if (selected.length === LOTTO_PICK_COUNT) {
      const alreadySaved =
        favoriteTicket &&
        favoriteTicket.length === LOTTO_PICK_COUNT &&
        favoriteTicket.every((v, idx) => v === selected[idx]);
      if (alreadySaved) {
        setBoardHint('Saved ticket already loaded');
        return;
      }
      saveFavoriteTicket(selected);
      setFavoriteTicket(selected);
      setBoardHint(`Saved lucky ticket: ${selected.join(', ')}`);
      playTone(soundEnabled, 660, 0.06, 'sine', 0.03);
      return;
    }
    if (favoriteTicket) {
      setErrorMsg(null);
      setSelectionOrder(favoriteTicket);
      setBoardHint(`Loaded saved ticket: ${favoriteTicket.join(', ')}`);
      playTone(soundEnabled, 540, 0.06, 'sine', 0.03);
    }
  }, [favoriteTicket, selected, soundEnabled]);

  const runDrawWithNumbers = useCallback(
    async (numbersToPlay: number[]) => {
      if (drawLockRef.current || isDrawing || pausedForBreak) return;
      setErrorMsg(null);
      setBoardHint(null);

      const normalized = [...numbersToPlay].sort((a, b) => a - b);
      const selCheck = validateLottoSelection(normalized);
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

      const drawResult = await onPlayLottoRound(normalized);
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

      const initialWait = drawSpeed === 'turbo' ? 90 : 400;
      const stepMs = drawSpeed === 'turbo' ? 95 : 350;
      const settleGap = drawSpeed === 'turbo' ? 90 : 180;

      // Reveal each drawn sphere sequentially from the pneumatic tumbler
      setRevealedCount(0);
      let runningMatches = 0;
      for (let i = 0; i < LOTTO_PICK_COUNT; i++) {
        const stepDelay = initialWait + i * stepMs;
        const drawnNum = outcome.drawNumbers[i];
        const isHit = outcome.matchedNumbers.includes(drawnNum);
        const matchIdx = isHit ? runningMatches++ : 0;

        const id = window.setTimeout(() => {
          setRevealedCount(i + 1);
          playBallPop(soundEnabled, i);
          if (isHit) {
            playBallMatchDing(soundEnabled, matchIdx);
          }
        }, stepDelay);
        timersRef.current.push(id);
      }

      const finishDelay = initialWait + LOTTO_PICK_COUNT * stepMs + settleGap;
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
    },
    [balance, clearScheduled, drawSpeed, entryCost, isDrawing, onPlayLottoRound, pausedForBreak, reducedMotion, soundEnabled]
  );

  const handleQuickPickAndDraw = useCallback(() => {
    if (drawLockRef.current || isDrawing || pausedForBreak) return;
    const fresh = generateUniqueLottoNumbers();
    setSelectionOrder(fresh);
    void runDrawWithNumbers(fresh);
  }, [isDrawing, pausedForBreak, runDrawWithNumbers]);

  // Keyboard ergonomics: Q = Quick Pick, F = Fill Rest, C = Clear, Space/Enter = Run Draw
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'q') {
        e.preventDefault();
        handleQuickPick();
      } else if (lower === 'f') {
        e.preventDefault();
        handleFillRemaining();
      } else if (lower === 'c') {
        e.preventDefault();
        handleClear();
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) {
          return;
        }
        e.preventDefault();
        if (selected.length === LOTTO_PICK_COUNT) {
          void runDrawWithNumbers(selected);
        } else {
          handleQuickPickAndDraw();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClear, handleFillRemaining, handleQuickPick, handleQuickPickAndDraw, runDrawWithNumbers, selected]);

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

  const isCurrentFavorite =
    favoriteTicket !== null &&
    selected.length === LOTTO_PICK_COUNT &&
    favoriteTicket.every((n, i) => n === selected[i]);

  const topPrize = rewardTable[5] ?? 10000;

  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12 items-start">
      {/* Left: Pneumatic Draw Stage + Tactile 1-30 Ticket Board */}
      <div className="lg:col-span-7 space-y-3.5 sm:space-y-5 rounded-xl border border-[#D6DEE8] bg-white p-3 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
        {/* Live Pneumatic Mixing Chamber & Drawn Chute (Above the Fold) */}
        <div className="relative overflow-hidden rounded-xl border border-[#1E293B] bg-[#070A0F] p-3 sm:p-4">
          {!bgFailed && (
            <img
              src={LOTTO_BG_IMAGE}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setBgFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#070A0F]/85 via-[#070A0F]/75 to-[#070A0F]/95"
          />

          <div className="relative z-10 space-y-3 sm:space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-base font-bold text-white">
                  Lucky Lotto Chamber
                </h2>
                <span className="text-[#94A3B8]">·</span>
                <span className="font-mono-tabular font-semibold text-[#F7B500]">
                  {isDrawing
                    ? `Drawing ${Math.min(LOTTO_PICK_COUNT, revealedCount + 1)} of ${LOTTO_PICK_COUNT}`
                    : latestOutcome
                      ? `${latestOutcome.matchCount} of ${LOTTO_PICK_COUNT} matched`
                      : '5-of-30 Instant Draw'}
                </span>
              </div>

              {/* Draw Speed Segmented Selector */}
              <div
                className="inline-flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5"
                role="group"
                aria-label="Draw reveal speed"
              >
                <button
                  type="button"
                  disabled={isDrawing}
                  onClick={() => setDrawSpeed('standard')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    drawSpeed === 'standard'
                      ? 'bg-white/15 text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  disabled={isDrawing}
                  onClick={() => setDrawSpeed('turbo')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    drawSpeed === 'turbo'
                      ? 'bg-[#159E0D] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  <span>Turbo</span>
                </button>
              </div>
            </div>

            {/* Drum + Dual Ball Track */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center rounded-lg border border-white/10 bg-black/40 p-3.5">
              {/* Pneumatic Glass Sphere */}
              <div className="flex items-center gap-3.5 shrink-0">
                <svg
                  width="86"
                  height="92"
                  viewBox="0 0 90 96"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <defs>
                    <radialGradient id="tumblerGlass" cx="35%" cy="30%" r="68%">
                      <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.24" />
                      <stop offset="62%" stopColor="#0F172A" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#020617" stopOpacity="0.9" />
                    </radialGradient>
                    <linearGradient id="brassBase" x1="0" x2="1" y1="0" y2="0">
                      <stop offset="0%" stopColor="#475569" />
                      <stop offset="50%" stopColor="#94A3B8" />
                      <stop offset="100%" stopColor="#334155" />
                    </linearGradient>
                  </defs>

                  {/* Exit Chute & Base Pedestal */}
                  <rect x="26" y="79" width="38" height="10" rx="3" fill="url(#brassBase)" />
                  <rect x="37" y="72" width="16" height="9" rx="2" fill="#1E293B" stroke="#64748B" strokeWidth="1" />

                  {/* Glass Drum */}
                  <circle
                    cx="45"
                    cy="42"
                    r="36"
                    fill="url(#tumblerGlass)"
                    stroke="#94A3B8"
                    strokeOpacity="0.5"
                    strokeWidth="2"
                  />

                  {/* Air Jet Turbulence Arcs during active draw */}
                  {isDrawing && !reducedMotion && (
                    <g stroke="#38BDF8" strokeOpacity="0.32" strokeWidth="1.2" fill="none">
                      <path d="M 32 72 Q 26 52 34 32" strokeDasharray="3 4" />
                      <path d="M 58 72 Q 64 52 56 32" strokeDasharray="3 4" />
                    </g>
                  )}

                  {/* Tumbling Spheres */}
                  {CHAMBER_SPHERES.map((s) => {
                    const angle = isDrawing
                      ? s.phase + tumblerTimeMs * s.speed * (drawSpeed === 'turbo' ? 1.7 : 1)
                      : s.phase;
                    const bx = 45 + Math.cos(angle) * s.rOffset;
                    const by = 42 + Math.sin(angle * 1.35) * s.rOffset;
                    return (
                      <g key={s.label}>
                        <circle cx={bx} cy={by} r="6.4" fill={s.color} stroke="#0F172A" strokeWidth="0.7" />
                        <circle cx={bx - 1.8} cy={by - 1.8} r="1.9" fill="#FFFFFF" fillOpacity="0.58" />
                        <text
                          x={bx}
                          y={by + 2.2}
                          textAnchor="middle"
                          fontSize="5.2"
                          fontWeight="800"
                          fill="#090D16"
                        >
                          {s.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Glass Highlight Arc */}
                  <path
                    d="M 20 28 A 28 28 0 0 1 54 14"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity="0.38"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </svg>

                <div className="sm:hidden text-xs text-[#CBD5E1] space-y-1">
                  <p className="font-semibold text-white">
                    {isDrawing ? 'Air jets mixing 30 spheres…' : 'Pneumatic Drum Ready'}
                  </p>
                  <p className="text-[#94A3B8]">
                    Matches chime & glow emerald automatically.
                  </p>
                </div>
              </div>

              {/* Dual Ball Comparison Tracks */}
              <div className="flex-1 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C4CBD8]">
                    Your Ticket ({selected.length}/{LOTTO_PICK_COUNT})
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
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
                          size="sm"
                        />
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C4CBD8]">
                    Drawn Spheres
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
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
                          size="sm"
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Subtle Draw Progress Track */}
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-[#16C172] transition-all duration-200"
                style={{
                  width: `${
                    isDrawing
                      ? (revealedCount / LOTTO_PICK_COUNT) * 100
                      : latestOutcome
                        ? 100
                        : (selected.length / LOTTO_PICK_COUNT) * 100
                  }%`,
                  opacity: isDrawing || latestOutcome || selected.length > 0 ? 1 : 0.2,
                }}
              />
            </div>
          </div>
        </div>

        {/* Ticket Header & Smart Quick Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <p className="text-sm font-bold text-[#111827]">
              Select 5 Numbers (1–30)
            </p>
            <p className="text-xs text-[#4B5563]">
              <span className="font-mono-tabular font-bold text-[#159E0D]">
                {selected.length}/{LOTTO_PICK_COUNT} picked
              </span>
              {boardHint ? ` · ${boardHint}` : ' · Tap any number to add or swap'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isDrawing || pausedForBreak}
              onClick={handleQuickPick}
              title="Quick Pick 5 numbers (Q)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#159E0D] bg-[#F0FDF4] px-3 py-2 text-xs font-bold text-[#159E0D] hover:bg-[#159E0D] hover:text-white disabled:opacity-40 min-h-[40px] whitespace-nowrap transition-colors"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quick Pick</span>
            </button>

            {selected.length > 0 && selected.length < LOTTO_PICK_COUNT && (
              <button
                type="button"
                disabled={isDrawing || pausedForBreak}
                onClick={handleFillRemaining}
                title="Randomly fill remaining slots (F)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7] bg-[#F0F9FF] px-3 py-2 text-xs font-bold text-[#0369A1] hover:bg-[#0284C7] hover:text-white disabled:opacity-40 min-h-[40px] whitespace-nowrap transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fill {LOTTO_PICK_COUNT - selected.length}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isDrawing || pausedForBreak}
              onClick={handleHotOrBalancedPick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#374151] hover:border-[#F59E0B] hover:text-[#B45309] disabled:opacity-40 min-h-[40px] whitespace-nowrap transition-colors"
            >
              <Flame className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
              <span>{hotNumbers.size === LOTTO_PICK_COUNT ? 'Hot 5' : 'Balanced'}</span>
            </button>

            {(selected.length === LOTTO_PICK_COUNT || favoriteTicket) && (
              <button
                type="button"
                disabled={isDrawing || pausedForBreak}
                onClick={handleToggleFavorite}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40 min-h-[40px] whitespace-nowrap transition-colors ${
                  isCurrentFavorite
                    ? 'border-[#159E0D] bg-[#F0FDF4] text-[#159E0D]'
                    : 'border-[#D1D8E2] bg-[#F8FAFC] text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D]'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {selected.length === LOTTO_PICK_COUNT
                    ? isCurrentFavorite
                      ? 'Saved'
                      : 'Save Pick'
                    : 'Load Saved'}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={isDrawing || selected.length === 0}
              onClick={handleClear}
              title="Clear ticket (C)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#4B5563] hover:text-[#111827] disabled:opacity-40 min-h-[40px] whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* 1-30 Tactile Number Grid with Post-Draw Match & Drawn Indicators */}
        <div
          role="group"
          aria-label="Lotto numbers 1 to 30"
          className="grid grid-cols-6 gap-1.5 sm:gap-2"
        >
          {ALL_NUMBERS.map((num) => {
            const isSelected = selected.includes(num);
            const isDrawnVisible = visibleDrawnNumbers.includes(num);
            const isMatchedVisible = isSelected && isDrawnVisible;
            const isHot = hotNumbers.has(num);

            let tileClass =
              'border-[#D1D8E2] bg-[#F8FAFC] text-[#111827] hover:border-[#159E0D] hover:bg-[#F0FDF4]';
            if (isMatchedVisible) {
              tileClass =
                'border-[#159E0D] bg-[#159E0D] text-white ring-2 ring-[#34D399]/60 shadow-sm';
            } else if (isSelected) {
              tileClass =
                'border-[#159E0D] bg-[#159E0D] text-white shadow-xs';
            } else if (isDrawnVisible) {
              tileClass =
                'border-[#F59E0B] bg-[#FFFBEB] text-[#92400E] hover:border-[#159E0D]';
            }

            return (
              <button
                key={num}
                type="button"
                aria-pressed={isSelected}
                disabled={isDrawing || pausedForBreak}
                onClick={() => toggleNumber(num)}
                className={`relative flex flex-col items-center justify-center rounded-lg border py-2 font-mono-tabular text-sm font-bold transition-all duration-150 min-h-[46px] ${tileClass} disabled:opacity-50`}
              >
                <span>{num}</span>

                {isMatchedVisible && (
                  <Check
                    aria-label="Matched drawn number"
                    className="absolute right-1 top-1 h-3.5 w-3.5 text-white"
                  />
                )}

                {!isSelected && isDrawnVisible && (
                  <span
                    title="Drawn in current/latest round"
                    className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#D97706]"
                  />
                )}

                {isHot && (
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 h-0.5 w-4 rounded-full ${
                      isSelected ? 'bg-white/75' : 'bg-[#F59E0B]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Mobile Instant Draw Bar right below the number grid — no scrolling required */}
        <div className="lg:hidden space-y-2 pt-1.5">
          {selected.length === LOTTO_PICK_COUNT ? (
            <div className="grid grid-cols-12 gap-2.5">
              <button
                type="button"
                onClick={() => void runDrawWithNumbers(selected)}
                disabled={isDrawing || pausedForBreak || entryCost > balance}
                className="spinx-cta-primary col-span-7 inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[52px] whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                <span>
                  {pausedForBreak
                    ? 'Paused'
                    : isDrawing
                      ? 'Drawing…'
                      : latestOutcome
                        ? 'Replay & Draw'
                        : 'Run Draw'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleQuickPickAndDraw}
                disabled={isDrawing || pausedForBreak || entryCost > balance}
                className="spinx-cta-secondary col-span-5 inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-3 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[52px] whitespace-nowrap"
              >
                <Shuffle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>New & Draw</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleQuickPickAndDraw}
              disabled={isDrawing || pausedForBreak || entryCost > balance}
              className="spinx-cta-primary flex w-full items-center justify-between gap-2.5 rounded-xl px-4 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[52px] whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Shuffle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {pausedForBreak
                    ? 'Paused for Break'
                    : isDrawing
                      ? 'Drawing Spheres…'
                      : 'Quick Pick & Draw'}
                </span>
              </span>
              {!pausedForBreak && !isDrawing && (
                <span className="font-mono-tabular text-xs font-extrabold text-[#DCFCE7] shrink-0">
                  Top {topPrize.toLocaleString()}
                </span>
              )}
            </button>
          )}
          {!isDrawing && (errorMsg || latestOutcome) && (
            <p
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                errorMsg
                  ? 'bg-[#FEF2F2] text-[#DC2626]'
                  : latestOutcome && latestOutcome.netChange > 0
                    ? 'bg-[#F0FDF4] text-[#159E0D]'
                    : 'bg-[#F8FAFC] text-[#4B5563]'
              }`}
            >
              {errorMsg
                ? errorMsg
                : latestOutcome
                  ? `${latestOutcome.matchCount} ${latestOutcome.matchCount === 1 ? 'match' : 'matches'} · Return ${latestOutcome.demoReturn.toLocaleString()} Ksh`
                  : ''}
            </p>
          )}
        </div>

        {/* Clean Unboxed Board Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF0F4] pt-2.5 text-[11px] text-[#6B7280]">
          <span>
            Selected: green · Drawn match: check · Missed draw: amber border
            {hotNumbers.size > 0 ? ' · Hot: amber bar' : ''}
          </span>
          <span className="hidden sm:inline font-mono-tabular">
            Q Quick Pick · F Fill · Space Draw
          </span>
        </div>
      </div>

      {/* Right: Sticky White Lotto Slip */}
      <div className="lg:col-span-5 lg:sticky lg:top-20 overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
        <div className="flex items-center justify-between bg-[#159E0D] px-5 py-3 text-white">
          <h3 className="font-display text-base font-bold">Lotto Slip</h3>
          <span className="font-mono-tabular text-xs font-bold text-white/95">
            Top Prize {topPrize.toLocaleString()} Ksh
          </span>
        </div>

        <div className="p-5 space-y-4">
          {/* Selected Numbers Summary Row */}
          <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#4B5563]">Active Ticket</span>
              <span className="font-mono-tabular font-bold text-[#111827]">
                {entryCost === 0
                  ? 'Free entry (0 Ksh)'
                  : `Entry ${entryCost.toLocaleString()} Ksh`}
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-5 gap-1.5">
              {Array.from({ length: LOTTO_PICK_COUNT }).map((_, i) => {
                const num = selected[i];
                const isHit =
                  num !== undefined && visibleMatchedNumbers.includes(num);
                return (
                  <div
                    key={i}
                    className={`flex h-9 items-center justify-center rounded-md border font-mono-tabular text-xs font-extrabold ${
                      isHit
                        ? 'border-[#159E0D] bg-[#159E0D] text-white'
                        : num !== undefined
                          ? 'border-[#159E0D]/40 bg-[#F0FDF4] text-[#159E0D]'
                          : 'border-dashed border-[#CBD5E1] bg-white text-[#94A3B8]'
                    }`}
                  >
                    {num ?? '–'}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 1-Click Play Buttons */}
          <div className="space-y-2.5">
            {selected.length === LOTTO_PICK_COUNT ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <button
                  type="button"
                  onClick={() => void runDrawWithNumbers(selected)}
                  disabled={isDrawing || pausedForBreak || entryCost > balance}
                  className="spinx-cta-primary sm:col-span-7 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm sm:text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[54px] whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                  <span>
                    {pausedForBreak
                      ? 'Paused'
                      : isDrawing
                        ? 'Drawing…'
                        : latestOutcome
                          ? 'Replay & Draw'
                          : 'Run Draw'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleQuickPickAndDraw}
                  disabled={isDrawing || pausedForBreak || entryCost > balance}
                  className="spinx-cta-secondary sm:col-span-5 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-3 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[54px] whitespace-nowrap"
                >
                  <Shuffle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>New Pick & Draw</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleQuickPickAndDraw}
                disabled={isDrawing || pausedForBreak || entryCost > balance}
                className="spinx-cta-primary flex w-full items-center justify-between gap-2.5 rounded-xl px-5 py-3.5 text-sm sm:text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[54px] whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Shuffle className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {pausedForBreak
                      ? 'Paused for Break'
                      : isDrawing
                        ? 'Drawing Spheres…'
                        : 'Quick Pick & Draw'}
                  </span>
                </span>
                {!pausedForBreak && !isDrawing && (
                  <span className="font-mono-tabular text-xs font-extrabold text-[#DCFCE7] shrink-0">
                    Win {topPrize.toLocaleString()}
                  </span>
                )}
              </button>
            )}
          </div>

          <ResultMessage
            outcome={resultOutcome}
            headline={
              isDrawing
                ? 'Drawing spheres…'
                : latestOutcome
                  ? `${latestOutcome.matchCount} ${latestOutcome.matchCount === 1 ? 'Match' : 'Matches'}`
                  : 'Ready to play'
            }
            detail={
              isDrawing
                ? `Revealed ${revealedCount} of ${LOTTO_PICK_COUNT} spheres from the mixing drum.`
                : latestOutcome
                  ? `Drawn: ${latestOutcome.drawNumbers.join(', ')} · Reward ${latestOutcome.demoReturn.toLocaleString()} Ksh`
                  : 'Tap 5 numbers on the grid or hit Quick Pick & Draw for an instant round.'
            }
            netChange={!isDrawing ? latestOutcome?.netChange : undefined}
            error={errorMsg}
          />

          {/* Segmented Slip Info Tabs */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F1F5F9] p-1">
              <button
                type="button"
                onClick={() => setSlipTab('payouts')}
                className={`rounded-md py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  slipTab === 'payouts'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                Payout Tiers
              </button>
              <button
                type="button"
                onClick={() => setSlipTab('history')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  slipTab === 'history'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Recent ({parsedHistory.length})</span>
              </button>
            </div>

            {slipTab === 'payouts' ? (
              <div className="rounded-xl border border-[#E2E7EE] bg-[#F8FAFC] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-bold text-[#111827]">
                    Reward Table
                  </h4>
                  <span className="text-[11px] font-medium text-[#6B7280]">
                    2+ matches win
                  </span>
                </div>
                <table className="mt-2.5 w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E7EE] text-left text-[#6B7280]">
                      <th className="pb-2 font-semibold">Matches</th>
                      <th className="pb-2 text-right font-semibold">Return</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF0F4]">
                    {[5, 4, 3, 2, 1, 0].map((matches) => {
                      const isHit = !isDrawing && latestOutcome?.matchCount === matches;
                      return (
                        <tr
                          key={matches}
                          className={
                            isHit
                              ? 'text-[#159E0D] font-bold bg-[#F0FDF4]'
                              : 'text-[#111827]'
                          }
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
            ) : (
              <div className="rounded-xl border border-[#E2E7EE] bg-[#F8FAFC] p-3.5">
                {parsedHistory.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#6B7280]">
                    No completed Lotto draws yet. Run a draw to inspect numbers and replay tickets.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E2E7EE] max-h-64 overflow-y-auto pr-0.5">
                    {parsedHistory.map((item) => {
                      const canReplay = item.selectedNumbers.length === LOTTO_PICK_COUNT;
                      return (
                        <li key={item.roundId} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono-tabular font-bold text-[#111827]">
                              {item.matchCount} {item.matchCount === 1 ? 'match' : 'matches'} ·{' '}
                              <span
                                className={
                                  item.payout > 0 ? 'text-[#159E0D]' : 'text-[#6B7280]'
                                }
                              >
                                {item.payout > 0
                                  ? `+${item.payout.toLocaleString()} Ksh`
                                  : '0 Ksh'}
                              </span>
                            </span>
                            {canReplay && (
                              <button
                                type="button"
                                disabled={isDrawing || pausedForBreak}
                                onClick={() => {
                                  setErrorMsg(null);
                                  setSelectionOrder(item.selectedNumbers);
                                  setBoardHint(
                                    `Loaded ticket: ${item.selectedNumbers.join(', ')}`
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded border border-[#D1D8E2] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] disabled:opacity-45"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                <span>Load</span>
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular">
                            <span className="text-[#6B7280]">Drawn:</span>
                            {item.drawNumbers.map((n) => {
                              const hit = item.matchedNumbers.includes(n);
                              return (
                                <span
                                  key={n}
                                  className={
                                    hit
                                      ? 'font-extrabold text-[#159E0D] underline decoration-2 underline-offset-2'
                                      : 'text-[#334155]'
                                  }
                                >
                                  {n}
                                </span>
                              );
                            })}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-[#EDF0F4] pt-3 text-xs text-[#6B7280] flex items-center justify-between gap-4">
            <span>Virtual Ksh rewards · No cash value</span>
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

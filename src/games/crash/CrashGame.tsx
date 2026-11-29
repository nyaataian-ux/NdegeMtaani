import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Gauge, HandCoins, Plane, Play, Target, TrendingUp } from 'lucide-react';
import type { PublicCrashRound } from '../../api/spinxClient';
import { ResultMessage } from '../../components/ResultMessage';
import { StakeSelector } from '../../components/StakeSelector';
import type { ActivityRecord, NavRoute, RoundOutcome } from '../../types';
import {
  playCrashBoom,
  playMilestoneCue,
  playTakeoffWhoosh,
  playWinChime,
  startFlightEngineSound,
  stopFlightEngineSound,
  updateFlightEngineSound,
} from '../../utils/soundFx';
import { MIN_DEMO_STAKE, validateStake } from '../../wallet/demoWallet';
import {
  calculateCrashReturn,
  MIN_AUTO_CASHOUT,
  multiplierAtElapsedMs,
  validateAutoCashOut,
} from './crashEngine';
import { getCrashSkyTheme } from './crashSky';

interface CrashGameProps {
  balance: number;
  recentRounds: ActivityRecord[];
  initialActiveCrash: PublicCrashRound | null;
  pausedForBreak: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  onStartCrashRound: (
    stake: number,
    autoCashOut: number | null
  ) => Promise<{ ok: true; round: PublicCrashRound } | { ok: false; error: string }>;
  onTickCrashRound: () => Promise<
    { ok: true; round: PublicCrashRound | null; settled: boolean } | { ok: false; error: string }
  >;
  onCashoutCrashRound: () => Promise<
    { ok: true; round: PublicCrashRound } | { ok: false; error: string }
  >;
  onNavigate: (route: NavRoute) => void;
  onActiveStateChange?: (isActive: boolean) => void;
  externalStake?: number;
  onExternalStakeChange?: (stake: number) => void;
}

const MILESTONES = [1.5, 2, 5, 10];

const SKY_STARS = [
  { x: 118, y: 36, r: 1.2 },
  { x: 196, y: 24, r: 1.0 },
  { x: 282, y: 52, r: 1.4 },
  { x: 356, y: 28, r: 1.0 },
  { x: 438, y: 46, r: 1.3 },
  { x: 516, y: 22, r: 1.1 },
  { x: 594, y: 58, r: 1.1 },
  { x: 162, y: 82, r: 0.9 },
  { x: 398, y: 74, r: 1.1 },
  { x: 638, y: 40, r: 1.2 },
];

const SPEED_STREAKS = [
  { x: 120, y: 74, len: 64 },
  { x: 260, y: 128, len: 82 },
  { x: 410, y: 88, len: 70 },
  { x: 540, y: 158, len: 94 },
  { x: 185, y: 192, len: 68 },
  { x: 485, y: 214, len: 78 },
  { x: 335, y: 58, len: 62 },
];

const CHART_ORIGIN_X = 68;
const CHART_BASE_Y = 278;
const CHART_TOP_Y = 104;

function progressForMultiplier(mult: number): number {
  return Math.max(0, Math.min(1, Math.log(Math.max(1, mult)) / Math.log(10)));
}

function yForMultiplier(mult: number): number {
  const ratio = progressForMultiplier(mult);
  return CHART_BASE_Y - ratio * (CHART_BASE_Y - CHART_TOP_Y);
}

function GoldCoin({
  cx,
  cy,
  rx = 12,
  ry = 4.5,
  tilt = 0,
}: {
  cx: number;
  cy: number;
  rx?: number;
  ry?: number;
  tilt?: number;
}) {
  return (
    <g transform={`translate(${cx}, ${cy}) rotate(${tilt})`}>
      <path
        d={`M ${-rx} 0 L ${-rx} 4.5 A ${rx} ${ry} 0 0 0 ${rx} 4.5 L ${rx} 0 Z`}
        fill="url(#ndegeCoinEdge)"
        stroke="#78350F"
        strokeWidth="0.7"
      />
      <ellipse
        cx="0"
        cy="0"
        rx={rx}
        ry={ry}
        fill="url(#ndegeCoinFace)"
        stroke="#FEF08A"
        strokeWidth="0.8"
      />
      <ellipse
        cx="0"
        cy="0"
        rx={rx * 0.72}
        ry={ry * 0.68}
        fill="none"
        stroke="#B45309"
        strokeOpacity="0.55"
        strokeWidth="0.7"
      />
    </g>
  );
}

export function CrashGame({
  balance,
  recentRounds,
  initialActiveCrash,
  pausedForBreak,
  reducedMotion,
  soundEnabled,
  onStartCrashRound,
  onTickCrashRound,
  onCashoutCrashRound,
  onNavigate,
  onActiveStateChange,
  externalStake,
  onExternalStakeChange,
}: CrashGameProps) {
  const [stakeInput, setStakeInput] = useState(() =>
    externalStake !== undefined ? String(externalStake) : '100'
  );

  useEffect(() => {
    if (externalStake !== undefined && Number(stakeInput) !== externalStake) {
      setStakeInput(String(externalStake));
    }
  }, [externalStake]); // eslint-disable-line react-hooks/exhaustive-deps
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [autoInput, setAutoInput] = useState('2.00');
  const [activeRound, setActiveRound] = useState<PublicCrashRound | null>(
    () => initialActiveCrash
  );
  const [displayMultiplier, setDisplayMultiplier] = useState(
    () => initialActiveCrash?.currentMultiplier ?? 1.0
  );
  const [animTimeMs, setAnimTimeMs] = useState(0);
  const [crashAgeMs, setCrashAgeMs] = useState(0);
  const [cashoutAgeMs, setCashoutAgeMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [skyNow, setSkyNow] = useState<Date>(() => new Date());
  const [isCashingOut, setIsCashingOut] = useState(false);
  const [lastResult, setLastResult] = useState<{
    outcome: RoundOutcome;
    headline: string;
    detail: string;
    netChange: number;
  } | null>(null);

  // Sync sky lighting to local real-world time of day
  useEffect(() => {
    const id = window.setInterval(() => {
      setSkyNow(new Date());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const skyTheme = useMemo(() => getCrashSkyTheme(skyNow), [skyNow]);

  const settledGuardRef = useRef<Set<string>>(new Set());
  const roundRef = useRef<PublicCrashRound | null>(initialActiveCrash);
  const crashTimestampRef = useRef<number | null>(null);
  const cashoutTimestampRef = useRef<number | null>(null);
  const lastMilestonePlayedRef = useRef<number>(0);

  const finalizeRound = useCallback(
    (settled: PublicCrashRound) => {
      if (settledGuardRef.current.has(settled.roundId)) return;
      settledGuardRef.current.add(settled.roundId);
      roundRef.current = settled;
      setActiveRound(settled);
      setIsCashingOut(false);
      onActiveStateChange?.(false);
      stopFlightEngineSound();

      const crashPt = settled.crashPoint ?? settled.currentMultiplier;
      const finalMult =
        settled.status === 'CASHED_OUT' && settled.cashoutMultiplier !== null
          ? settled.cashoutMultiplier
          : crashPt;
      setDisplayMultiplier(finalMult);

      if (settled.status === 'CASHED_OUT') {
        cashoutTimestampRef.current = performance.now();
        crashTimestampRef.current = null;
        setCashoutAgeMs(0);
        playWinChime(soundEnabled);
        setLastResult({
          outcome: settled.netChange > 0 ? 'WIN' : 'BREAK_EVEN',
          headline: `Cashed out at ${settled.cashoutMultiplier?.toFixed(2)}×`,
          detail: `Stake ${settled.stake.toLocaleString()} Ksh · Return ${settled.demoReturn.toLocaleString()} Ksh (Flight ended at ${crashPt.toFixed(2)}×)`,
          netChange: settled.netChange,
        });
      } else {
        crashTimestampRef.current = performance.now();
        cashoutTimestampRef.current = null;
        setCrashAgeMs(0);
        playCrashBoom(soundEnabled);
        setLastResult({
          outcome: 'LOSS',
          headline: `Flew away at ${crashPt.toFixed(2)}×`,
          detail: `Stake ${settled.stake.toLocaleString()} Ksh lost before cash-out`,
          netChange: settled.netChange,
        });
      }
    },
    [onActiveStateChange, soundEnabled]
  );

  const resetToIdle = useCallback(() => {
    roundRef.current = null;
    crashTimestampRef.current = null;
    cashoutTimestampRef.current = null;
    lastMilestonePlayedRef.current = 0;
    setActiveRound(null);
    setIsCashingOut(false);
    setDisplayMultiplier(1.0);
    setCrashAgeMs(0);
    setCashoutAgeMs(0);
    setErrorMsg(null);
    setLastResult(null);
    onActiveStateChange?.(false);
    stopFlightEngineSound();
  }, [onActiveStateChange]);

  // Resume active server flight if component mounts mid-round
  useEffect(() => {
    if (
      initialActiveCrash &&
      initialActiveCrash.status === 'RUNNING' &&
      !initialActiveCrash.settled
    ) {
      roundRef.current = initialActiveCrash;
      setActiveRound(initialActiveCrash);
      onActiveStateChange?.(true);
    }
  }, [initialActiveCrash, onActiveStateChange]);

  // Ensure engine sound cleanly tracks soundEnabled / running state & stops on unmount
  useEffect(() => {
    const running = activeRound?.status === 'RUNNING' && !activeRound.settled;
    if (running && soundEnabled) {
      startFlightEngineSound(true);
    } else {
      stopFlightEngineSound();
    }
    return () => {
      stopFlightEngineSound();
    };
  }, [activeRound?.roundId, activeRound?.status, activeRound?.settled, soundEnabled]);

  // Idle / Post-Flight animation loop
  useEffect(() => {
    if (reducedMotion) return;
    if (activeRound?.status === 'RUNNING') return;

    let rafId = 0;
    const start = performance.now();
    const tickIdle = (now: number) => {
      setAnimTimeMs(now - start);
      if (crashTimestampRef.current !== null) {
        setCrashAgeMs(Math.min(2200, now - crashTimestampRef.current));
      }
      if (cashoutTimestampRef.current !== null) {
        setCashoutAgeMs(Math.min(1800, now - cashoutTimestampRef.current));
      }
      rafId = window.requestAnimationFrame(tickIdle);
    };
    rafId = window.requestAnimationFrame(tickIdle);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeRound?.status, reducedMotion]);

  // Active 60fps flight physics + authoritative server tick poll
  useEffect(() => {
    if (!activeRound || activeRound.status !== 'RUNNING' || activeRound.settled) {
      return;
    }

    let cancelled = false;
    let rafId = 0;

    const step = () => {
      if (cancelled) return;
      const current = roundRef.current;
      if (!current || current.status !== 'RUNNING' || current.settled) return;

      const elapsed = Math.max(0, Date.now() - current.startedAtMs);
      const mult = multiplierAtElapsedMs(elapsed);
      setDisplayMultiplier(mult);
      setAnimTimeMs(elapsed);

      if (soundEnabled) {
        updateFlightEngineSound(true, mult);
        for (const m of MILESTONES) {
          if (mult >= m && lastMilestonePlayedRef.current < m) {
            lastMilestonePlayedRef.current = m;
            playMilestoneCue(true);
          }
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(step);
    }

    const pollServer = async () => {
      if (cancelled) return;
      const current = roundRef.current;
      if (!current || current.status !== 'RUNNING' || current.settled) return;
      const res = await onTickCrashRound();
      if (cancelled || !res.ok) return;
      if (res.settled && res.round) {
        finalizeRound(res.round);
      } else if (res.round === null && !res.settled) {
        resetToIdle();
      } else if (res.round && reducedMotion) {
        setDisplayMultiplier(res.round.currentMultiplier);
      }
    };

    const pollInterval = window.setInterval(() => {
      void pollServer();
    }, 150);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearInterval(pollInterval);
    };
  }, [
    activeRound?.roundId,
    activeRound?.status,
    finalizeRound,
    onTickCrashRound,
    reducedMotion,
    resetToIdle,
    soundEnabled,
  ]);

  const handleStartRound = useCallback(async () => {
    if (pausedForBreak) return;
    if (roundRef.current && roundRef.current.status === 'RUNNING') return;

    setErrorMsg(null);
    const parsedStake = Number(stakeInput);
    const stakeCheck = validateStake(parsedStake, balance, false);
    if (!stakeCheck.valid) {
      setErrorMsg(stakeCheck.error ?? 'Invalid Ksh stake.');
      return;
    }

    const autoValue = autoEnabled ? Number(autoInput) : null;
    if (autoEnabled) {
      const autoCheck = validateAutoCashOut(autoValue);
      if (!autoCheck.valid) {
        setErrorMsg(autoCheck.error ?? 'Invalid auto cash-out multiplier.');
        return;
      }
    }

    const started = await onStartCrashRound(parsedStake, autoValue);
    if (!started.ok) {
      if (/already active/i.test(started.error)) {
        const synced = await onTickCrashRound();
        if (synced.ok && synced.settled && synced.round) {
          finalizeRound(synced.round);
          return;
        }
        if (synced.ok && synced.round && synced.round.status === 'RUNNING') {
          roundRef.current = synced.round;
          setActiveRound(synced.round);
          setDisplayMultiplier(synced.round.currentMultiplier);
          onActiveStateChange?.(true);
          setErrorMsg(null);
          return;
        }
      }
      setErrorMsg(started.error);
      return;
    }

    crashTimestampRef.current = null;
    cashoutTimestampRef.current = null;
    lastMilestonePlayedRef.current = 0;
    setCrashAgeMs(0);
    setCashoutAgeMs(0);
    playTakeoffWhoosh(soundEnabled);
    roundRef.current = started.round;
    setActiveRound(started.round);
    setDisplayMultiplier(started.round.currentMultiplier);
    setLastResult(null);
    onActiveStateChange?.(true);
  }, [
    autoEnabled,
    autoInput,
    balance,
    finalizeRound,
    onActiveStateChange,
    onStartCrashRound,
    onTickCrashRound,
    pausedForBreak,
    soundEnabled,
    stakeInput,
  ]);

  const handleCashOut = useCallback(async () => {
    const current = roundRef.current;
    if (isCashingOut) return;
    if (!current || current.status !== 'RUNNING' || current.settled) {
      resetToIdle();
      return;
    }

    setIsCashingOut(true);
    const result = await onCashoutCrashRound();
    if (!result.ok) {
      if (/no active/i.test(result.error)) {
        const synced = await onTickCrashRound();
        if (synced.ok && synced.settled && synced.round) {
          finalizeRound(synced.round);
          return;
        }
        resetToIdle();
        return;
      }
      setIsCashingOut(false);
      setErrorMsg(result.error);
      return;
    }

    finalizeRound(result.round);
  }, [finalizeRound, isCashingOut, onCashoutCrashRound, onTickCrashRound, resetToIdle]);

  // Keyboard Spacebar shortcut for rapid Takeoff / Cash Out
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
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
      e.preventDefault();
      const current = roundRef.current;
      if (current && current.status === 'RUNNING' && !current.settled) {
        void handleCashOut();
      } else {
        void handleStartRound();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCashOut, handleStartRound]);

  const isRunning = activeRound?.status === 'RUNNING';
  const isCrashed = activeRound?.status === 'CRASHED';
  const isCashedOut = activeRound?.status === 'CASHED_OUT';

  // Logarithmic multiplier progress [0..1] up to 10x+
  const progressRatio = progressForMultiplier(displayMultiplier);
  const takeoffPhase = activeRound ? Math.min(1, progressRatio / 0.055) : 0;
  const climbProgress = activeRound
    ? Math.max(0, (progressRatio - 0.055) / 0.945)
    : 0;
  const gearExtension = !activeRound
    ? 1
    : isCrashed
      ? 0
      : Math.max(0, 1 - Math.max(0, (progressRatio - 0.045) / 0.055));

  // Mathematically aligned flight coordinates & Y-axis altitude ticks
  const cruiseTurbulenceY =
    isRunning && !reducedMotion && progressRatio > 0.06
      ? Math.sin(animTimeMs * 0.0052) * (2.4 + progressRatio * 2.8) +
        Math.cos(animTimeMs * 0.011) * 1.0
      : 0;

  const groundRollX = CHART_ORIGIN_X + 36 + takeoffPhase * 52;
  const groundRollY = CHART_BASE_Y - 6 - Math.pow(takeoffPhase, 2.2) * 8;

  const activePlaneBaseX =
    progressRatio < 0.055
      ? groundRollX
      : CHART_ORIGIN_X + 88 + Math.pow(climbProgress, 0.92) * 432;
  const activePlaneBaseY =
    progressRatio < 0.055
      ? groundRollY
      : yForMultiplier(displayMultiplier) + cruiseTurbulenceY;

  const chartPointX = activeRound ? activePlaneBaseX : 202;
  const chartPointY = activeRound ? activePlaneBaseY : 226;
  const airborneBlend = Math.max(0, Math.min(1, (progressRatio - 0.035) / 0.16));
  const planeBaseX = activeRound
    ? groundRollX + airborneBlend * (Math.min(584, activePlaneBaseX) - groundRollX)
    : 202;
  const planeBaseY = activeRound
    ? groundRollY +
      airborneBlend * (Math.max(106, activePlaneBaseY) - groundRollY) +
      cruiseTurbulenceY * airborneBlend
    : 226;

  // Stall & dive on crash
  const crashDropProgress =
    isCrashed && !reducedMotion ? Math.min(1, crashAgeMs / 1050) : 0;
  const planeX = planeBaseX + crashDropProgress * 54;
  const planeY = planeBaseY + crashDropProgress * crashDropProgress * 98;

  const ctrlX = CHART_ORIGIN_X + (chartPointX - CHART_ORIGIN_X) * 0.56;
  const ctrlY = CHART_BASE_Y - (CHART_BASE_Y - chartPointY) * 0.14;
  const curvePath = `M ${CHART_ORIGIN_X} ${CHART_BASE_Y} Q ${ctrlX} ${ctrlY} ${chartPointX} ${chartPointY}`;
  const areaPath = `${curvePath} L ${chartPointX} ${CHART_BASE_Y} L ${CHART_ORIGIN_X} ${CHART_BASE_Y} Z`;

  // Aerodynamic pitch & bank roll
  const rotationRamp = activeRound ? Math.max(0, (takeoffPhase - 0.35) / 0.65) : 1;
  const turbulencePitch =
    isRunning && !reducedMotion && progressRatio > 0.06
      ? Math.cos(animTimeMs * 0.0062) * 1.8
      : 0;
  const climbPitchDeg = !activeRound
    ? -15
    : isCrashed
      ? 24 + crashDropProgress * 46
      : progressRatio < 0.055
        ? -rotationRamp * 12
        : -12 - Math.min(13, climbProgress * 14) + turbulencePitch;

  const wingRollScale =
    isRunning && !reducedMotion && progressRatio > 0.08
      ? 1 + Math.sin(animTimeMs * 0.0038) * 0.14
      : isCrashed
        ? 0.72
        : 1;

  // Camera shake on >4.5x speed & crash impact
  const crashShakeActive = isCrashed && !reducedMotion && crashAgeMs < 460;
  const crashShakeAmp = crashShakeActive ? (1 - crashAgeMs / 460) * 6.5 : 0;
  const speedShakeAmp =
    isRunning && !reducedMotion && displayMultiplier > 4.5
      ? Math.min(1.6, (displayMultiplier - 4.5) * 0.12)
      : 0;
  const totalShakeAmp = crashShakeAmp + speedShakeAmp;
  const shakeX = totalShakeAmp > 0 ? Math.sin(animTimeMs * 0.19) * totalShakeAmp : 0;
  const shakeY = totalShakeAmp > 0 ? Math.cos(animTimeMs * 0.23) * totalShakeAmp * 0.7 : 0;

  const propellerRotationDeg = reducedMotion
    ? 0
    : (animTimeMs * (isRunning ? 24 : 6)) % 360;

  const altitudeDropPx = activeRound ? climbProgress * 18 : 0;
  const airspeedKts = activeRound ? Math.round(progressRatio * 185) : 0;
  const altitudeFt = activeRound ? Math.round(climbProgress * 12000) : 0;
  const pitchDisplay = (-climbPitchDeg).toFixed(1);

  const cloudSpeed = isRunning ? 0.07 + progressRatio * 0.17 : 0.014;
  const cloudShiftFar = reducedMotion ? 0 : (animTimeMs * cloudSpeed * 0.42) % 760;
  const cloudShiftMid = reducedMotion ? 0 : (animTimeMs * cloudSpeed * 0.85) % 760;
  const cloudShiftNear = reducedMotion ? 0 : (animTimeMs * cloudSpeed * 1.45) % 760;
  const runwayScrollX = reducedMotion ? 0 : (animTimeMs * (isRunning ? 0.34 : 0.04)) % 44;

  const contrailPuffs =
    (isRunning || !activeRound) && !reducedMotion
      ? Array.from({ length: 12 }, (_, i) => {
          const phase = (animTimeMs * (isRunning ? 0.021 : 0.0065) + i * 0.083) % 1;
          const isGroundDust = activeRound && progressRatio < 0.06;
          return {
            cx: -38 - phase * (isGroundDust ? 78 : 128),
            cy:
              (isGroundDust ? 15 : 4) +
              phase * (isGroundDust ? 4 : 22) +
              Math.sin(phase * 7 + i) * 2.8,
            r: 2.8 + phase * (isGroundDust ? 6.5 : 10.5),
            opacity: (1 - phase) * (isRunning ? 0.55 : 0.24),
          };
        })
      : [];

  const cashoutProgress = isCashedOut
    ? reducedMotion
      ? 0.5
      : Math.min(1, cashoutAgeMs / 1500)
    : 0;
  const cashoutCoins = isCashedOut
    ? Array.from({ length: 10 }, (_, idx) => {
        const angle = (-150 + idx * 32) * (Math.PI / 180);
        const radius = 24 + cashoutProgress * (58 + (idx % 3) * 18);
        return {
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius + cashoutProgress * cashoutProgress * 46,
          opacity: Math.max(0, 1 - cashoutProgress * 0.9),
          tilt: idx * 24 + cashoutProgress * 180,
        };
      })
    : [];

  const explosionProgress = isCrashed
    ? reducedMotion
      ? 0.6
      : Math.min(1, crashAgeMs / 1000)
    : 0;
  const sparkAngles = [12, 48, 86, 122, 160, 198, 236, 274, 312, 344];

  const parsedPreviewStake = Number(stakeInput);
  const safePreviewStake =
    Number.isInteger(parsedPreviewStake) && parsedPreviewStake >= MIN_DEMO_STAKE
      ? parsedPreviewStake
      : 100;
  const effectiveStake = activeRound ? activeRound.stake : safePreviewStake;
  const liveReturn = activeRound
    ? calculateCrashReturn(activeRound.stake, displayMultiplier)
    : 0;
  const hudAmount = activeRound
    ? liveReturn
    : calculateCrashReturn(safePreviewStake, displayMultiplier);

  const parsedAutoValue = autoEnabled ? Number(autoInput) : null;
  const validAutoTarget =
    parsedAutoValue !== null && validateAutoCashOut(parsedAutoValue).valid
      ? parsedAutoValue
      : null;
  const autoTargetPayout =
    validAutoTarget !== null ? calculateCrashReturn(effectiveStake, validAutoTarget) : null;
  const autoLineY =
    validAutoTarget !== null && validAutoTarget <= 10 ? yForMultiplier(validAutoTarget) : null;

  const targetProgressPct =
    validAutoTarget !== null && validAutoTarget > 1
      ? Math.max(
          0,
          Math.min(
            100,
            ((Math.log(Math.max(1, displayMultiplier)) / Math.log(validAutoTarget)) * 100)
          )
        )
      : Math.round(progressRatio * 100);

  const recentCrash = recentRounds.slice(0, 8);
  const sessionStats = useMemo(() => {
    let bestMult = 0;
    for (const r of recentRounds) {
      const m =
        typeof r.auditDetails?.cashoutMultiplier === 'number'
          ? Number(r.auditDetails.cashoutMultiplier)
          : 0;
      if (r.outcome === 'WIN' && m > bestMult) {
        bestMult = m;
      }
    }
    const last = recentRounds[0] ?? null;
    return {
      count: recentRounds.length,
      bestMult: bestMult > 0 ? `${bestMult.toFixed(2)}×` : '—',
      lastLabel: last
        ? typeof last.auditDetails?.crashPoint === 'number'
          ? `${Number(last.auditDetails.crashPoint).toFixed(2)}×`
          : last.resultSummary
        : '—',
    };
  }, [recentRounds]);

  const statusLabel = isRunning
    ? 'IN FLIGHT'
    : isCrashed
      ? 'FLEW AWAY'
      : isCashedOut
        ? 'CASHED OUT'
        : 'READY FOR TAKEOFF';

  // Real-life daylight/night sky synced to current local clock
  const stageSkyStyle = useMemo(
    () => ({
      background: `linear-gradient(180deg, ${skyTheme.skyTop} 0%, ${skyTheme.skyMid} 54%, ${skyTheme.skyHorizon} 100%)`,
    }),
    [skyTheme.skyHorizon, skyTheme.skyMid, skyTheme.skyTop]
  );

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:gap-5 lg:grid-cols-12 items-start">
      {/* Left Top: Ndege Mtaani Flight Arena */}
      <div className="order-1 lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-1 rounded-xl border border-[#D6DEE8] bg-white p-3 sm:p-5 shadow-xs">
        {/* Arena Header + Recent Crash History */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#111827]">
              Ndege Mtaani
            </h2>
            <p className="hidden sm:block mt-0.5 text-xs text-[#4B5563]">
              Flight multiplier · Crash point locked server-side before takeoff
            </p>
          </div>

          {recentCrash.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-[#4B5563] overflow-x-auto max-w-full pb-0.5">
              <span className="shrink-0 font-medium text-[#6B7280]">History:</span>
              {recentCrash.map((r, idx) => {
                const pt =
                  typeof r.auditDetails?.crashPoint === 'number'
                    ? Number(r.auditDetails.crashPoint)
                    : null;
                const tierColor =
                  pt !== null && pt >= 5
                    ? 'text-[#B45309]'
                    : r.outcome === 'WIN' || (pt !== null && pt >= 2)
                      ? 'text-[#159E0D]'
                      : 'text-[#DC2626]';
                return (
                  <span key={r.roundId} className="inline-flex items-center gap-2 shrink-0">
                    {idx > 0 && <span aria-hidden="true" className="text-[#CBD5E1]">·</span>}
                    <span className={`font-mono-tabular font-bold ${tierColor}`}>
                      {pt !== null ? `${pt.toFixed(2)}×` : r.resultSummary}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Clean Real-Life Sky Flight Stage */}
        <div
          style={stageSkyStyle}
          className={`relative mt-2.5 sm:mt-4 overflow-hidden rounded-xl border transition-colors ${
            isCrashed
              ? 'border-[#DC2626]/80'
              : isCashedOut
                ? 'border-[#159E0D]'
                : skyTheme.stageBorderClass
          }`}
        >
          {/* Subtle high-altitude darkening & crash alert wash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background: isCrashed
                ? 'radial-gradient(ellipse at 55% 45%, rgba(185,28,28,0.42) 0%, rgba(15,23,42,0.56) 100%)'
                : activeRound && climbProgress > 0.4
                  ? `linear-gradient(180deg, rgba(15,23,42,${Math.min(0.32, (climbProgress - 0.4) * 0.45)}) 0%, rgba(15,23,42,0) 75%)`
                  : 'none',
            }}
          />

          {/* Top HUD Bar: Quiet Time-of-Day Label + Crisp Unobstructed Multiplier Readout */}
          <div className="pointer-events-none relative z-20 flex flex-wrap items-start justify-between gap-3 px-4 pt-3.5 sm:px-5 sm:pt-4">
            <div
              className={`flex items-center gap-2 text-xs font-semibold ${
                skyTheme.isLightSky && !isCrashed ? 'text-[#0F172A]' : 'text-[#F8FAFC]/90'
              }`}
            >
              <span className="font-mono-tabular">{skyTheme.timeFormatted}</span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span>{skyTheme.label}</span>
            </div>

            {/* Clean Non-Blocking Upper Airspace Multiplier HUD */}
            <div className="flex flex-col items-end text-right">
              <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.12em]">
                <span
                  className={
                    isCrashed
                      ? skyTheme.isLightSky
                        ? 'text-[#991B1B]'
                        : 'text-[#FCA5A5]'
                      : isCashedOut
                        ? skyTheme.isLightSky
                          ? 'text-[#065F46]'
                          : 'text-[#86EFAC]'
                        : isRunning
                          ? skyTheme.isLightSky
                            ? 'text-[#065F46]'
                            : 'text-[#4ADE80]'
                          : skyTheme.isLightSky
                            ? 'text-[#0F172A]'
                            : 'text-[#E2E8F0]'
                  }
                >
                  {statusLabel}
                </span>
                {validAutoTarget !== null && (
                  <>
                    <span
                      aria-hidden="true"
                      className={skyTheme.isLightSky && !isCrashed ? 'text-[#0F172A]/35' : 'text-white/30'}
                    >
                      ·
                    </span>
                    <span
                      className={`font-mono-tabular ${
                        skyTheme.isLightSky && !isCrashed ? 'text-[#92400E]' : 'text-[#FDE047]'
                      }`}
                    >
                      AUTO {validAutoTarget.toFixed(2)}×
                    </span>
                  </>
                )}
              </div>

              <div
                className={`mt-0.5 font-mono-tabular text-4xl sm:text-5xl font-black tracking-tight leading-none ${
                  isCrashed
                    ? skyTheme.isLightSky
                      ? 'text-[#B91C1C]'
                      : 'text-[#F87171]'
                    : skyTheme.isLightSky
                      ? 'text-[#052E16]'
                      : displayMultiplier >= 5
                        ? 'text-[#FDE047]'
                        : 'text-[#4ADE80]'
                }`}
              >
                {displayMultiplier.toFixed(2)}×
              </div>

              <div
                className={`mt-1 font-mono-tabular text-xs sm:text-sm font-semibold ${
                  skyTheme.isLightSky && !isCrashed ? 'text-[#0F172A]' : 'text-[#F8FAFC]'
                }`}
              >
                {activeRound ? (
                  <span>
                    {isCrashed ? 'Lost Stake: ' : 'Live Return: '}
                    <strong
                      className={
                        isCrashed
                          ? skyTheme.isLightSky
                            ? 'text-[#991B1B]'
                            : 'text-[#FCA5A5]'
                          : skyTheme.isLightSky
                            ? 'text-[#065F46]'
                            : 'text-[#FDE047]'
                      }
                    >
                      {(isCrashed ? activeRound.stake : hudAmount).toLocaleString()} Ksh
                    </strong>
                  </span>
                ) : (
                  <span className={skyTheme.isLightSky ? 'text-[#1E293B]' : 'text-[#CBD5E1]'}>
                    Stake {safePreviewStake.toLocaleString()} Ksh · Projected{' '}
                    <strong className={skyTheme.isLightSky ? 'text-[#065F46]' : 'text-[#FDE047]'}>
                      {autoTargetPayout
                        ? `${autoTargetPayout.toLocaleString()} Ksh @ ${validAutoTarget?.toFixed(2)}×`
                        : `${hudAmount.toLocaleString()} Ksh`}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <svg
            viewBox="0 0 680 326"
            role="img"
            aria-label={`Ndege Mtaani flight chart showing ${displayMultiplier.toFixed(2)}x multiplier`}
            className="relative z-10 -mt-3 block w-full h-auto"
          >
            <defs>
              <radialGradient id="ndegeSunGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={skyTheme.sunColor} stopOpacity="1" />
                <stop offset="32%" stopColor={skyTheme.sunGlow} stopOpacity="0.65" />
                <stop offset="100%" stopColor={skyTheme.sunGlow} stopOpacity="0" />
              </radialGradient>
              <linearGradient id="ndegeCurveGrad" x1="0" y1="1" x2="1" y2="0">
                <stop
                  offset="0%"
                  stopColor={isCrashed ? '#DC2626' : skyTheme.isLightSky ? '#047857' : '#16A34A'}
                />
                <stop
                  offset="55%"
                  stopColor={
                    isCrashed
                      ? '#EF4444'
                      : displayMultiplier >= 5
                        ? '#D97706'
                        : skyTheme.isLightSky
                          ? '#15803D'
                          : '#22C55E'
                  }
                />
                <stop
                  offset="100%"
                  stopColor={
                    isCrashed
                      ? '#FCA5A5'
                      : displayMultiplier >= 5
                        ? '#FEF08A'
                        : skyTheme.isLightSky
                          ? '#159E0D'
                          : '#86EFAC'
                  }
                />
              </linearGradient>
              <linearGradient id="ndegeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={isCrashed ? '#EF4444' : displayMultiplier >= 5 ? '#F59E0B' : '#22C55E'}
                  stopOpacity="0.26"
                />
                <stop
                  offset="100%"
                  stopColor={isCrashed ? '#EF4444' : '#159E0D'}
                  stopOpacity="0.02"
                />
              </linearGradient>
              <linearGradient id="ndegeHorizonGold" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.15" />
                <stop offset="22%" stopColor="#FDE047" stopOpacity="0.85" />
                <stop offset="50%" stopColor="#FEF9C3" stopOpacity="1" />
                <stop offset="78%" stopColor="#FDE047" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.15" />
              </linearGradient>
              <linearGradient id="ndegeFuselage" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FF5263" />
                <stop offset="38%" stopColor="#DC2626" />
                <stop offset="78%" stopColor="#991B1B" />
                <stop offset="100%" stopColor="#450A0A" />
              </linearGradient>
              <linearGradient id="ndegeWingRed" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F87171" />
                <stop offset="55%" stopColor="#DC2626" />
                <stop offset="100%" stopColor="#7F1D1D" />
              </linearGradient>
              <linearGradient id="ndegeCockpit" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#E0F2FE" />
                <stop offset="45%" stopColor="#38BDF8" />
                <stop offset="100%" stopColor="#082F49" />
              </linearGradient>
              <linearGradient id="ndegeHeadlight" x1="0" y1="0.5" x2="1" y2="0.5">
                <stop offset="0%" stopColor="#FEF9C3" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#FEF9C3" stopOpacity="0" />
              </linearGradient>
              <radialGradient id="ndegeAfterburner" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.95" />
                <stop offset="45%" stopColor="#F97316" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#DC2626" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="ndegeTipGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
                <stop offset="35%" stopColor={isCrashed ? '#F87171' : '#4ADE80'} stopOpacity="0.9" />
                <stop offset="100%" stopColor={isCrashed ? '#EF4444' : '#159E0D'} stopOpacity="0" />
              </radialGradient>
              <linearGradient id="ndegeCoinFace" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FEF08A" />
                <stop offset="45%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#B45309" />
              </linearGradient>
              <linearGradient id="ndegeCoinEdge" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#78350F" />
                <stop offset="50%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#78350F" />
              </linearGradient>
            </defs>

            <g transform={`translate(${shakeX}, ${shakeY})`}>
              {/* Real-life Sun or Moon synced to time of day */}
              {skyTheme.sunVisible && (
                <g transform={`translate(${skyTheme.sunX}, ${skyTheme.sunY})`}>
                  <circle r="54" fill="url(#ndegeSunGlow)" opacity="0.65" />
                  <circle r="15" fill={skyTheme.sunColor} />
                </g>
              )}

              {skyTheme.moonVisible && (
                <g transform={`translate(${skyTheme.moonX}, ${skyTheme.moonY})`} opacity={skyTheme.moonOpacity}>
                  <circle r="14" fill="#F8FAFC" />
                  <circle cx="5" cy="-3" r="12" fill={skyTheme.skyTop} />
                </g>
              )}

              {/* Stars only appear during twilight and night */}
              {skyTheme.starsOpacity > 0.02 && (
                <g opacity={skyTheme.starsOpacity}>
                  {SKY_STARS.map((s, idx) => (
                    <circle
                      key={idx}
                      cx={(s.x - cloudShiftFar * 0.25 + 680) % 680}
                      cy={s.y}
                      r={s.r}
                      fill="#F8FAFC"
                    />
                  ))}
                </g>
              )}

              {/* Clean Layered Clouds */}
              <g opacity={skyTheme.cloudOpacity}>
                {[0, 1].map((rep) => {
                  const offsetX = rep * 760 - cloudShiftFar;
                  return (
                    <g key={rep} transform={`translate(${offsetX}, ${altitudeDropPx * 0.25})`}>
                      <ellipse cx="180" cy="166" rx="88" ry="18" fill={skyTheme.cloudColor} />
                      <ellipse cx="218" cy="157" rx="54" ry="15" fill={skyTheme.cloudHighlight} />
                      <ellipse cx="520" cy="138" rx="92" ry="20" fill={skyTheme.cloudColor} />
                      <ellipse cx="554" cy="129" rx="56" ry="16" fill={skyTheme.cloudHighlight} />
                    </g>
                  );
                })}
              </g>

              <g opacity={skyTheme.cloudOpacity * 0.85}>
                {[0, 1].map((rep) => {
                  const offsetX = rep * 760 - cloudShiftMid;
                  return (
                    <g key={rep} transform={`translate(${offsetX}, ${altitudeDropPx * 0.52})`}>
                      <ellipse cx="145" cy="226" rx="74" ry="16" fill={skyTheme.cloudColor} />
                      <ellipse cx="164" cy="220" rx="48" ry="12" fill={skyTheme.cloudHighlight} />
                      <ellipse cx="475" cy="214" rx="82" ry="17" fill={skyTheme.cloudColor} />
                      <ellipse cx="628" cy="228" rx="64" ry="15" fill={skyTheme.cloudColor} />
                    </g>
                  );
                })}
              </g>

              {/* Wind-Tunnel Speed Streaks */}
              {isRunning && !reducedMotion && progressRatio > 0.14 && (
                <g opacity={Math.min(0.45, (progressRatio - 0.14) * 0.65)}>
                  {SPEED_STREAKS.map((st, idx) => {
                    const sx =
                      (st.x - ((animTimeMs * (0.42 + progressRatio * 0.5)) % 760) + 760) % 760 - 40;
                    const sy = st.y + (idx % 2) * 14;
                    return (
                      <line
                        key={idx}
                        x1={sx}
                        y1={sy}
                        x2={sx + st.len}
                        y2={sy + 14}
                        stroke={skyTheme.isLightSky ? '#FFFFFF' : '#86EFAC'}
                        strokeOpacity="0.45"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    );
                  })}
                </g>
              )}

              {/* Clean Distant Rolling Ridgeline Horizon */}
              <g transform={`translate(0, ${altitudeDropPx * 0.45})`}>
                <path
                  d="M 0 278 L 0 264 Q 95 250 190 262 T 395 256 T 590 261 L 680 256 L 680 278 Z"
                  fill={skyTheme.ridgeColor}
                  fillOpacity="0.58"
                />
              </g>

              {/* Logarithmically aligned Y-axis Multiplier Grid */}
              {[
                { mult: 1.0, label: '1.0×' },
                { mult: 2.0, label: '2.0×' },
                { mult: 5.0, label: '5.0×' },
                { mult: 10.0, label: '10.0×' },
              ].map((tick) => {
                const ty = yForMultiplier(tick.mult);
                return (
                  <g key={tick.label}>
                    <line
                      x1={CHART_ORIGIN_X}
                      y1={ty}
                      x2="642"
                      y2={ty}
                      stroke={skyTheme.isLightSky && !isCrashed ? '#0F172A' : '#ECFDF5'}
                      strokeOpacity={skyTheme.isLightSky && !isCrashed ? '0.13' : '0.09'}
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1={CHART_ORIGIN_X - 5}
                      y1={ty}
                      x2={CHART_ORIGIN_X + 5}
                      y2={ty}
                      stroke={skyTheme.isLightSky && !isCrashed ? '#0F172A' : '#F8FAFC'}
                      strokeOpacity="0.72"
                      strokeWidth="1.4"
                    />
                    <text
                      x={CHART_ORIGIN_X - 11}
                      y={ty + 4}
                      fill={skyTheme.isLightSky && !isCrashed ? '#0F172A' : '#E2E8F0'}
                      fontSize="11"
                      fontWeight="700"
                      textAnchor="end"
                      fontFamily="var(--spinx-font-mono)"
                    >
                      {tick.label}
                    </text>
                  </g>
                );
              })}

              {/* Auto Cash-Out Target Altitude Line */}
              {autoLineY !== null && validAutoTarget !== null && (
                <g>
                  <line
                    x1={CHART_ORIGIN_X}
                    y1={autoLineY}
                    x2="642"
                    y2={autoLineY}
                    stroke="#D97706"
                    strokeOpacity="0.82"
                    strokeWidth="1.5"
                    strokeDasharray="6 4"
                  />
                  <rect
                    x="556"
                    y={autoLineY - 10}
                    width="84"
                    height="18"
                    rx="4"
                    fill="#111827"
                    fillOpacity="0.9"
                    stroke="#FBBF24"
                    strokeOpacity="0.75"
                    strokeWidth="0.9"
                  />
                  <text
                    x="598"
                    y={autoLineY + 2.5}
                    fill="#FDE047"
                    fontSize="9.5"
                    fontWeight="700"
                    textAnchor="middle"
                    fontFamily="var(--spinx-font-mono)"
                  >
                    AUTO {validAutoTarget.toFixed(2)}×
                  </text>
                </g>
              )}

              {/* Left Y-axis + Clean Runway Horizon */}
              <line
                x1={CHART_ORIGIN_X}
                y1="96"
                x2={CHART_ORIGIN_X}
                y2={CHART_BASE_Y}
                stroke={skyTheme.isLightSky && !isCrashed ? '#0F172A' : '#F8FAFC'}
                strokeOpacity={skyTheme.isLightSky && !isCrashed ? '0.62' : '0.8'}
                strokeWidth="1.6"
              />
              <line
                x1={CHART_ORIGIN_X}
                y1={CHART_BASE_Y}
                x2="646"
                y2={CHART_BASE_Y}
                stroke="url(#ndegeHorizonGold)"
                strokeWidth="2.4"
              />

              {/* Subtle Runway Centerline Markers */}
              <g opacity={activeRound && climbProgress > 0.3 ? 0.16 : skyTheme.strobeOpacity}>
                {Array.from({ length: 13 }, (_, idx) => {
                  const rx = 86 + idx * 44 - runwayScrollX;
                  if (rx < 70 || rx > 640) return null;
                  return (
                    <rect
                      key={idx}
                      x={rx}
                      y={CHART_BASE_Y - 1.5}
                      width="14"
                      height="3"
                      rx="1.5"
                      fill={skyTheme.isLightSky ? '#F8FAFC' : '#FEF08A'}
                      fillOpacity="0.7"
                    />
                  );
                })}
              </g>

              {/* Clean Runway Asphalt Floor */}
              <rect
                x="0"
                y={CHART_BASE_Y + 1}
                width="680"
                height="48"
                fill={skyTheme.runwayColor}
                fillOpacity="0.96"
              />
              <ellipse
                cx="340"
                cy="302"
                rx="185"
                ry="16"
                fill={isCrashed ? '#DC2626' : '#22C55E'}
                fillOpacity={skyTheme.isLightSky ? '0.1' : '0.16'}
              />

              {/* Active flight curve + area fill */}
              {activeRound ? (
                <>
                  <path d={areaPath} fill="url(#ndegeAreaGrad)" />
                  <path
                    d={curvePath}
                    fill="none"
                    stroke={isCrashed ? '#F87171' : '#22C55E'}
                    strokeOpacity="0.4"
                    strokeWidth="9"
                    strokeLinecap="round"
                  />
                  <path
                    d={curvePath}
                    fill="none"
                    stroke="url(#ndegeCurveGrad)"
                    strokeWidth="3.8"
                    strokeLinecap="round"
                  />
                  <circle cx={chartPointX} cy={chartPointY} r="13" fill="url(#ndegeTipGlow)" />
                </>
              ) : (
                <>
                  <path
                    d={`M ${CHART_ORIGIN_X} ${CHART_BASE_Y} Q 142 252 202 226`}
                    fill="none"
                    stroke="#22C55E"
                    strokeOpacity="0.36"
                    strokeWidth="8"
                    strokeLinecap="round"
                  />
                  <path
                    d={`M ${CHART_ORIGIN_X} ${CHART_BASE_Y} Q 142 252 202 226`}
                    fill="none"
                    stroke="url(#ndegeCurveGrad)"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <circle cx="202" cy="226" r="11" fill="url(#ndegeTipGlow)" />
                </>
              )}

              {/* Cash-Out Celebration Gold Coin Burst */}
              {isCashedOut && (
                <g transform={`translate(${planeBaseX}, ${planeBaseY})`}>
                  <circle
                    r={18 + cashoutProgress * 55}
                    fill="none"
                    stroke="#4ADE80"
                    strokeWidth={3 * (1 - cashoutProgress)}
                    strokeOpacity={Math.max(0, 1 - cashoutProgress)}
                  />
                  {cashoutCoins.map((c, idx) => (
                    <g key={idx} opacity={c.opacity}>
                      <GoldCoin cx={c.x} cy={c.y} rx={8} ry={3.2} tilt={c.tilt} />
                    </g>
                  ))}
                </g>
              )}

              {/* Crash Shockwave & Sparks */}
              {isCrashed && (
                <g transform={`translate(${planeBaseX}, ${planeBaseY})`}>
                  <circle
                    r={14 + explosionProgress * 54}
                    fill="none"
                    stroke="#F97316"
                    strokeWidth={4 * (1 - explosionProgress)}
                    strokeOpacity={Math.max(0, 1 - explosionProgress)}
                  />
                  <circle
                    r={8 + explosionProgress * 34}
                    fill="none"
                    stroke="#FEF08A"
                    strokeWidth={2.2 * (1 - explosionProgress)}
                    strokeOpacity={Math.max(0, 0.9 - explosionProgress)}
                  />
                  <circle
                    r={28 * (1 - explosionProgress * 0.45)}
                    fill="url(#ndegeAfterburner)"
                    fillOpacity={Math.max(0, 0.95 - explosionProgress)}
                  />
                  {sparkAngles.map((deg, idx) => {
                    const rad = (deg * Math.PI) / 180;
                    const dist = 12 + explosionProgress * (42 + (idx % 3) * 16);
                    return (
                      <circle
                        key={deg}
                        cx={Math.cos(rad) * dist}
                        cy={Math.sin(rad) * dist}
                        r={3 * (1 - explosionProgress * 0.65)}
                        fill={idx % 2 === 0 ? '#FDE047' : '#F87171'}
                        fillOpacity={Math.max(0, 1 - explosionProgress)}
                      />
                    );
                  })}
                </g>
              )}

              {/* Detailed single-engine aircraft */}
              <g transform={`translate(${planeX}, ${planeY}) rotate(${climbPitchDeg}) scale(1.45)`}>
                {contrailPuffs.map((puff, idx) => (
                  <circle
                    key={idx}
                    cx={puff.cx}
                    cy={puff.cy}
                    r={puff.r}
                    fill="#F1F5F9"
                    fillOpacity={puff.opacity}
                  />
                ))}

                {isRunning && !reducedMotion && progressRatio > 0.1 && (
                  <path
                    d={`M -18 31 Q -56 ${34 + Math.sin(animTimeMs * 0.02) * 3} -92 40`}
                    fill="none"
                    stroke="#E2E8F0"
                    strokeOpacity="0.42"
                    strokeWidth="1.5"
                    strokeDasharray="8 5"
                  />
                )}

                {!isCrashed && gearExtension > 0.05 && (
                  <polygon
                    points="45,4 142,-12 142,23"
                    fill="url(#ndegeHeadlight)"
                    opacity={gearExtension * 0.32}
                  />
                )}

                {gearExtension > 0.04 && (
                  <g opacity={Math.min(1, gearExtension * 1.4)}>
                    <line
                      x1="28"
                      y1="7"
                      x2={28 - (1 - gearExtension) * 7}
                      y2={7 + gearExtension * 12}
                      stroke="#94A3B8"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={28 - (1 - gearExtension) * 7}
                      cy={7 + gearExtension * 13}
                      r="2.7"
                      fill="#0F172A"
                      stroke="#64748B"
                      strokeWidth="0.8"
                    />
                    <line
                      x1="-7"
                      y1="7"
                      x2={-10 - (1 - gearExtension) * 8}
                      y2={7 + gearExtension * 13}
                      stroke="#94A3B8"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={-10 - (1 - gearExtension) * 8}
                      cy={7 + gearExtension * 14}
                      r="3.3"
                      fill="#0F172A"
                      stroke="#64748B"
                      strokeWidth="0.9"
                    />
                  </g>
                )}

                <path
                  d="M -38 8 C -15 12 20 12 44 6 L 48 10 C 20 19 -17 18 -38 12 Z"
                  fill="#020617"
                  fillOpacity="0.42"
                  transform="translate(0, 4)"
                />
                <path
                  d={`M -8 -4 L -1 ${-39 * wingRollScale} L 11 ${-42 * wingRollScale} L 17 -4 Z`}
                  fill="url(#ndegeWingRed)"
                  stroke="#450A0A"
                  strokeWidth="1.2"
                />
                <path
                  d={`M -3 -12 L 7 ${-36 * wingRollScale}`}
                  fill="none"
                  stroke="#FCA5A5"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                />

                <path
                  d="M -30 0 L -49 -13 L -40 -15 L -19 -3 Z"
                  fill="#991B1B"
                  stroke="#450A0A"
                  strokeWidth="1"
                />
                <path
                  d="M -36 -3 L -44 -27 L -29 -24 L -17 -3 Z"
                  fill="#B91C1C"
                  stroke="#450A0A"
                  strokeWidth="1.2"
                />
                <circle
                  cx="-37"
                  cy="-24"
                  r="2"
                  fill="#EF4444"
                  fillOpacity={Math.sin(animTimeMs * 0.015) > 0.3 ? 0.98 : 0.25}
                />

                <path
                  d="M -43 4 C -38 -3 -19 -8 8 -8 L 31 -6 Q 41 -4 49 1 L 53 4 L 44 7 Q 24 11 -3 10 L -31 8 Q -40 7 -43 4 Z"
                  fill={isCrashed ? '#7F1D1D' : 'url(#ndegeFuselage)'}
                  stroke="#450A0A"
                  strokeWidth="1.4"
                />
                <path
                  d="M -30 3 C -8 -2 17 -3 42 2"
                  fill="none"
                  stroke="#FCA5A5"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeOpacity="0.78"
                />
                <path
                  d="M -23 6 C -4 9 18 8 37 5"
                  fill="none"
                  stroke="#7F1D1D"
                  strokeWidth="1"
                  strokeOpacity="0.9"
                />
                <path
                  d="M 34 -4 L 34 7 M -20 -6 L -20 8"
                  stroke="#450A0A"
                  strokeWidth="0.8"
                  strokeOpacity="0.68"
                />
                <path
                  d="M 39 1 L 45 2.5"
                  stroke="#1F0404"
                  strokeWidth="0.9"
                  strokeLinecap="round"
                />

                <path
                  d="M 2 -7 Q 8 -17 21 -14 Q 30 -12 35 -5 L 7 -4 Z"
                  fill="url(#ndegeCockpit)"
                  stroke="#082F49"
                  strokeWidth="1.2"
                />
                <path
                  d="M 10 -11 Q 20 -15 28 -9"
                  fill="none"
                  stroke="#E0F2FE"
                  strokeOpacity="0.72"
                  strokeWidth="1.2"
                />
                <circle cx="17" cy="-8.5" r="2.8" fill="#0F172A" fillOpacity="0.72" />
                <path
                  d="M 5 -9 L 15 -12"
                  stroke="#FFFFFF"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeOpacity="0.9"
                />

                <path
                  d={`M -10 3 L -42 ${31 * wingRollScale} L -24 ${36 * wingRollScale} L 20 8 Z`}
                  fill="url(#ndegeWingRed)"
                  stroke="#450A0A"
                  strokeWidth="1.3"
                />
                <path
                  d={`M -23 11 L -35 ${29 * wingRollScale} M -17 12 L 5 10`}
                  fill="none"
                  stroke="#FCA5A5"
                  strokeOpacity="0.72"
                  strokeWidth="0.9"
                />
                <path d="M -39 31 L -25 34" stroke="#7F1D1D" strokeWidth="1.2" />

                <circle
                  cx="-2"
                  cy={-39 * wingRollScale}
                  r="2.5"
                  fill="#EF4444"
                  fillOpacity={0.45 + 0.55 * Math.abs(Math.sin(animTimeMs * 0.014))}
                />
                <circle
                  cx="-37"
                  cy={31 * wingRollScale}
                  r="2.4"
                  fill="#4ADE80"
                  fillOpacity={0.45 + 0.55 * Math.abs(Math.sin(animTimeMs * 0.014))}
                />

                <path
                  d="M 48 0 L 58 3 L 48 6 Z"
                  fill="#E2E8F0"
                  stroke="#334155"
                  strokeWidth="1"
                />
                <g transform={`translate(57, 3) rotate(${propellerRotationDeg})`}>
                  <ellipse
                    cx="0"
                    cy="0"
                    rx="2.2"
                    ry="17"
                    fill="#E2E8F0"
                    fillOpacity={isRunning ? 0.35 : 0.12}
                  />
                  <path
                    d="M -1 -15 Q 2 -18 4 -14 L 2 -3 L -1 -3 Z"
                    fill="#CBD5E1"
                    stroke="#475569"
                    strokeWidth="0.6"
                  />
                  <path
                    d="M 1 15 Q -2 18 -4 14 L -2 3 L 1 3 Z"
                    fill="#CBD5E1"
                    stroke="#475569"
                    strokeWidth="0.6"
                  />
                  <circle cx="0" cy="0" r="3" fill="#F8FAFC" stroke="#334155" strokeWidth="0.8" />
                </g>
              </g>

              {/* Layer 3: Fast Foreground Atmospheric Cloud Wisps */}
              {isRunning && !reducedMotion && progressRatio > 0.2 && (
                <g opacity={Math.min(0.24, (progressRatio - 0.2) * 0.32)}>
                  {[0, 1].map((rep) => {
                    const offsetX = rep * 760 - cloudShiftNear;
                    return (
                      <g key={rep} transform={`translate(${offsetX}, 0)`}>
                        <ellipse cx="190" cy="185" rx="68" ry="11" fill="#E2E8F0" />
                        <ellipse cx="520" cy="122" rx="74" ry="12" fill="#E2E8F0" />
                      </g>
                    );
                  })}
                </g>
              )}
            </g>
          </svg>
        </div>
      </div>

      {/* Left Bottom (Desktop) / Below Slip (Mobile): Cockpit Telemetry & Target Progress */}
      <div className="order-3 lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-2 rounded-xl border border-[#D6DEE8] bg-white p-3.5 sm:p-5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#374151]">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
              <Gauge className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>
                Airspeed <strong className="text-[#111827]">{airspeedKts} kts</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
              <TrendingUp className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>
                Altitude <strong className="text-[#111827]">{altitudeFt.toLocaleString()} ft</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
              <Compass className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>
                Pitch <strong className="text-[#111827]">{pitchDisplay}°</strong>
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono-tabular text-[11px] text-[#4B5563]">
            <Target className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
            <span>
              {validAutoTarget
                ? `Goal ${validAutoTarget.toFixed(2)}× (${Math.round(targetProgressPct)}%)`
                : `Climb ${Math.round(targetProgressPct)}%`}
            </span>
          </div>
        </div>

        {/* Target / Milestone Bar + Projected Return Tiers */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E7EE]">
          <div
            className={`h-full transition-all duration-150 ${
              isCrashed ? 'bg-[#DC2626]' : isCashedOut ? 'bg-[#159E0D]' : 'bg-[#22C55E]'
            }`}
            style={{ width: `${targetProgressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-4 gap-2">
          {MILESTONES.map((m) => {
            const reached = activeRound && !isCrashed && displayMultiplier >= m;
            const tierPayout = calculateCrashReturn(effectiveStake, m);
            return (
              <div
                key={m}
                className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                  reached
                    ? 'border-[#159E0D] bg-[#F0FDF4] text-[#159E0D]'
                    : 'border-[#E2E7EE] bg-[#F8FAFC] text-[#4B5563]'
                }`}
              >
                <div className="font-mono-tabular text-xs font-bold">
                  {m.toFixed(m % 1 === 0 ? 0 : 1)}×
                </div>
                <div className="mt-0.5 font-mono-tabular text-[11px] text-[#6B7280]">
                  {tierPayout.toLocaleString()} Ksh
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right (Desktop) / Immediately Under Flight Screen (Mobile): Ndege Mtaani Slip */}
      <div className="order-2 lg:order-none lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-[76px] overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-xs">
        <div className="flex items-center justify-between bg-[#159E0D] px-4 py-2.5 sm:px-5 sm:py-3.5 text-white">
          <h3 className="font-display text-sm sm:text-base font-bold">Ndege Mtaani Slip</h3>
          <span className="font-mono-tabular text-[11px] sm:text-xs font-semibold text-white/90">
            Space · Takeoff / Cash Out
          </span>
        </div>

        <div className="p-3.5 sm:p-5 flex flex-col gap-3.5 sm:gap-4">
          {/* Unboxed Session Summary Strip */}
          <div className="order-4 lg:order-1 flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF0F4] pb-3 text-xs text-[#4B5563]">
            <span>
              Flights <strong className="font-mono-tabular text-[#111827]">{sessionStats.count}</strong>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span>
              Best Cash-Out{' '}
              <strong className="font-mono-tabular text-[#159E0D]">{sessionStats.bestMult}</strong>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span>
              Last Flight{' '}
              <strong className="font-mono-tabular text-[#111827]">{sessionStats.lastLabel}</strong>
            </span>
          </div>

          <div className="order-2 lg:order-2">
            <StakeSelector
              stakeInput={stakeInput}
              onStakeInputChange={(v) => {
                setErrorMsg(null);
                setStakeInput(v);
                const n = Number(v);
                if (Number.isInteger(n) && n >= MIN_DEMO_STAKE && onExternalStakeChange) {
                  onExternalStakeChange(n);
                }
              }}
              balance={balance}
              disabled={isRunning || pausedForBreak}
            />
          </div>

          {/* Auto Cash-Out Controls */}
          <div className="order-3 lg:order-3 rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="auto-cashout-toggle"
                className="flex items-center gap-2.5 text-xs font-semibold text-[#111827] cursor-pointer"
              >
                <input
                  id="auto-cashout-toggle"
                  type="checkbox"
                  checked={autoEnabled}
                  disabled={isRunning}
                  onChange={(e) => setAutoEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-[#D1D8E2] bg-white accent-[#159E0D]"
                />
                <span>Auto Cash-Out Target</span>
              </label>
              <span className="font-mono-tabular text-[11px] font-medium text-[#4B5563]">
                {autoTargetPayout
                  ? `Target: ${autoTargetPayout.toLocaleString()} Ksh`
                  : `Min ${MIN_AUTO_CASHOUT}×`}
              </span>
            </div>

            {autoEnabled && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <input
                  type="number"
                  aria-label="Auto cash-out multiplier"
                  min={MIN_AUTO_CASHOUT}
                  max={100}
                  step="0.1"
                  disabled={isRunning}
                  value={autoInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setAutoInput(e.target.value);
                  }}
                  className="w-full rounded-lg border border-[#D1D8E2] bg-white px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827] focus:border-[#159E0D] focus:outline-none disabled:opacity-50 min-h-[42px]"
                />
                {['1.50', '2.00', '3.00', '5.00'].map((val) => (
                  <button
                    key={val}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setAutoInput(val)}
                    className={`rounded-lg border px-2 sm:px-2.5 py-2 font-mono-tabular text-xs font-bold min-h-[42px] whitespace-nowrap shrink-0 transition-colors ${
                      autoInput === val
                        ? 'border-[#159E0D] bg-[#159E0D] text-white'
                        : 'border-[#E2E7EE] bg-white text-[#4B5563] hover:text-[#111827]'
                    } disabled:opacity-40`}
                  >
                    {val}×
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Single Dominant Focal Action — First inside slip on mobile! */}
          <div className="order-1 lg:order-4">
            {isRunning ? (
              <button
                type="button"
                onClick={() => void handleCashOut()}
                disabled={isCashingOut}
                className="spinx-cta-gold flex w-full items-center justify-between gap-2.5 rounded-xl px-5 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-60 min-h-[56px] whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <HandCoins className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="font-mono-tabular truncate">
                    {isCashingOut
                      ? 'Settling Cash Out...'
                      : `Cash Out · ${liveReturn.toLocaleString()} Ksh`}
                  </span>
                </span>
                {!isCashingOut && (
                  <span className="font-mono-tabular text-sm font-black tracking-tight shrink-0">
                    {displayMultiplier.toFixed(2)}×
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartRound()}
                disabled={pausedForBreak || balance < MIN_DEMO_STAKE}
                className="spinx-cta-primary flex w-full items-center justify-between gap-2.5 rounded-xl px-5 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[56px] whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  {pausedForBreak ? (
                    <Plane className="h-5 w-5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Play className="h-5 w-5 fill-current shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {pausedForBreak
                      ? 'Paused for Break'
                      : `Take Off · ${safePreviewStake.toLocaleString()} Ksh`}
                  </span>
                </span>
                {!pausedForBreak && (
                  <span className="font-mono-tabular text-xs font-extrabold text-[#DCFCE7] shrink-0">
                    2× = {(safePreviewStake * 2).toLocaleString()}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="order-5">
            <ResultMessage
              outcome={lastResult?.outcome ?? null}
              headline={
                isRunning
                  ? 'Flight active'
                  : lastResult?.headline ?? 'Ready for takeoff'
              }
              detail={
                isRunning
                  ? validAutoTarget
                    ? `Cash out anytime or wait for auto target at ${validAutoTarget.toFixed(2)}×.`
                    : 'Press Cash Out or Spacebar before the plane flies away.'
                  : lastResult?.detail ??
                    'Server locks crash point before takeoff and settles atomically.'
              }
              netChange={lastResult?.netChange}
              error={errorMsg}
            />
          </div>

          <div className="order-6 border-t border-[#EDF0F4] pt-3.5 text-xs text-[#6B7280] flex items-center justify-between gap-4">
            <span>Server-authoritative Ksh · Instant settlement</span>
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

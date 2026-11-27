import { useCallback, useEffect, useRef, useState } from 'react';
import { Compass, Gauge, HandCoins, Plane, Play, TrendingUp } from 'lucide-react';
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
}

const MILESTONES = [1.5, 2, 5, 10];
const CRASH_BG_IMAGE = '/src/assets/images/card_crash_flight_1795808812806.jpg';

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

const HORIZON_LIGHTS = [
  92, 114, 136, 158, 184, 212, 240, 272, 306, 342, 378, 416, 452, 488, 524, 558, 590, 622,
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

function GoldCoin({
  cx,
  cy,
  rx = 16,
  ry = 5.5,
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
        d={`M ${-rx} 0 L ${-rx} 5 A ${rx} ${ry} 0 0 0 ${rx} 5 L ${rx} 0 Z`}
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
}: CrashGameProps) {
  const [stakeInput, setStakeInput] = useState('100');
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
  const [bgFailed, setBgFailed] = useState(false);
  const [isCashingOut, setIsCashingOut] = useState(false);
  const [lastResult, setLastResult] = useState<{
    outcome: RoundOutcome;
    headline: string;
    detail: string;
    netChange: number;
  } | null>(null);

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

  // Idle / Post-Flight animation loop (propeller idle, runway strobes, crash debris & cashout coins)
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
    onActiveStateChange,
    onStartCrashRound,
    pausedForBreak,
    soundEnabled,
    stakeInput,
  ]);

  const handleCashOut = useCallback(async () => {
    const current = roundRef.current;
    if (!current || current.status !== 'RUNNING' || current.settled || isCashingOut) {
      return;
    }

    setIsCashingOut(true);
    const result = await onCashoutCrashRound();
    if (!result.ok) {
      setIsCashingOut(false);
      setErrorMsg(result.error);
      return;
    }

    finalizeRound(result.round);
  }, [finalizeRound, isCashingOut, onCashoutCrashRound]);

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
  const progressRatio = Math.min(1, Math.log(Math.max(1, displayMultiplier)) / Math.log(10));
  const takeoffPhase = activeRound ? Math.min(1, progressRatio / 0.055) : 0;
  const climbProgress = activeRound
    ? Math.max(0, (progressRatio - 0.055) / 0.945)
    : 0;
  // Landing gear retracts smoothly right after liftoff
  const gearExtension = !activeRound
    ? 1
    : isCrashed
      ? 0
      : Math.max(0, 1 - Math.max(0, (progressRatio - 0.045) / 0.055));

  // Runway origin and flight coordinates
  const startX = 68;
  const startY = 286;
  const cruiseTurbulenceY =
    isRunning && !reducedMotion && progressRatio > 0.06
      ? Math.sin(animTimeMs * 0.0052) * (2.6 + progressRatio * 3.0) +
        Math.cos(animTimeMs * 0.011) * 1.1
      : 0;

  // During takeoff roll (progressRatio < 0.055) plane stays on runway before pitching into climb
  const groundRollX = startX + 36 + takeoffPhase * 52;
  const groundRollY = startY - 12 - Math.pow(takeoffPhase, 2.2) * 8;

  const activePlaneBaseX =
    progressRatio < 0.055
      ? groundRollX
      : startX + 88 + Math.pow(climbProgress, 0.92) * 412;
  const activePlaneBaseY =
    progressRatio < 0.055
      ? groundRollY
      : startY - 20 - Math.pow(climbProgress, 0.8) * 184 + cruiseTurbulenceY;

  // Idle parked state showcases plane soaring or poised on approach corridor
  const planeBaseX = activeRound ? activePlaneBaseX : 504;
  const planeBaseY = activeRound ? activePlaneBaseY : 108;

  // Realistic stall & spiral dive when crashed
  const crashDropProgress =
    isCrashed && !reducedMotion ? Math.min(1, crashAgeMs / 1050) : 0;
  const planeX = planeBaseX + crashDropProgress * 54;
  const planeY = planeBaseY + crashDropProgress * crashDropProgress * 104;

  // Bezier trajectory curve following actual liftoff point
  const ctrlX = startX + (planeBaseX - startX) * 0.56;
  const ctrlY = startY - (startY - planeBaseY) * 0.14;
  const curvePath = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${planeBaseX} ${planeBaseY}`;
  const areaPath = `${curvePath} L ${planeBaseX} ${startY} L ${startX} ${startY} Z`;

  // Authentic aerodynamic pitch & bank roll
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

  // Subtle wing banking oscillation (simulates 3D roll perspective)
  const wingRollScale =
    isRunning && !reducedMotion && progressRatio > 0.08
      ? 1 + Math.sin(animTimeMs * 0.0038) * 0.14
      : isCrashed
        ? 0.72
        : 1;

  // Camera micro-shake on high speed (>4.5x) & crash impact recoil
  const crashShakeActive = isCrashed && !reducedMotion && crashAgeMs < 460;
  const crashShakeAmp = crashShakeActive ? (1 - crashAgeMs / 460) * 6.5 : 0;
  const speedShakeAmp =
    isRunning && !reducedMotion && displayMultiplier > 4.5
      ? Math.min(1.6, (displayMultiplier - 4.5) * 0.12)
      : 0;
  const totalShakeAmp = crashShakeAmp + speedShakeAmp;
  const shakeX = totalShakeAmp > 0 ? Math.sin(animTimeMs * 0.19) * totalShakeAmp : 0;
  const shakeY = totalShakeAmp > 0 ? Math.cos(animTimeMs * 0.23) * totalShakeAmp * 0.7 : 0;

  // High-speed 3-blade propeller strobe spin
  const propSpinScale = reducedMotion
    ? 0.85
    : Math.sin(animTimeMs * (isRunning ? 0.115 : 0.038));
  const propSecondaryScale = reducedMotion
    ? 0.5
    : Math.cos(animTimeMs * (isRunning ? 0.115 : 0.038));

  // Altitude camera parallax: skyline & runway drop subtly as aircraft climbs above clouds
  const altitudeDropPx = activeRound ? climbProgress * 18 : 0;
  const airspeedKts = !activeRound
    ? 115
    : Math.round(115 + takeoffPhase * 65 + Math.pow(climbProgress, 0.75) * 410);
  const altitudeFt = !activeRound
    ? 0
    : Math.round(climbProgress * 36500);
  const pitchDisplay = (-climbPitchDeg).toFixed(1);

  // Multi-layer parallax scrolling driven by airspeed
  const cloudSpeed = isRunning ? 0.07 + progressRatio * 0.17 : 0.014;
  const cloudShiftFar = reducedMotion ? 0 : (animTimeMs * cloudSpeed * 0.42) % 760;
  const cloudShiftMid = reducedMotion ? 0 : (animTimeMs * cloudSpeed * 0.85) % 760;
  const cloudShiftNear = reducedMotion ? 0 : (animTimeMs * cloudSpeed * 1.45) % 760;
  const runwayScrollX = reducedMotion ? 0 : (animTimeMs * (isRunning ? 0.34 : 0.04)) % 44;

  // Persistent billowing aerodynamic vapor contrail puffs
  const contrailPuffs =
    (isRunning || !activeRound) && !reducedMotion
      ? Array.from({ length: 12 }, (_, i) => {
          const phase = (animTimeMs * (isRunning ? 0.021 : 0.0065) + i * 0.083) % 1;
          const isGroundDust = activeRound && progressRatio < 0.06;
          return {
            cx: -38 - phase * (isGroundDust ? 78 : 128),
            cy: (isGroundDust ? 15 : 4) + phase * (isGroundDust ? 4 : 22) + Math.sin(phase * 7 + i) * 2.8,
            r: 2.8 + phase * (isGroundDust ? 6.5 : 10.5),
            opacity: (1 - phase) * (isRunning ? 0.55 : 0.24),
          };
        })
      : [];

  // Cashout golden celebration coin shower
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

  // Crash shockwave particles
  const explosionProgress = isCrashed
    ? reducedMotion
      ? 0.6
      : Math.min(1, crashAgeMs / 1000)
    : 0;
  const sparkAngles = [12, 48, 86, 122, 160, 198, 236, 274, 312, 344];

  const liveReturn = activeRound
    ? calculateCrashReturn(activeRound.stake, displayMultiplier)
    : 0;
  const parsedPreviewStake = Number(stakeInput);
  const safePreviewStake =
    Number.isInteger(parsedPreviewStake) && parsedPreviewStake >= MIN_DEMO_STAKE
      ? parsedPreviewStake
      : 100;
  const hudAmount = activeRound
    ? liveReturn
    : calculateCrashReturn(safePreviewStake, displayMultiplier);

  const recentCrash = recentRounds.slice(0, 7);

  const statusLabel = isRunning
    ? 'IN FLIGHT'
    : isCrashed
      ? 'FLEW AWAY'
      : isCashedOut
        ? 'CASHED OUT'
        : 'READY FOR TAKEOFF';

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Left: Ndege Mtaani Stadium Sky Arena */}
      <div className="lg:col-span-7 rounded-xl border border-[#E2E7EE] bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#111827]">
              Ndege Mtaani
            </h2>
            <p className="mt-0.5 text-xs text-[#4B5563]">
              Emerald flight multiplier · Crash point locked server-side before takeoff
            </p>
          </div>
          {recentCrash.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-[#4B5563] overflow-x-auto max-w-full">
              <span className="shrink-0 font-medium">Recent:</span>
              {recentCrash.map((r, idx) => (
                <span key={r.roundId} className="inline-flex items-center gap-2 shrink-0">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span
                    className={`font-mono-tabular font-bold ${
                      r.outcome === 'WIN' ? 'text-[#159E0D]' : 'text-[#DC2626]'
                    }`}
                  >
                    {typeof r.auditDetails?.crashPoint === 'number'
                      ? `${Number(r.auditDetails.crashPoint).toFixed(2)}×`
                      : r.resultSummary}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Ndege Mtaani Visual Stage */}
        <div
          className={`relative mt-4 overflow-hidden rounded-xl border transition-colors ${
            isCrashed
              ? 'border-[#DC2626]/80 bg-[#12070B]'
              : isCashedOut
                ? 'border-[#16C172]/80 bg-[#04110B]'
                : 'border-[#163623] bg-[#040D08]'
          }`}
        >
          {!bgFailed && (
            <img
              src={CRASH_BG_IMAGE}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setBgFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-22 mix-blend-luminosity"
            />
          )}

          {/* Deep emerald-obsidian twilight scrim */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${
              isCrashed
                ? 'bg-[radial-gradient(ellipse_at_52%_48%,rgba(220,38,38,0.3)_0%,rgba(14,7,10,0.92)_68%,#060508_100%)]'
                : 'bg-[radial-gradient(ellipse_at_54%_46%,rgba(21,158,13,0.34)_0%,rgba(6,28,16,0.88)_55%,#030906_100%)]'
            }`}
          />

          {/* Top-left Unboxed Bet Mtaani Logo + Tagline */}
          <div className="pointer-events-none absolute left-4 top-3 z-20 flex flex-col items-start">
            <img
              src="/assets/aistudio/Bet_Mtaani_Crown_Kickoff_Logo_67fafed5.webp"
              alt="Bet Mtaani"
              className="h-11 w-auto sm:h-14 object-contain mix-blend-lighten"
            />
            <span className="mt-0.5 text-[10px] sm:text-[11px] font-bold italic tracking-wide text-[#F8FAFC] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
              Play. Win. Anytime, Anywhere!
            </span>
          </div>

          <svg
            viewBox="0 0 680 350"
            role="img"
            aria-label={`Ndege Mtaani flight chart showing ${displayMultiplier.toFixed(2)}x multiplier`}
            className="relative z-10 block w-full h-auto"
          >
            <defs>
              <linearGradient id="ndegeCurveGrad" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor={isCrashed ? '#F87171' : '#16A34A'} />
                <stop offset="55%" stopColor={isCrashed ? '#EF4444' : '#22C55E'} />
                <stop offset="100%" stopColor={isCrashed ? '#FCA5A5' : '#86EFAC'} />
              </linearGradient>
              <linearGradient id="ndegeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={isCrashed ? '#EF4444' : '#22C55E'}
                  stopOpacity="0.28"
                />
                <stop
                  offset="100%"
                  stopColor={isCrashed ? '#EF4444' : '#159E0D'}
                  stopOpacity="0.02"
                />
              </linearGradient>
              <linearGradient id="ndegeHorizonGold" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.1" />
                <stop offset="22%" stopColor="#FDE047" stopOpacity="0.85" />
                <stop offset="50%" stopColor="#FEF9C3" stopOpacity="1" />
                <stop offset="78%" stopColor="#FDE047" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.1" />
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

            {/* Camera Shake Container for High-Speed Buffet & Crash Impact */}
            <g transform={`translate(${shakeX}, ${shakeY})`}>
              {/* Atmospheric green spotlight beams */}
              <g opacity={isCrashed ? '0.08' : '0.28'}>
                <polygon points="80,0 260,0 410,286 240,286" fill="#22C55E" fillOpacity="0.14" />
                <polygon points="480,0 640,0 500,286 380,286" fill="#4ADE80" fillOpacity="0.12" />
              </g>

              {/* High-altitude starfield brightening as plane ascends */}
              <g opacity={0.35 + progressRatio * 0.52}>
                {SKY_STARS.map((s, idx) => (
                  <circle
                    key={idx}
                    cx={(s.x - cloudShiftFar * 0.25 + 680) % 680}
                    cy={s.y}
                    r={s.r}
                    fill="#ECFDF5"
                  />
                ))}
              </g>

              {/* Layer 1: Distant Cirrus Clouds */}
              <g opacity="0.2">
                {[0, 1].map((rep) => {
                  const offsetX = rep * 760 - cloudShiftFar;
                  return (
                    <g key={rep} transform={`translate(${offsetX}, ${altitudeDropPx * 0.25})`}>
                      <ellipse cx="180" cy="174" rx="88" ry="20" fill="#94A3B8" />
                      <ellipse cx="220" cy="164" rx="52" ry="16" fill="#CBD5E1" />
                      <ellipse cx="520" cy="146" rx="94" ry="22" fill="#94A3B8" />
                      <ellipse cx="556" cy="136" rx="56" ry="17" fill="#CBD5E1" />
                    </g>
                  );
                })}
              </g>

              {/* Layer 2: Mid Cumulus Storm Clouds with Emerald Rim Lighting */}
              <g opacity="0.32">
                {[0, 1].map((rep) => {
                  const offsetX = rep * 760 - cloudShiftMid;
                  return (
                    <g key={rep} transform={`translate(${offsetX}, ${altitudeDropPx * 0.55})`}>
                      <ellipse cx="145" cy="236" rx="76" ry="19" fill="#475569" />
                      <ellipse cx="165" cy="230" rx="52" ry="13" fill="#22C55E" fillOpacity="0.12" />
                      <ellipse cx="475" cy="224" rx="84" ry="20" fill="#475569" />
                      <ellipse cx="630" cy="238" rx="68" ry="18" fill="#334155" />
                    </g>
                  );
                })}
              </g>

              {/* Wind-Tunnel Speed Streaks during active high-velocity flight */}
              {isRunning && !reducedMotion && progressRatio > 0.14 && (
                <g opacity={Math.min(0.45, (progressRatio - 0.14) * 0.65)}>
                  {SPEED_STREAKS.map((st, idx) => {
                    const sx = (st.x - ((animTimeMs * (0.42 + progressRatio * 0.5)) % 760) + 760) % 760 - 40;
                    const sy = st.y + ((idx % 2) * 14);
                    return (
                      <line
                        key={idx}
                        x1={sx}
                        y1={sy}
                        x2={sx + st.len}
                        y2={sy + 14}
                        stroke="#86EFAC"
                        strokeOpacity="0.38"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    );
                  })}
                </g>
              )}

              {/* Distant Nairobi night skyline + warm amber lights + parallax altitude drop */}
              <g transform={`translate(0, ${altitudeDropPx * 0.45})`}>
                <path
                  d="M 68 286 L 68 268 L 122 264 L 155 256 L 195 268 L 240 258 L 285 266 L 340 260 L 390 268 L 450 255 L 510 264 L 570 258 L 620 266 L 642 262 L 642 286 Z"
                  fill="#07130C"
                  fillOpacity="0.82"
                />
                <g opacity="0.65">
                  {HORIZON_LIGHTS.map((lx, idx) => (
                    <circle
                      key={lx}
                      cx={lx}
                      cy={275 + (idx % 3) * 3}
                      r={idx % 2 === 0 ? 1.3 : 0.9}
                      fill="#FDE047"
                      fillOpacity={0.35 + 0.55 * Math.abs(Math.sin(animTimeMs * 0.002 + idx))}
                    />
                  ))}
                </g>
              </g>

              {/* Left Y-axis Multiplier Labels (1.0x, 2.0x, 5.0x, 10.0x) */}
              {[
                { y: 264, label: '1.0x' },
                { y: 214, label: '2.0x' },
                { y: 164, label: '5.0x' },
                { y: 114, label: '10.0x' },
              ].map((line) => (
                <g key={line.label}>
                  <line
                    x1="68"
                    y1={line.y}
                    x2="636"
                    y2={line.y}
                    stroke="#ECFDF5"
                    strokeOpacity="0.09"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <line
                    x1="63"
                    y1={line.y}
                    x2="73"
                    y2={line.y}
                    stroke="#F8FAFC"
                    strokeOpacity="0.75"
                    strokeWidth="1.5"
                  />
                  <text
                    x="57"
                    y={line.y + 4}
                    fill="#F8FAFC"
                    fontSize="11.5"
                    fontWeight="700"
                    textAnchor="end"
                    fontFamily="var(--spinx-font-mono)"
                  >
                    {line.label}
                  </text>
                </g>
              ))}

              {/* Crisp white L-axis + glowing golden runway horizon */}
              <line
                x1="68"
                y1="104"
                x2="68"
                y2="286"
                stroke="#F8FAFC"
                strokeOpacity="0.82"
                strokeWidth="1.8"
              />
              <line
                x1="68"
                y1="286"
                x2="646"
                y2="286"
                stroke="url(#ndegeHorizonGold)"
                strokeWidth="2.6"
              />

              {/* Runway approach strobe markers racing under takeoff */}
              <g opacity={activeRound && climbProgress > 0.3 ? 0.25 : 0.85}>
                {Array.from({ length: 13 }, (_, idx) => {
                  const rx = 86 + idx * 44 - runwayScrollX;
                  if (rx < 70 || rx > 640) return null;
                  const pulse =
                    (Math.floor(animTimeMs / 120) % 13) === idx ? 1 : 0.35;
                  return (
                    <rect
                      key={idx}
                      x={rx}
                      y={284.5}
                      width="14"
                      height="3"
                      rx="1.5"
                      fill="#FEF08A"
                      fillOpacity={pulse}
                    />
                  );
                })}
              </g>

              {/* Reflective dark floor under golden horizon */}
              <rect
                x="0"
                y="287"
                width="680"
                height="63"
                fill="#030A06"
                fillOpacity="0.88"
              />
              <ellipse
                cx="340"
                cy="318"
                rx="185"
                ry="24"
                fill={isCrashed ? '#DC2626' : '#22C55E'}
                fillOpacity="0.16"
              />

              {/* Active emerald flight beam + soft area fill */}
              {activeRound ? (
                <>
                  <path d={areaPath} fill="url(#ndegeAreaGrad)" />
                  <path
                    d={curvePath}
                    fill="none"
                    stroke={isCrashed ? '#F87171' : '#22C55E'}
                    strokeOpacity="0.42"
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
                  <circle cx={planeBaseX} cy={planeBaseY} r="13" fill="url(#ndegeTipGlow)" />
                </>
              ) : (
                <>
                  <path
                    d="M 68 286 Q 138 258 194 234"
                    fill="none"
                    stroke="#22C55E"
                    strokeOpacity="0.38"
                    strokeWidth="8"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 68 286 Q 138 258 194 234"
                    fill="none"
                    stroke="url(#ndegeCurveGrad)"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <circle cx="194" cy="234" r="11" fill="url(#ndegeTipGlow)" />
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

              {/* Crash Explosion Shockwave, Smoke & Debris Sparks */}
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

              {/* Foreground Ultra-Detailed Crimson Aerobatic Aircraft */}
              <g
                transform={`translate(${planeX}, ${planeY}) rotate(${climbPitchDeg}) scale(1.18)`}
              >
                {/* Billowing persistent contrail / runway wheel dust */}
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

                {/* Wingtip vortex hairline stream */}
                {isRunning && !reducedMotion && progressRatio > 0.1 && (
                  <path
                    d={`M -12 22 Q -48 ${24 + Math.sin(animTimeMs * 0.02) * 3} -96 28`}
                    fill="none"
                    stroke="#E2E8F0"
                    strokeOpacity="0.32"
                    strokeWidth="1.2"
                    strokeDasharray="6 4"
                  />
                )}

                {/* Forward landing headlight beam during low-altitude climb & idle */}
                {!isCrashed && gearExtension > 0.05 && (
                  <polygon
                    points="36,4 116,-10 116,18"
                    fill="url(#ndegeHeadlight)"
                    opacity={gearExtension * 0.55}
                  />
                )}

                {/* Afterburner & Mach-diamond exhaust cone */}
                {!isCrashed && (
                  <g>
                    <circle
                      cx="-34"
                      cy="2"
                      r={isRunning ? 16 + Math.sin(animTimeMs * 0.048) * 3.2 : 9}
                      fill="url(#ndegeAfterburner)"
                      fillOpacity={isRunning ? 0.88 : 0.45}
                    />
                    {isRunning && (
                      <path
                        d={`M -26 -2.5 L ${-52 - Math.abs(Math.sin(animTimeMs * 0.065)) * 14} 2 L -26 6.5 Z`}
                        fill="#FEF08A"
                        fillOpacity="0.94"
                      />
                    )}
                  </g>
                )}

                {/* Retractable Tricycle Landing Gear */}
                {gearExtension > 0.04 && (
                  <g opacity={Math.min(1, gearExtension * 1.4)}>
                    {/* Nose strut & tire */}
                    <line
                      x1="20"
                      y1="8"
                      x2={20 - (1 - gearExtension) * 8}
                      y2={8 + gearExtension * 9}
                      stroke="#94A3B8"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={20 - (1 - gearExtension) * 8}
                      cy={8 + gearExtension * 10}
                      r="2.4"
                      fill="#0F172A"
                      stroke="#64748B"
                      strokeWidth="0.7"
                    />
                    {/* Main wing gear strut & wheel */}
                    <line
                      x1="2"
                      y1="8"
                      x2={-2 - (1 - gearExtension) * 10}
                      y2={8 + gearExtension * 10}
                      stroke="#94A3B8"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={-2 - (1 - gearExtension) * 10}
                      cy={8 + gearExtension * 11}
                      r="3.2"
                      fill="#0F172A"
                      stroke="#64748B"
                      strokeWidth="0.8"
                    />
                  </g>
                )}

                {/* Far Upper Wing */}
                <path
                  d={`M -4 -3 L 10 ${-24 * wingRollScale} L 21 ${-22 * wingRollScale} L 10 -2 Z`}
                  fill="url(#ndegeWingRed)"
                  stroke="#2D0707"
                  strokeWidth="1"
                />

                {/* Vertical Tail Fin, Rudder & Anti-Collision Red Strobe */}
                <path
                  d="M -30 -2 L -39 -20 L -25 -18 L -14 -2 Z"
                  fill="#B91C1C"
                  stroke="#2D0707"
                  strokeWidth="1.1"
                />
                <circle
                  cx="-32"
                  cy="-19"
                  r="1.9"
                  fill="#EF4444"
                  fillOpacity={Math.sin(animTimeMs * 0.015) > 0.3 ? 0.98 : 0.25}
                />
                <path
                  d="M -31 2 L -38 9 L -20 4 Z"
                  fill="#DC2626"
                  stroke="#2D0707"
                  strokeWidth="1"
                />

                {/* Contoured Glossy Metallic Crimson Fuselage */}
                <path
                  d="M -30 3 C -30 -5, -10 -10, 15 -8 C 29 -6, 37 -1, 41 2 C 37 7, 27 9, 13 9 C -9 9, -26 6, -30 3 Z"
                  fill={isCrashed ? '#7F1D1D' : 'url(#ndegeFuselage)'}
                  stroke="#1F0404"
                  strokeWidth="1.2"
                />

                {/* Engine cowling louver vents & metallic panel seam */}
                <line x1="25" y1="-5" x2="25" y2="7" stroke="#450A0A" strokeWidth="0.8" />
                <line x1="-10" y1="-6" x2="-10" y2="7" stroke="#450A0A" strokeWidth="0.6" strokeOpacity="0.6" />
                <path
                  d="M 27 2 L 34 2 M 27 4.2 L 33 4.2"
                  stroke="#1F0404"
                  strokeWidth="0.9"
                  strokeLinecap="round"
                />

                {/* Specular metallic highlight streak along upper fuselage */}
                <path
                  d="M -18 -3 C -2 -6, 16 -5, 31 -1"
                  fill="none"
                  stroke="#FCA5A5"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeOpacity="0.72"
                />

                {/* Bubble Glass Canopy + Pilot Helmet Silhouette */}
                <path
                  d="M 1 -7 C 9 -13, 21 -11, 27 -4 L 2 -4 Z"
                  fill="url(#ndegeCockpit)"
                  stroke="#0F172A"
                  strokeWidth="1"
                />
                <circle cx="13" cy="-6.2" r="2.6" fill="#0F172A" fillOpacity="0.72" />
                <path
                  d="M 6 -8.8 L 18 -7.2"
                  stroke="#FFFFFF"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeOpacity="0.9"
                />

                {/* Near Swept Wing with Aileron Trim */}
                <path
                  d={`M -6 3 L -20 ${22 * wingRollScale} L -4 ${23 * wingRollScale} L 15 4 Z`}
                  fill="url(#ndegeWingRed)"
                  stroke="#2D0707"
                  strokeWidth="1.1"
                />
                {/* Starboard Green Navigation Strobe Light */}
                <circle
                  cx="-12"
                  cy={22 * wingRollScale}
                  r="2.4"
                  fill="#4ADE80"
                  fillOpacity={0.45 + 0.55 * Math.abs(Math.sin(animTimeMs * 0.014))}
                />

                {/* Chrome Nose Spinner Cone */}
                <path
                  d="M 36 -3.5 L 46 2 L 36 6.5 Z"
                  fill="#E2E8F0"
                  stroke="#0F172A"
                  strokeWidth="1"
                />

                {/* High-Speed Dual-Phase Blurred Propeller Disc & Blades */}
                <g transform="translate(43, 1.5)">
                  <ellipse
                    cx="0"
                    cy="0"
                    rx="3.4"
                    ry="19.5"
                    fill="#F8FAFC"
                    fillOpacity={isRunning ? 0.36 : 0.2}
                  />
                  <ellipse
                    cx="0"
                    cy="0"
                    rx="1.6"
                    ry={Math.max(2.5, Math.abs(propSpinScale) * 18.5)}
                    fill="#FFFFFF"
                    fillOpacity="0.92"
                  />
                  <ellipse
                    cx="0"
                    cy="0"
                    rx="1.2"
                    ry={Math.max(2, Math.abs(propSecondaryScale) * 15)}
                    fill="#CBD5E1"
                    fillOpacity="0.65"
                  />
                </g>
              </g>

              {/* Layer 3: Fast Foreground Atmospheric Cloud Wisps during climb */}
              {isRunning && !reducedMotion && progressRatio > 0.2 && (
                <g opacity={Math.min(0.26, (progressRatio - 0.2) * 0.35)}>
                  {[0, 1].map((rep) => {
                    const offsetX = rep * 760 - cloudShiftNear;
                    return (
                      <g key={rep} transform={`translate(${offsetX}, 0)`}>
                        <ellipse cx="190" cy="195" rx="68" ry="11" fill="#E2E8F0" />
                        <ellipse cx="520" cy="130" rx="74" ry="12" fill="#E2E8F0" />
                      </g>
                    );
                  })}
                </g>
              )}
            </g>

            {/* Foreground Gold Coin Stacks framing bottom-left & bottom-right corners */}
            <g opacity="0.96">
              <GoldCoin cx={24} cy={340} rx={19} ry={6} />
              <GoldCoin cx={24} cy={334} rx={19} ry={6} />
              <GoldCoin cx={24} cy={328} rx={19} ry={6} />
              <GoldCoin cx={24} cy={322} rx={19} ry={6} />
              <GoldCoin cx={24} cy={316} rx={19} ry={6} />
              <GoldCoin cx={62} cy={342} rx={17} ry={5.5} />
              <GoldCoin cx={62} cy={336} rx={17} ry={5.5} />
              <GoldCoin cx={94} cy={344} rx={15} ry={5} tilt={-8} />

              <GoldCoin cx={654} cy={340} rx={20} ry={6} />
              <GoldCoin cx={654} cy={334} rx={20} ry={6} />
              <GoldCoin cx={654} cy={328} rx={20} ry={6} />
              <GoldCoin cx={654} cy={322} rx={20} ry={6} />
              <GoldCoin cx={654} cy={316} rx={20} ry={6} />
              <GoldCoin cx={654} cy={310} rx={20} ry={6} />
              <GoldCoin cx={612} cy={342} rx={18} ry={5.5} />
              <GoldCoin cx={612} cy={336} rx={18} ry={5.5} />
              <GoldCoin cx={612} cy={330} rx={18} ry={5.5} />
              <GoldCoin cx={574} cy={344} rx={15} ry={5} tilt={10} />
            </g>
          </svg>

          {/* Center Skewed Multiplier Plate + Bottom Potential Return Bar */}
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center pt-8 pb-2 px-4">
            <div className="relative flex flex-col items-center">
              {/* Skewed Top Status Tab */}
              <div
                style={{ transform: 'skewX(-16deg)' }}
                className={`relative z-10 -mb-2.5 border px-5 py-1 shadow-md ${
                  isCrashed
                    ? 'border-[#FCA5A5]/60 bg-[#2C0B10]/95 text-[#FCA5A5]'
                    : 'border-white/35 bg-[#0A1910]/95 text-[#F8FAFC]'
                }`}
              >
                <span
                  style={{ transform: 'skewX(16deg)' }}
                  className="block font-display text-[10px] sm:text-xs font-extrabold italic tracking-[0.14em] uppercase"
                >
                  {statusLabel}
                </span>
              </div>

              {/* Skewed Main Multiplier HUD Box */}
              <div
                style={{ transform: 'skewX(-12deg)' }}
                className={`border px-8 py-3 sm:px-11 sm:py-4 shadow-[0_14px_34px_rgba(0,0,0,0.65)] backdrop-blur-[2px] ${
                  isCrashed
                    ? 'border-[#F87171]/45 bg-[#1D0A0F]/82'
                    : 'border-[#22C55E]/40 bg-[#051B0E]/82'
                }`}
              >
                <span
                  style={{ transform: 'skewX(12deg)' }}
                  className={`block font-mono-tabular text-4xl font-black tracking-tight sm:text-6xl ${
                    isCrashed
                      ? 'text-[#F87171] drop-shadow-[0_0_18px_rgba(248,113,113,0.6)]'
                      : isRunning || isCashedOut
                        ? 'text-[#39FF6A] drop-shadow-[0_0_22px_rgba(34,197,94,0.75)]'
                        : 'text-[#39FF6A] drop-shadow-[0_0_16px_rgba(34,197,94,0.55)]'
                  }`}
                >
                  {displayMultiplier.toFixed(2)}x
                </span>
              </div>
            </div>

            {/* Bottom Chamfered Potential Return Bar */}
            <div
              style={{ transform: 'skewX(-14deg)' }}
              className="mt-7 sm:mt-10 border border-[#F59E0B]/60 bg-[#09120D]/92 px-5 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.75)]"
            >
              <div
                style={{ transform: 'skewX(14deg)' }}
                className="flex items-center gap-2 text-xs sm:text-sm font-bold italic"
              >
                <span className="text-[#E2E8F0]">Potential Return:</span>
                <span className="font-mono-tabular not-italic font-extrabold text-[#FDE047]">
                  {hudAmount.toLocaleString()} Ksh
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Derived Live Cockpit Flight Readouts */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-3.5 py-2 text-xs text-[#374151]">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
              <Gauge className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>
                Airspeed: <strong className="text-[#111827]">{airspeedKts} kts</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
              <TrendingUp className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>
                Altitude: <strong className="text-[#111827]">{altitudeFt.toLocaleString()} ft</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
              <Compass className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>
                Pitch: <strong className="text-[#111827]">{pitchDisplay}°</strong>
              </span>
            </span>
          </div>
          <span className="hidden sm:inline text-[11px] text-[#6B7280]">
            Press Space for quick Takeoff / Cash Out
          </span>
        </div>

        {/* Live Milestone Progress Strip */}
        <div className="mt-2.5 grid grid-cols-4 gap-2">
          {MILESTONES.map((m) => {
            const reached = activeRound && !isCrashed && displayMultiplier >= m;
            return (
              <div
                key={m}
                className={`rounded-lg border py-1.5 text-center font-mono-tabular text-xs font-bold transition-colors ${
                  reached
                    ? 'border-[#159E0D] bg-[#F0FDF4] text-[#159E0D]'
                    : 'border-[#E2E7EE] bg-[#F8FAFC] text-[#6B7280]'
                }`}
              >
                {m.toFixed(m % 1 === 0 ? 0 : 1)}×
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Ndege Mtaani Flight Slip */}
      <div className="lg:col-span-5 overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
        <div className="flex items-center justify-between bg-[#159E0D] px-5 py-3 text-white">
          <h3 className="font-display text-base font-bold">
            Ndege Mtaani Slip
          </h3>
          <span className="text-xs font-semibold text-white/90">
            Ksh
          </span>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <p className="text-xs leading-relaxed text-[#4B5563]">
            Play from {MIN_DEMO_STAKE} Ksh and cash out before takeoff ends. Auto
            cash-out settles on the server if reached before the crash point.
          </p>

          <StakeSelector
            stakeInput={stakeInput}
            onStakeInputChange={(v) => {
              setErrorMsg(null);
              setStakeInput(v);
            }}
            balance={balance}
            disabled={isRunning || pausedForBreak}
          />

          <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3.5 space-y-2.5">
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
                <span>Auto Cash-Out Threshold</span>
              </label>
              <span className="text-[11px] font-medium text-[#6B7280]">Min {MIN_AUTO_CASHOUT}×</span>
            </div>

            {autoEnabled && (
              <div className="flex items-center gap-2">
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
                    className={`rounded-lg border px-2.5 py-2 font-mono-tabular text-xs font-bold min-h-[42px] whitespace-nowrap ${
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void handleStartRound()}
              disabled={isRunning || pausedForBreak || balance < MIN_DEMO_STAKE}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#12850B] disabled:cursor-not-allowed disabled:opacity-45 min-h-[48px]"
            >
              {isRunning ? (
                <Plane className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {pausedForBreak
                  ? 'Paused'
                  : isRunning
                    ? 'In Flight'
                    : 'Take Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleCashOut()}
              disabled={!isRunning || isCashingOut}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F59E0B] px-4 py-3 text-sm font-bold text-[#111827] shadow-sm transition-colors hover:bg-[#D97706] hover:text-white disabled:cursor-not-allowed disabled:bg-[#E5E7EB] disabled:text-[#9CA3AF] disabled:shadow-none min-h-[48px]"
            >
              <HandCoins className="h-4 w-4" aria-hidden="true" />
              <span>
                {isRunning
                  ? `Cash Out · ${liveReturn.toLocaleString()} Ksh`
                  : 'Cash Out'}
              </span>
            </button>
          </div>

          <ResultMessage
            outcome={lastResult?.outcome ?? null}
            headline={
              isRunning
                ? 'Flight active'
                : lastResult?.headline ?? 'Ready for takeoff'
            }
            detail={
              isRunning
                ? 'Press Cash Out before the plane flies away.'
                : lastResult?.detail ??
                  'Server locks crash point before takeoff and settles atomically.'
            }
            netChange={lastResult?.netChange}
            error={errorMsg}
          />

          <div className="border-t border-[#EDF0F4] pt-4 text-xs text-[#6B7280] flex items-center justify-between gap-4">
            <span>Server-authoritative Ksh · Simulation only</span>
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

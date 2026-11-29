import { useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { ResultMessage } from '../../components/ResultMessage';
import { StakeSelector } from '../../components/StakeSelector';
import type { ActivityRecord, NavRoute, RoundOutcome, WheelSegment } from '../../types';
import {
  playLossTone,
  playTone,
  playWheelTick,
  playWinChime,
} from '../../utils/soundFx';
import {
  calculateWheelReturn,
  type SpinRoundOutcome,
} from './wheelEngine';
import { MIN_DEMO_STAKE, validateStake } from '../../wallet/demoWallet';

interface WheelGameProps {
  balance: number;
  segments: WheelSegment[];
  recentRounds: ActivityRecord[];
  pausedForBreak: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  onPlayWheelRound: (
    stake: number
  ) => Promise<{ ok: true; outcome: SpinRoundOutcome } | { ok: false; error: string }>;
  onNavigate: (route: NavRoute) => void;
  onSpinStateChange?: (isSpinning: boolean) => void;
  externalStake?: number;
  onExternalStakeChange?: (stake: number) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeWedge(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`,
    'Z',
  ].join(' ');
}

export function WheelGame({
  balance,
  segments,
  recentRounds,
  pausedForBreak,
  reducedMotion,
  soundEnabled,
  onPlayWheelRound,
  onNavigate,
  onSpinStateChange,
  externalStake,
  onExternalStakeChange,
}: WheelGameProps) {
  const [stakeInput, setStakeInput] = useState(() =>
    externalStake !== undefined ? String(externalStake) : '100'
  );

  useEffect(() => {
    if (externalStake !== undefined && Number(stakeInput) !== externalStake) {
      setStakeInput(String(externalStake));
    }
  }, [externalStake]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rotation, setRotation] = useState(0);
  const [clapperTilt, setClapperTilt] = useState(0);
  const [winningSegmentIndex, setWinningSegmentIndex] = useState<number | null>(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    outcome: RoundOutcome;
    headline: string;
    detail: string;
    netChange: number;
  } | null>(null);

  const spinningLockRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const finishSpin = (outcome: SpinRoundOutcome) => {
    const roundOutcome: RoundOutcome =
      outcome.netChange > 0
        ? 'WIN'
        : outcome.netChange < 0
          ? 'LOSS'
          : 'BREAK_EVEN';

    if (outcome.netChange > 0) {
      playWinChime(soundEnabled);
    } else if (outcome.netChange < 0) {
      playLossTone(soundEnabled);
    }

    setWinningSegmentIndex(outcome.segmentIndex);
    setClapperTilt(0);
    setLastResult({
      outcome: roundOutcome,
      headline: `Landed on ${outcome.segment.label}`,
      detail: `Stake ${outcome.stake.toLocaleString()} Ksh · Return ${outcome.demoReturn.toLocaleString()} Ksh`,
      netChange: outcome.netChange,
    });

    spinningLockRef.current = false;
    setIsSpinning(false);
    onSpinStateChange?.(false);
  };

  const handleSpin = async () => {
    if (spinningLockRef.current || isSpinning || pausedForBreak) return;

    setErrorMsg(null);
    setWinningSegmentIndex(null);
    const parsedStake = Number(stakeInput);
    const check = validateStake(parsedStake, balance, false);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Invalid Ksh stake.');
      return;
    }

    spinningLockRef.current = true;
    setIsSpinning(true);
    onSpinStateChange?.(true);

    const spinResult = await onPlayWheelRound(parsedStake);
    if (!spinResult.ok) {
      spinningLockRef.current = false;
      setIsSpinning(false);
      onSpinStateChange?.(false);
      setErrorMsg(spinResult.error);
      return;
    }

    const { outcome } = spinResult;
    playTone(soundEnabled, 360, 0.08, 'triangle', 0.04);

    const segAngle = 360 / segments.length;
    const centerOffset = outcome.segmentIndex * segAngle + segAngle / 2;
    const targetMod = (360 - (centerOffset % 360)) % 360;
    const startRotation = rotation;
    const currentMod = ((startRotation % 360) + 360) % 360;
    const delta = (targetMod - currentMod + 360) % 360;

    if (reducedMotion) {
      setRotation(startRotation + delta);
      timerRef.current = window.setTimeout(() => {
        finishSpin(outcome);
      }, 150);
      return;
    }

    const totalDelta = 6 * 360 + delta;
    const durationMs = 3900;
    const pinSpacingDeg = 360 / 24;
    const startTime = performance.now();
    let lastPinBucket = Math.floor(startRotation / pinSpacingDeg);
    let clapperImpulse = 0;

    const animateFrame = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Realistic physical bearing friction curve (easeOutQuart)
      const eased = 1 - Math.pow(1 - t, 4);
      const currentRot = startRotation + totalDelta * eased;
      const velocityRatio = Math.pow(1 - t, 3);

      const currentPinBucket = Math.floor(currentRot / pinSpacingDeg);
      if (currentPinBucket > lastPinBucket) {
        lastPinBucket = currentPinBucket;
        clapperImpulse = -Math.min(30, 14 + velocityRatio * 18);
        playWheelTick(soundEnabled, velocityRatio);
      } else {
        // Spring return toward vertical 0 deg
        clapperImpulse *= 0.8;
      }

      setRotation(currentRot);
      setClapperTilt(Math.abs(clapperImpulse) < 0.4 ? 0 : clapperImpulse);

      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(animateFrame);
      } else {
        setRotation(startRotation + totalDelta);
        finishSpin(outcome);
      }
    };

    rafRef.current = window.requestAnimationFrame(animateFrame);
  };

  const segAngle = 360 / segments.length;
  const wheelRecent = recentRounds.slice(0, 8);
  const maxMult = Math.max(...segments.map((s) => s.multiplier), 0);
  const parsedStakeNum = Number(stakeInput);
  const validPreviewStake =
    Number.isInteger(parsedStakeNum) && parsedStakeNum >= MIN_DEMO_STAKE
      ? parsedStakeNum
      : 0;
  const maxPreviewReturn = calculateWheelReturn(validPreviewStake, maxMult);

  const rimPins = Array.from({ length: 24 }, (_, idx) => {
    const pos = polarToCartesian(190, 190, 173, idx * (360 / 24));
    return { x: pos.x, y: pos.y, gold: idx % 2 === 0 };
  });

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:gap-6 lg:grid-cols-12 items-start">
      {/* Left: Crisp White Frame + Real Physics Brushed-Brass Wheel */}
      <div className="lg:col-span-7 rounded-xl border border-[#D6DEE8] bg-white p-3 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#111827]">
              Spin & Win
            </h2>
            <p className="hidden sm:block mt-0.5 text-xs text-[#4B5563]">
              {segments.length} precision enamel segments · Mechanical peg clapper physics
            </p>
          </div>
          {wheelRecent.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-[#4B5563] overflow-x-auto max-w-full">
              <span className="shrink-0 font-medium">Recent:</span>
              {wheelRecent.map((r, idx) => (
                <span key={r.roundId} className="inline-flex items-center gap-2 shrink-0">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span
                    className={`font-mono-tabular font-bold ${
                      r.outcome === 'WIN'
                        ? 'text-[#159E0D]'
                        : r.outcome === 'LOSS'
                          ? 'text-[#6B7280]'
                          : 'text-[#D97706]'
                    }`}
                  >
                    {r.resultSummary.replace('Landed on ', '')}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-2.5 sm:mt-5 rounded-xl border border-[#1E293B] spinx-stage-surface p-3.5 sm:p-7 flex flex-col items-center justify-center">
          <div className="relative w-full max-w-[236px] sm:max-w-[370px] aspect-square">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(247,181,0,0.22)_0%,transparent_72%)] blur-xl"
            />

            {/* Spring-Animated Brass & Emerald Mechanical Clapper Pointer */}
            <div
              aria-hidden="true"
              className="absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-2 drop-shadow-[0_8px_14px_rgba(0,0,0,0.9)]"
              style={{
                transformOrigin: '50% 10px',
                transform: `rotate(${clapperTilt}deg)`,
              }}
            >
              <svg width="38" height="44" viewBox="0 0 38 44" fill="none">
                <defs>
                  <linearGradient id="machinedPointer" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#FFF3C4" />
                    <stop offset="45%" stopColor="#E6A82E" />
                    <stop offset="100%" stopColor="#7C5308" />
                  </linearGradient>
                </defs>
                <path
                  d="M19 41L5 10C3.8 6.8 6 3 9.5 3H28.5C32 3 34.2 6.8 33 10L19 41Z"
                  fill="url(#machinedPointer)"
                  stroke="#070A0F"
                  strokeWidth="2.5"
                />
                <circle cx="19" cy="12" r="4.5" fill="#0B5F38" stroke="#FFF3C4" strokeWidth="1.2" />
              </svg>
            </div>

            {/* Rotating Realistic Physical Wheel */}
            <svg
              viewBox="0 0 380 380"
              role="img"
              aria-label={`Prize wheel with ${segments.length} multiplier segments`}
              className="relative h-full w-full select-none drop-shadow-[0_24px_45px_rgba(0,0,0,0.9)]"
              style={{
                transform: `rotate(${rotation}deg)`,
              }}
            >
              <defs>
                <linearGradient id="brushedBrassBezel" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#FFE69A" />
                  <stop offset="28%" stopColor="#B8821E" />
                  <stop offset="52%" stopColor="#FFF0BC" />
                  <stop offset="78%" stopColor="#855B10" />
                  <stop offset="100%" stopColor="#E6AE35" />
                </linearGradient>
                <radialGradient id="glassSpecularOverlay" cx="35%" cy="26%" r="65%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.18" />
                  <stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.03" />
                  <stop offset="80%" stopColor="#000000" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0.45" />
                </radialGradient>
                <radialGradient id="steelPin" cx="32%" cy="28%" r="70%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="55%" stopColor="#C4CBD8" />
                  <stop offset="100%" stopColor="#3B4252" />
                </radialGradient>
                <radialGradient id="turnedHub" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#394357" />
                  <stop offset="60%" stopColor="#121722" />
                  <stop offset="100%" stopColor="#05070B" />
                </radialGradient>
              </defs>

              <circle
                cx="190"
                cy="190"
                r="186"
                fill="#11151E"
                stroke="url(#brushedBrassBezel)"
                strokeWidth="7"
              />
              <circle
                cx="190"
                cy="190"
                r="163"
                fill="none"
                stroke="url(#brushedBrassBezel)"
                strokeWidth="2.5"
              />

              {rimPins.map((pin, idx) => (
                <g key={idx}>
                  <circle
                    cx={pin.x + 1.2}
                    cy={pin.y + 1.5}
                    r={3.2}
                    fill="#000000"
                    fillOpacity="0.65"
                  />
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r={isSpinning && pin.gold ? 3.5 : 3.0}
                    fill={pin.gold ? 'url(#brushedBrassBezel)' : 'url(#steelPin)'}
                  />
                </g>
              ))}

              {segments.map((seg, idx) => {
                const start = idx * segAngle;
                const end = (idx + 1) * segAngle;
                const mid = start + segAngle / 2;
                const labelPos = polarToCartesian(190, 190, 118, mid);
                const isWinner = !isSpinning && winningSegmentIndex === idx;

                return (
                  <g key={seg.id}>
                    <path
                      d={describeWedge(190, 190, 161, start, end)}
                      fill={seg.color}
                      stroke={isWinner ? '#FFF3C4' : 'url(#brushedBrassBezel)'}
                      strokeWidth={isWinner ? '3.5' : '2'}
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y + 1}
                      fill="#000000"
                      fillOpacity="0.45"
                      fontSize={segments.length > 10 ? '14' : '16'}
                      fontWeight="800"
                      fontFamily="var(--spinx-font-mono)"
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${mid}, ${labelPos.x}, ${labelPos.y})`}
                    >
                      {seg.label}
                    </text>
                    <text
                      x={labelPos.x}
                      y={labelPos.y}
                      fill={isWinner ? '#FDE047' : '#FFFFFF'}
                      fontSize={segments.length > 10 ? '14' : '16'}
                      fontWeight="800"
                      fontFamily="var(--spinx-font-mono)"
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${mid}, ${labelPos.x}, ${labelPos.y})`}
                    >
                      {seg.label}
                    </text>
                  </g>
                );
              })}

              <circle
                cx="190"
                cy="190"
                r="161"
                fill="url(#glassSpecularOverlay)"
                pointerEvents="none"
              />

              <circle
                cx="190"
                cy="190"
                r="42"
                fill="#000000"
                fillOpacity="0.45"
              />
              <circle
                cx="190"
                cy="190"
                r="38"
                fill="url(#turnedHub)"
                stroke="url(#brushedBrassBezel)"
                strokeWidth="4"
              />
              <circle
                cx="190"
                cy="190"
                r="28"
                fill="none"
                stroke="#F7B500"
                strokeOpacity="0.35"
                strokeWidth="1"
              />
              <text
                x="190"
                y="190"
                fill="#FFE69A"
                fontSize="10.5"
                fontWeight="800"
                letterSpacing="0.08em"
                fontFamily="var(--spinx-font-display)"
                textAnchor="middle"
                dominantBaseline="central"
              >
                MTAANI
              </text>
            </svg>
          </div>
        </div>
      </div>

      {/* Right: Sticky White Spin Slip — Spin CTA prioritized on mobile */}
      <div className="lg:col-span-5 lg:sticky lg:top-[76px] overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
        <div className="flex items-center justify-between bg-[#159E0D] px-4 py-2.5 sm:px-5 sm:py-3 text-white">
          <h3 className="font-display text-sm sm:text-base font-bold">
            Spin Slip
          </h3>
          <span className="font-mono-tabular text-xs font-semibold text-white/90">
            Top {maxMult}× ({maxPreviewReturn.toLocaleString()} Ksh)
          </span>
        </div>

        <div className="p-3.5 sm:p-6 flex flex-col gap-3.5 sm:gap-5">
          <p className="hidden sm:block order-1 text-xs leading-relaxed text-[#4B5563]">
            Return equals{' '}
            <code className="font-mono-tabular font-semibold text-[#111827]">
              floor(stake × multiplier)
            </code>{' '}
            in virtual Ksh (min {MIN_DEMO_STAKE} Ksh).
          </p>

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
              disabled={isSpinning || pausedForBreak}
            />
          </div>

          <div className="hidden sm:flex order-3 items-center justify-between rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
            <span className="text-[#4B5563]">Top segment ceiling ({maxMult}×)</span>
            <span className="font-mono-tabular font-bold text-[#D97706]">
              {maxPreviewReturn.toLocaleString()} Ksh
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleSpin()}
            disabled={isSpinning || pausedForBreak || balance < MIN_DEMO_STAKE}
            className="spinx-cta-primary order-1 lg:order-4 flex w-full items-center justify-between gap-2.5 rounded-xl px-5 py-3.5 text-sm sm:text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 min-h-[54px] whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <RotateCw
                className={`h-5 w-5 shrink-0 ${isSpinning && !reducedMotion ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="truncate">
                {pausedForBreak
                  ? 'Paused for Break'
                  : isSpinning
                    ? 'Spinning Wheel...'
                    : `Spin Wheel · ${validPreviewStake || MIN_DEMO_STAKE} Ksh`}
              </span>
            </span>
            {!pausedForBreak && !isSpinning && (
              <span className="font-mono-tabular text-xs font-extrabold text-[#DCFCE7] shrink-0">
                Max {maxPreviewReturn.toLocaleString()}
              </span>
            )}
          </button>

          <div className="order-5">
            <ResultMessage
              outcome={lastResult?.outcome ?? null}
              headline={lastResult?.headline ?? 'Ready to spin'}
              detail={
                lastResult?.detail ??
                'Server locks the wheel outcome before the animation begins.'
              }
              netChange={lastResult?.netChange}
              error={errorMsg}
            />
          </div>

          <div className="order-6 border-t border-[#EDF0F4] pt-3.5 text-xs text-[#6B7280] flex items-center justify-between gap-4">
            <span>Server-settled Ksh · Simulation only</span>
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

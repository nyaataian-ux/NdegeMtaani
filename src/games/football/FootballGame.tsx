import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Clock3,
  LockKeyhole,
  Radio,
  Trophy,
} from 'lucide-react';
import { fetchFootballState, postFootballBet } from '../../api/spinxClient';
import type {
  FootballConfig,
  FootballSelection,
  FootballStateSnapshot,
  PublicFootballMatch,
  WalletState,
} from '../../types';
import { MIN_DEMO_STAKE } from '../../wallet/demoWallet';
import {
  FOOTBALL_ODDS,
  getFootballMinute,
  getFootballPhase,
  getTeamSquad,
} from './footballEngine';

interface FootballGameProps {
  balance: number;
  config: FootballConfig;
  pausedForBreak: boolean;
  onWalletChange: (wallet: WalletState) => void;
  externalStake?: number;
  onExternalStakeChange?: (stake: number) => void;
}

const SELECTIONS: { id: FootballSelection; label: string; shortLabel: string }[] = [
  { id: 'HOME', label: 'Home Win', shortLabel: '1 · Home' },
  { id: 'DRAW', label: 'Draw', shortLabel: 'X · Draw' },
  { id: 'AWAY', label: 'Away Win', shortLabel: '2 · Away' },
];

const QUICK_STAKES = [10, 50, 100, 500, 1000];

function getMatchClock(
  match: PublicFootballMatch,
  nowMs: number
): {
  seconds: number;
  label: string;
} {
  if (nowMs < match.kickoffAtMs) {
    return {
      seconds: Math.max(0, Math.ceil((match.kickoffAtMs - nowMs) / 1000)),
      label: 'KICKOFF IN',
    };
  }
  if (nowMs >= match.endsAtMs) return { seconds: 0, label: 'FULL TIME' };
  return {
    seconds: Math.max(0, Math.ceil((match.endsAtMs - nowMs) / 1000)),
    label: 'TIME LEFT',
  };
}

const FORMATION = [
  { number: 1, role: 'GK', x: 64, y: 235, line: 0 },
  { number: 2, role: 'RB', x: 188, y: 88, line: 1 },
  { number: 4, role: 'CB', x: 162, y: 182, line: 1 },
  { number: 5, role: 'CB', x: 162, y: 288, line: 1 },
  { number: 3, role: 'LB', x: 188, y: 382, line: 1 },
  { number: 6, role: 'DM', x: 315, y: 235, line: 2 },
  { number: 8, role: 'CM', x: 360, y: 142, line: 2 },
  { number: 10, role: 'CM', x: 360, y: 328, line: 2 },
  { number: 7, role: 'RW', x: 472, y: 96, line: 3 },
  { number: 9, role: 'ST', x: 492, y: 235, line: 3 },
  { number: 11, role: 'LW', x: 472, y: 374, line: 3 },
];

const TEAM_CODES: Record<string, string> = {
  Arsenal: 'ARS',
  Chelsea: 'CHE',
  Liverpool: 'LIV',
  'Man City': 'MCI',
  'Man United': 'MUN',
  Tottenham: 'TOT',
  Newcastle: 'NEW',
  'Aston Villa': 'AVL',
  'Real Madrid': 'RMA',
  Barcelona: 'BAR',
  'Bayern Munich': 'BAY',
  PSG: 'PSG',
  'Inter Milan': 'INT',
  'AC Milan': 'ACM',
  'Borussia Dortmund': 'BVB',
  'Atlético Madrid': 'ATM',
};

const CLUB_KITS: Record<string, { primary: string; trim: string; family: string }> = {
  Arsenal: { primary: '#DC2626', trim: '#FFFFFF', family: 'red' },
  Chelsea: { primary: '#1D4ED8', trim: '#FFFFFF', family: 'blue' },
  Liverpool: { primary: '#B91C1C', trim: '#FDE047', family: 'red' },
  'Man City': { primary: '#38BDF8', trim: '#FFFFFF', family: 'sky' },
  'Man United': { primary: '#DC2626', trim: '#111827', family: 'red' },
  Tottenham: { primary: '#F8FAFC', trim: '#0F172A', family: 'white' },
  Newcastle: { primary: '#18181B', trim: '#FFFFFF', family: 'dark' },
  'Aston Villa': { primary: '#7C2D12', trim: '#38BDF8', family: 'claret' },
  'Real Madrid': { primary: '#F8FAFC', trim: '#F59E0B', family: 'white' },
  Barcelona: { primary: '#1E40AF', trim: '#B91C1C', family: 'blue' },
  'Bayern Munich': { primary: '#DC2626', trim: '#FFFFFF', family: 'red' },
  PSG: { primary: '#1E293B', trim: '#EF4444', family: 'dark' },
  'Inter Milan': { primary: '#1D4ED8', trim: '#111827', family: 'blue' },
  'AC Milan': { primary: '#B91C1C', trim: '#111827', family: 'red' },
  'Borussia Dortmund': { primary: '#FACC15', trim: '#111827', family: 'yellow' },
  'Atlético Madrid': { primary: '#DC2626', trim: '#FFFFFF', family: 'red' },
};

function getMatchKitPair(homeTeam: string, awayTeam: string) {
  const home = CLUB_KITS[homeTeam] ?? { primary: '#159E0D', trim: '#FFFFFF', family: 'green' };
  const rawAway = CLUB_KITS[awayTeam] ?? { primary: '#F59E0B', trim: '#111827', family: 'yellow' };
  const away =
    rawAway.family === home.family
      ? home.family === 'yellow'
        ? { primary: '#2563EB', trim: '#FFFFFF', family: 'blue' }
        : { primary: '#F59E0B', trim: '#111827', family: 'yellow' }
      : rawAway;
  return { home, away };
}

function getLeagueShortLabel(leagueName: string): string {
  const lower = leagueName.toLowerCase();
  if (lower.includes('english premier')) return 'EPL';
  if (lower.includes('champions league')) return 'Champions League';
  if (lower.includes('nairobi')) return 'Nairobi';
  if (lower.includes('coastal')) return 'Coastal';
  if (lower.includes('great rift')) return 'Great Rift';
  return leagueName;
}

function getTeamCode(team: string): string {
  if (TEAM_CODES[team]) return TEAM_CODES[team];
  const words = team.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  return words
    .map((word) => word[0])
    .join('')
    .slice(0, 3)
    .toUpperCase();
}

function hashSeed(input: string, step: number): number {
  let seed = 2_166_136_261;
  for (let i = 0; i < input.length; i += 1) {
    seed = Math.imul(seed ^ input.charCodeAt(i), 16_777_619);
  }
  seed = Math.imul(seed ^ step, 16_777_619);
  seed ^= seed >>> 16;
  return seed >>> 0;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function FootballPitch({
  match,
  status,
  elapsedMs,
  durationMs,
}: {
  match: PublicFootballMatch;
  status: string | null;
  elapsedMs: number;
  durationMs: number;
}) {
  // Smooth 60fps local animation clock synced to authoritative server elapsedMs
  const [smoothElapsedMs, setSmoothElapsedMs] = useState(elapsedMs);
  const anchorElapsedRef = useRef(elapsedMs);
  const anchorPerfRef = useRef(typeof performance !== 'undefined' ? performance.now() : 0);

  useEffect(() => {
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : 0;
    const projected = anchorElapsedRef.current + (nowPerf - anchorPerfRef.current);
    // Re-anchor smoothly on match change, non-live state, or drift > 180ms
    if (status !== 'IN_PLAY' || Math.abs(elapsedMs - projected) > 180) {
      anchorElapsedRef.current = elapsedMs;
      anchorPerfRef.current = nowPerf;
      setSmoothElapsedMs(elapsedMs);
    }
  }, [elapsedMs, status, match.id]);

  useEffect(() => {
    anchorElapsedRef.current = elapsedMs;
    anchorPerfRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
    setSmoothElapsedMs(elapsedMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id]);

  useEffect(() => {
    if (status !== 'IN_PLAY') {
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      const next = Math.min(
        durationMs,
        anchorElapsedRef.current + (now - anchorPerfRef.current)
      );
      setSmoothElapsedMs(next);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [status, durationMs, match.id]);

  const tMs = status === 'IN_PLAY' ? smoothElapsedMs : elapsedMs;

  const latestFeedEvent = match.events.length
    ? match.events[match.events.length - 1]
    : null;
  const activeEvent = [...match.events]
    .reverse()
    .find((event) => event.team !== 'NEUTRAL');

  // Detect recent dramatic match event (last 3.4s)
  const eventAgeMs = latestFeedEvent ? Math.max(0, tMs - latestFeedEvent.atMs) : 99999;
  const isGoalFlash =
    latestFeedEvent?.type === 'GOAL' && eventAgeMs < 3200;
  const isSaveMoment =
    latestFeedEvent?.type === 'SAVE' && eventAgeMs < 2400;
  const isShotWideMoment =
    latestFeedEvent?.type === 'SHOT_WIDE' && eventAgeMs < 2400;
  const isCornerMoment =
    latestFeedEvent?.type === 'CORNER' && eventAgeMs < 2800;
  const isCardMoment =
    (latestFeedEvent?.type === 'YELLOW_CARD' || latestFeedEvent?.type === 'FOUL') &&
    eventAgeMs < 2600;

  const attackingSide: 'HOME' | 'AWAY' = activeEvent
    ? (activeEvent.team as 'HOME' | 'AWAY')
    : match.stats.home.possession >= match.stats.away.possession
      ? 'HOME'
      : 'AWAY';

  // Compute dynamic tactical pressing shift (-1 = Away dominating left, +1 = Home dominating right)
  const possessionBias = (match.stats.home.possession - 50) / 30;
  const attackWave =
    status === 'IN_PLAY'
      ? (attackingSide === 'HOME' ? 0.55 : -0.55) +
        Math.sin(tMs / 2400) * 0.25 +
        possessionBias * 0.25
      : 0;

  // Choose realistic passing chain between outfield players
  const passDurationMs = 1550;
  const passIndex = Math.floor(tMs / passDurationMs);
  const passRawT = (tMs % passDurationMs) / passDurationMs;
  const passEase =
    passRawT < 0.72
      ? 1 - Math.pow(1 - passRawT / 0.72, 2.3) // fast ball travel, brief control touch
      : 1;

  const homeSquad = getTeamSquad(match.homeTeam);
  const awaySquad = getTeamSquad(match.awayTeam);

  const computePlayerPos = (
    player: (typeof FORMATION)[number],
    side: 'HOME' | 'AWAY',
    idx: number
  ) => {
    const isHome = side === 'HOME';
    const baseX = isHome ? player.x : 1000 - player.x;
    const baseY = player.y;

    if (status !== 'IN_PLAY') {
      // Neat pre-match / full-time alignment
      return {
        x: isHome ? clamp(baseX - 24, 58, 472) : clamp(baseX + 24, 528, 942),
        y: baseY,
        stride: 0,
        facingDeg: isHome ? 0 : 180,
      };
    }

    // Tactical line push based on team possession/wave
    const linePush =
      player.role === 'GK'
        ? attackWave * 16
        : player.line === 1
          ? attackWave * 105
          : player.line === 2
            ? attackWave * 145
            : attackWave * 185;

    const oscPhase = tMs / (1350 + idx * 95) + idx * 1.618;
    const jitterX =
      player.role === 'GK'
        ? Math.sin(tMs / 1100) * 4
        : Math.sin(oscPhase) * (14 + player.line * 4);
    const jitterY =
      player.role === 'GK'
        ? Math.cos(tMs / 950) * 14
        : Math.cos(oscPhase * 0.85) * (12 + player.line * 3);

    // Goalkeeper dives during SAVE or GOAL
    let gkDiveY = 0;
    if (player.role === 'GK' && (isSaveMoment || isGoalFlash)) {
      const defendingGoal =
        (latestFeedEvent?.team === 'HOME' && !isHome) ||
        (latestFeedEvent?.team === 'AWAY' && isHome);
      if (defendingGoal) {
        const diveProgress = Math.min(1, eventAgeMs / 650);
        gkDiveY = Math.sin(diveProgress * Math.PI) * (isSaveMoment ? 36 : 24);
      }
    }

    const x = clamp(baseX + linePush + jitterX, 46, 954);
    const y = clamp(baseY + jitterY + gkDiveY, 34, 436);
    const stride = Math.sin(tMs / 140 + idx * 2.1);
    const facingDeg =
      attackingSide === 'HOME'
        ? isHome
          ? Math.sin(oscPhase) * 18
          : 180 + Math.sin(oscPhase) * 18
        : isHome
          ? Math.sin(oscPhase) * 20
          : 180 + Math.sin(oscPhase) * 20;

    return { x, y, stride, facingDeg };
  };

  const homePlayers = FORMATION.map((p, idx) => ({
    ...p,
    ...computePlayerPos(p, 'HOME', idx),
    name: homeSquad[idx] ?? `Player ${p.number}`,
  }));

  const awayPlayers = FORMATION.map((p, idx) => ({
    ...p,
    ...computePlayerPos(p, 'AWAY', idx),
    name: awaySquad[idx] ?? `Player ${p.number}`,
  }));

  // Determine ball position + loft height + previous trail position
  const activePool = attackingSide === 'HOME' ? homePlayers : awayPlayers;
  const fromIdx = 1 + (hashSeed(match.id, passIndex) % (activePool.length - 1));
  const toIdx = 1 + (hashSeed(match.id, passIndex + 1) % (activePool.length - 1));
  const passer = activePool[fromIdx];
  const receiver = activePool[toIdx === fromIdx ? (toIdx % 10) + 1 : toIdx];

  let ballX = 500;
  let ballY = 235;
  let prevBallX = 500;
  let prevBallY = 235;
  let loftHeight = 0; // pixels lifted above shadow (long passes, shots, corners)
  let carrierLabel: string | null = null;

  if (status === 'IN_PLAY') {
    if (isGoalFlash && latestFeedEvent) {
      const striker = (latestFeedEvent.team === 'HOME' ? homePlayers : awayPlayers)[9];
      const targetGoalX = latestFeedEvent.team === 'HOME' ? 984 : 16;
      const targetGoalY = 235 + ((hashSeed(latestFeedEvent.id, 1) % 36) - 18);
      const shotProgress = Math.min(1, eventAgeMs / 680);
      const shotEase = 1 - Math.pow(1 - shotProgress, 2.2);
      ballX = lerp(striker.x, targetGoalX, shotEase);
      ballY = lerp(striker.y, targetGoalY, shotEase);
      prevBallX = striker.x;
      prevBallY = striker.y;
      loftHeight = Math.sin(shotProgress * Math.PI) * 14;
      carrierLabel = `${striker.name} · GOAL!`;
    } else if (isSaveMoment && latestFeedEvent) {
      const shooter = (latestFeedEvent.team === 'HOME' ? homePlayers : awayPlayers)[9];
      const keeper = (latestFeedEvent.team === 'HOME' ? awayPlayers : homePlayers)[0];
      const shotProgress = Math.min(1, eventAgeMs / 750);
      const bounceBack = eventAgeMs > 750 ? Math.min(1, (eventAgeMs - 750) / 700) : 0;
      ballX =
        bounceBack > 0
          ? lerp(keeper.x, keeper.x + (latestFeedEvent.team === 'HOME' ? -65 : 65), bounceBack)
          : lerp(shooter.x, keeper.x, shotProgress);
      ballY =
        bounceBack > 0
          ? lerp(keeper.y, keeper.y + 42, bounceBack)
          : lerp(shooter.y, keeper.y, shotProgress);
      prevBallX = shooter.x;
      prevBallY = shooter.y;
      loftHeight = Math.sin(shotProgress * Math.PI) * 12;
      carrierLabel = `${keeper.name} · SAVE`;
    } else if (isShotWideMoment && latestFeedEvent) {
      const shooter = (latestFeedEvent.team === 'HOME' ? homePlayers : awayPlayers)[8];
      const missX = latestFeedEvent.team === 'HOME' ? 992 : 8;
      const missY = 152;
      const p = Math.min(1, eventAgeMs / 850);
      ballX = lerp(shooter.x, missX, p);
      ballY = lerp(shooter.y, missY, p);
      prevBallX = shooter.x;
      prevBallY = shooter.y;
      loftHeight = Math.sin(p * Math.PI) * 16;
      carrierLabel = `${shooter.name} · WIDE`;
    } else if (isCornerMoment && latestFeedEvent) {
      const cornerX = latestFeedEvent.team === 'HOME' ? 968 : 32;
      const cornerY = 24;
      const boxTargetX = latestFeedEvent.team === 'HOME' ? 885 : 115;
      const boxTargetY = 235;
      const p = Math.min(1, eventAgeMs / 1300);
      ballX = lerp(cornerX, boxTargetX, p);
      ballY = lerp(cornerY, boxTargetY, p) - Math.sin(p * Math.PI) * 28;
      prevBallX = cornerX;
      prevBallY = cornerY;
      loftHeight = Math.sin(p * Math.PI) * 24;
      carrierLabel = 'Corner Kick';
    } else {
      ballX = lerp(passer.x, receiver.x, passEase);
      ballY = lerp(passer.y, receiver.y, passEase);
      prevBallX = passer.x;
      prevBallY = passer.y;
      const passDist = Math.hypot(receiver.x - passer.x, receiver.y - passer.y);
      if (passDist > 165 && passRawT < 0.72) {
        loftHeight = Math.sin((passRawT / 0.72) * Math.PI) * Math.min(18, passDist * 0.06);
      }
      carrierLabel = passEase > 0.7 ? receiver.name : passer.name;
    }
  }

  // Nearest opponent pressing toward ball
  const defendingPool = attackingSide === 'HOME' ? awayPlayers : homePlayers;
  let closestDefIdx = 5;
  let closestDefDist = Infinity;
  defendingPool.forEach((p, idx) => {
    if (idx === 0) return;
    const d = Math.hypot(p.x - ballX, p.y - ballY);
    if (d < closestDefDist) {
      closestDefDist = d;
      closestDefIdx = idx;
    }
  });
  if (status === 'IN_PLAY' && defendingPool[closestDefIdx]) {
    defendingPool[closestDefIdx] = {
      ...defendingPool[closestDefIdx],
      x: lerp(defendingPool[closestDefIdx].x, ballX, 0.24),
      y: lerp(defendingPool[closestDefIdx].y, ballY, 0.24),
    };
  }

  // Referee patrols near play center
  const refX = clamp(lerp(500, ballX, 0.48) - 24, 140, 860);
  const refY = clamp(lerp(235, ballY, 0.42) + 38, 60, 410);

  const netBulgeRight =
    isGoalFlash && latestFeedEvent?.team === 'HOME'
      ? Math.sin(Math.min(1, eventAgeMs / 1100) * Math.PI) * 11
      : 0;
  const netBulgeLeft =
    isGoalFlash && latestFeedEvent?.team === 'AWAY'
      ? Math.sin(Math.min(1, eventAgeMs / 1100) * Math.PI) * 11
      : 0;

  const latestMinute = latestFeedEvent
    ? getFootballMinute(latestFeedEvent.atMs, durationMs)
    : 0;
  const latestTag = latestFeedEvent
    ? latestFeedEvent.type === 'KICK_OFF'
      ? 'KO'
      : latestFeedEvent.type === 'HALF_TIME'
        ? 'HT'
        : latestFeedEvent.type === 'FULL_TIME'
          ? 'FT'
          : `${latestMinute}′`
    : null;

  const { home: homeKit, away: awayKit } = getMatchKitPair(
    match.homeTeam,
    match.awayTeam
  );

  const renderPlayer = (
    player: (typeof homePlayers)[number],
    side: 'HOME' | 'AWAY'
  ) => {
    const isHome = side === 'HOME';
    const isGK = player.role === 'GK';
    const primaryKit = isGK
      ? isHome
        ? '#0EA5E9'
        : '#EC4899'
      : isHome
        ? homeKit.primary
        : awayKit.primary;
    const trimKit = isGK
      ? '#FFFFFF'
      : isHome
        ? homeKit.trim
        : awayKit.trim;
    const skinTone = '#6B3E26';
    const isBallCarrier =
      status === 'IN_PLAY' &&
      Math.hypot(player.x - ballX, player.y - ballY) < 34;

    return (
      <g key={`${side}-${player.number}`} transform={`translate(${player.x}, ${player.y})`}>
        {/* Soft floodlit turf cast shadow */}
        <ellipse
          cx="4"
          cy="11"
          rx="14"
          ry="7"
          fill="#021109"
          fillOpacity="0.52"
        />

        {/* Subtle active possession ring on turf */}
        {isBallCarrier && (
          <ellipse
            cx="0"
            cy="2"
            rx="21"
            ry="15"
            fill="none"
            stroke="#FDE047"
            strokeOpacity="0.75"
            strokeWidth="1.6"
            strokeDasharray="4 3"
          />
        )}

        {/* Animated running boots */}
        <g transform={`rotate(${player.facingDeg})`}>
          <ellipse
            cx={3 + player.stride * 4.5}
            cy="-5.5"
            rx="4.2"
            ry="2.2"
            fill="#111827"
            stroke="#FFFFFF"
            strokeWidth="0.6"
          />
          <ellipse
            cx={-2 - player.stride * 4.5}
            cy="5.5"
            rx="4.2"
            ry="2.2"
            fill="#111827"
            stroke="#FFFFFF"
            strokeWidth="0.6"
          />

          {/* Shoulders / Jersey torso */}
          <rect
            x="-9.5"
            y="-12.5"
            width="19"
            height="25"
            rx="8.5"
            fill={primaryKit}
            stroke={trimKit}
            strokeWidth="1.5"
          />
          {/* Subtle kit stripe & collar */}
          <rect
            x="-3"
            y="-11.5"
            width="6"
            height="23"
            rx="2"
            fill={trimKit}
            fillOpacity="0.22"
          />
          {/* Arms */}
          <circle cx="1" cy="-13" r="3" fill={skinTone} />
          <circle cx="1" cy="13" r="3" fill={skinTone} />

          {/* Head + hair from broadcast camera angle */}
          <circle cx="2" cy="0" r="6.4" fill={skinTone} stroke="#1F1209" strokeWidth="0.8" />
          <path
            d="M -3.8 -3.5 A 6 6 0 0 1 6.5 -2.2 A 5.5 5.5 0 0 0 -3.8 -3.5 Z"
            fill="#18181B"
          />
        </g>

        {/* Crisp jersey squad number */}
        <text
          x="0"
          y="16.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fillOpacity="0.92"
          fontSize="9"
          fontWeight="800"
          fontFamily="var(--spinx-font-mono)"
          style={{ paintOrder: 'stroke', stroke: '#04120A', strokeWidth: '2.5px' }}
        >
          {player.number}
        </text>
      </g>
    );
  };

  return (
    <div className="relative overflow-hidden rounded-xl border border-[#244E38] bg-[#07150E] shadow-inner">
      <svg
        className="block h-auto w-full select-none"
        viewBox="0 0 1000 470"
        role="img"
        aria-label={`${match.homeTeam} versus ${match.awayTeam}, live stadium broadcast pitch`}
      >
        <defs>
          {/* Rich natural stadium turf gradient */}
          <linearGradient id="turf-base" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#1A653A" />
            <stop offset="50%" stopColor="#217846" />
            <stop offset="100%" stopColor="#165A33" />
          </linearGradient>

          {/* Subtle turf blade grain pattern */}
          <pattern id="turf-grain" width="12" height="12" patternUnits="userSpaceOnUse">
            <rect width="12" height="12" fill="none" />
            <circle cx="3" cy="4" r="0.65" fill="#A7F3D0" fillOpacity="0.06" />
            <circle cx="9" cy="10" r="0.55" fill="#052E16" fillOpacity="0.09" />
            <line x1="0" y1="6" x2="12" y2="6" stroke="#FFFFFF" strokeOpacity="0.018" strokeWidth="0.6" />
          </pattern>

          {/* Net mesh pattern */}
          <pattern id="goal-net-mesh" width="7" height="7" patternUnits="userSpaceOnUse">
            <path
              d="M 0 0 L 7 7 M 7 0 L 0 7"
              stroke="rgba(255,255,255,0.42)"
              strokeWidth="0.7"
            />
          </pattern>

          {/* Floodlight radial corner pools */}
          <radialGradient id="flood-tl" cx="15%" cy="10%" r="52%">
            <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#FFFBEB" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="flood-br" cx="85%" cy="90%" r="52%">
            <stop offset="0%" stopColor="#ECFDF5" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#ECFDF5" stopOpacity="0" />
          </radialGradient>

          {/* LED perimeter board gradient */}
          <linearGradient id="led-board" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#091118" />
            <stop offset="25%" stopColor="#0E4A24" />
            <stop offset="50%" stopColor="#0D1924" />
            <stop offset="75%" stopColor="#0E4A24" />
            <stop offset="100%" stopColor="#091118" />
          </linearGradient>

          {/* Worn goalmouth grass tint */}
          <radialGradient id="goal-wear" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#4A4223" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#1B693C" stopOpacity="0" />
          </radialGradient>

          <filter id="ball-shadow-blur" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
        </defs>

        {/* Stadium Concrete & Synthetic Track Apron */}
        <rect width="1000" height="470" fill="#08140E" />
        <rect x="14" y="14" width="972" height="442" rx="6" fill="#103622" />

        {/* Digital LED Advertising Perimeter Hoardings (Top & Bottom) */}
        <g>
          <rect x="44" y="4" width="912" height="10" rx="2" fill="url(#led-board)" stroke="#1E3A2F" strokeWidth="0.6" />
          <text x="155" y="11" fill="#4ADE80" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            BET MTAANI · NAIROBI
          </text>
          <text x="385" y="11" fill="#FDE047" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            VIRTUAL PREMIER
          </text>
          <text x="615" y="11" fill="#FFFFFF" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            M-PESA EXPRESS
          </text>
          <text x="845" y="11" fill="#4ADE80" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            FAIR PLAY SERVER
          </text>

          <rect x="44" y="456" width="912" height="10" rx="2" fill="url(#led-board)" stroke="#1E3A2F" strokeWidth="0.6" />
          <text x="200" y="463" fill="#FDE047" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            {match.leagueName.toUpperCase()}
          </text>
          <text x="500" y="463" fill="#4ADE80" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            LIVE SERVER MATCH ENGINE
          </text>
          <text x="800" y="463" fill="#FFFFFF" fontSize="6.5" fontWeight="900" letterSpacing="1.5" textAnchor="middle">
            BET MTAANI STADIUM
          </text>
        </g>

        {/* Main Lush Grass Field */}
        <rect x="34" y="22" width="932" height="426" fill="url(#turf-base)" />

        {/* Alternating Cross-Cut Mowing Bands */}
        {Array.from({ length: 14 }, (_, stripe) => (
          <rect
            key={stripe}
            x={34 + stripe * 66.57}
            y="22"
            width="66.57"
            height="426"
            fill={stripe % 2 === 0 ? '#A7F3D0' : '#052E16'}
            fillOpacity={stripe % 2 === 0 ? '0.075' : '0.09'}
          />
        ))}
        {/* Horizontal subtle mower cross-bands */}
        {[0, 2, 4].map((row) => (
          <rect
            key={row}
            x="34"
            y={22 + row * 85.2}
            width="932"
            height="85.2"
            fill="#FFFFFF"
            fillOpacity="0.022"
          />
        ))}
        {/* Turf Micro Grain + Goalmouth Wear */}
        <rect x="34" y="22" width="932" height="426" fill="url(#turf-grain)" />
        <ellipse cx="44" cy="235" rx="26" ry="52" fill="url(#goal-wear)" />
        <ellipse cx="956" cy="235" rx="26" ry="52" fill="url(#goal-wear)" />
        <circle cx="500" cy="235" r="24" fill="url(#goal-wear)" fillOpacity="0.6" />

        {/* Stadium Floodlight Illumination Pools */}
        <rect x="34" y="22" width="932" height="426" fill="url(#flood-tl)" pointerEvents="none" />
        <rect x="34" y="22" width="932" height="426" fill="url(#flood-br)" pointerEvents="none" />

        {/* Crisp Painted Chalk Markings */}
        <g fill="none" stroke="rgba(255,255,255,0.84)" strokeWidth="2.2">
          {/* Outer Touchlines & Goal Lines */}
          <rect x="34" y="22" width="932" height="426" rx="1" />
          {/* Halfway Line & Center Circle */}
          <path d="M 500 22 V 448" />
          <circle cx="500" cy="235" r="64" />
          {/* Left & Right 18-Yard Penalty Boxes */}
          <rect x="34" y="102" width="136" height="266" />
          <rect x="830" y="102" width="136" height="266" />
          {/* Left & Right 6-Yard Goal Areas */}
          <rect x="34" y="168" width="48" height="134" />
          <rect x="918" y="168" width="48" height="134" />
          {/* Penalty Arcs ("D") */}
          <path d="M 170 183 A 58 58 0 0 1 170 287" />
          <path d="M 830 183 A 58 58 0 0 0 830 287" />
          {/* Corner Quadrants */}
          <path d="M 34 34 A 12 12 0 0 0 46 22" />
          <path d="M 34 436 A 12 12 0 0 1 46 448" />
          <path d="M 966 34 A 12 12 0 0 1 954 22" />
          <path d="M 966 436 A 12 12 0 0 0 954 448" />
        </g>

        {/* Penalty & Center Chalk Spots */}
        <g fill="rgba(255,255,255,0.9)">
          <circle cx="118" cy="235" r="3" />
          <circle cx="882" cy="235" r="3" />
          <circle cx="500" cy="235" r="3.5" />
        </g>

        {/* Corner Flags */}
        {[
          { x: 34, y: 22 },
          { x: 34, y: 448 },
          { x: 966, y: 22 },
          { x: 966, y: 448 },
        ].map((flag, i) => (
          <g key={i}>
            <circle cx={flag.x} cy={flag.y} r="2.2" fill="#FFFFFF" />
            <polygon
              points={`${flag.x},${flag.y} ${flag.x + (i >= 2 ? 7 : -7)},${flag.y - 5} ${flag.x},${flag.y - 8}`}
              fill="#FACC15"
            />
          </g>
        ))}

        {/* Realistic 3D Box Goal Frames & Bulging Nets */}
        {/* Left Goal (Home Defended) */}
        <g>
          <path
            d={`M 34 190 L ${12 - netBulgeLeft} 194 L ${12 - netBulgeLeft} 276 L 34 280 Z`}
            fill="url(#goal-net-mesh)"
            stroke="rgba(255,255,255,0.75)"
            strokeWidth="1.4"
          />
          <line x1="34" y1="190" x2={12 - netBulgeLeft} y2="194" stroke="#E2E8F0" strokeWidth="2.4" />
          <line x1="34" y1="280" x2={12 - netBulgeLeft} y2="276" stroke="#E2E8F0" strokeWidth="2.4" />
          <circle cx="34" cy="190" r="3" fill="#FFFFFF" />
          <circle cx="34" cy="280" r="3" fill="#FFFFFF" />
        </g>

        {/* Right Goal (Away Defended) */}
        <g>
          <path
            d={`M 966 190 L ${988 + netBulgeRight} 194 L ${988 + netBulgeRight} 276 L 966 280 Z`}
            fill="url(#goal-net-mesh)"
            stroke="rgba(255,255,255,0.75)"
            strokeWidth="1.4"
          />
          <line x1="966" y1="190" x2={988 + netBulgeRight} y2="194" stroke="#E2E8F0" strokeWidth="2.4" />
          <line x1="966" y1="280" x2={988 + netBulgeRight} y2="276" stroke="#E2E8F0" strokeWidth="2.4" />
          <circle cx="966" cy="190" r="3" fill="#FFFFFF" />
          <circle cx="966" cy="280" r="3" fill="#FFFFFF" />
        </g>

        {/* Pass / Shot Motion Trail */}
        {status === 'IN_PLAY' && Math.hypot(ballX - prevBallX, ballY - prevBallY) > 18 && (
          <line
            x1={lerp(prevBallX, ballX, 0.45)}
            y1={lerp(prevBallY, ballY, 0.45)}
            x2={ballX}
            y2={ballY}
            stroke={isGoalFlash ? '#4ADE80' : '#FFFFFF'}
            strokeOpacity={isGoalFlash ? '0.65' : '0.32'}
            strokeWidth={isGoalFlash ? '3.5' : '2.2'}
            strokeLinecap="round"
            strokeDasharray="6 4"
          />
        )}

        {/* Match Referee & Linesmen */}
        <g transform={`translate(${refX}, ${refY})`}>
          <ellipse cx="3" cy="9" rx="10" ry="5" fill="#021109" fillOpacity="0.4" />
          <rect x="-7" y="-9" width="14" height="18" rx="6" fill="#18181B" stroke="#FACC15" strokeWidth="1.2" />
          <circle cx="0" cy="0" r="4.5" fill="#3F2E21" />
          {isCardMoment && (
            <rect x="6" y="-16" width="8" height="11" rx="1.5" fill="#FACC15" stroke="#111827" strokeWidth="0.9" />
          )}
        </g>
        {/* Top & Bottom Assistant Referees */}
        <circle cx={clamp(ballX, 80, 500)} cy="17" r="4.2" fill="#FACC15" stroke="#111827" strokeWidth="1" />
        <circle cx={clamp(ballX, 500, 920)} cy="453" r="4.2" fill="#FACC15" stroke="#111827" strokeWidth="1" />

        {/* Home & Away 22 Players with Cast Shadows & Kits */}
        {homePlayers.map((p) => renderPlayer(p, 'HOME'))}
        {awayPlayers.map((p) => renderPlayer(p, 'AWAY'))}

        {/* Realistic Football with Separated Loft Shadow & Seam Pattern */}
        {status === 'IN_PLAY' && (
          <g>
            {/* Turf shadow separates down-right as ball lofts into the air */}
            <ellipse
              cx={ballX + 3 + loftHeight * 0.55}
              cy={ballY + 5 + loftHeight * 0.65}
              rx={Math.max(4.5, 8.5 - loftHeight * 0.14)}
              ry={Math.max(2.8, 5 - loftHeight * 0.09)}
              fill="#021109"
              fillOpacity={Math.max(0.28, 0.58 - loftHeight * 0.015)}
              filter="url(#ball-shadow-blur)"
            />
            <g
              transform={`translate(${ballX}, ${ballY - loftHeight}) scale(${1 + loftHeight * 0.018})`}
            >
              <circle cx="0" cy="0" r="8.5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="1.4" />
              <polygon points="0,-3.5 3.3,-1.1 2.1,2.8 -2.1,2.8 -3.3,-1.1" fill="#0F172A" />
              <path
                d="M 0 -3.5 L 0 -8.2 M 3.3 -1.1 L 7.8 -2.6 M 2.1 2.8 L 5.2 6.8 M -2.1 2.8 L -5.2 6.8 M -3.3 -1.1 L -7.8 -2.6"
                stroke="#0F172A"
                strokeWidth="0.9"
              />
              <circle cx="-2.8" cy="-3.2" r="2" fill="#FFFFFF" fillOpacity="0.55" />
            </g>
          </g>
        )}
      </svg>

      {/* Top Broadcast HUD Overlay */}
      <div className="pointer-events-none absolute left-2.5 top-3.5 flex items-center gap-2 rounded-md border border-white/15 bg-[#07130f]/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/95 backdrop-blur-sm">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            status === 'IN_PLAY' ? 'bg-[#22d3a6]' : 'bg-[#FDE047]'
          }`}
        />
        <span>
          {status === 'IN_PLAY'
            ? carrierLabel
              ? `Live · ${carrierLabel}`
              : 'Live Pitch'
            : status === 'FINISHED'
              ? 'Full Time'
              : 'Starting XI'}
        </span>
      </div>

      {/* Kit Legend HUD */}
      <div className="pointer-events-none absolute right-2.5 top-3.5 hidden sm:flex items-center gap-2.5 rounded-md border border-white/10 bg-[#07130f]/90 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
        <span className="flex items-center gap-1.5">
          <i
            className="h-2.5 w-2.5 rounded-sm border"
            style={{ backgroundColor: homeKit.primary, borderColor: homeKit.trim }}
          />
          {getTeamCode(match.homeTeam)}
        </span>
        <span className="text-white/30">·</span>
        <span className="flex items-center gap-1.5">
          <i
            className="h-2.5 w-2.5 rounded-sm border"
            style={{ backgroundColor: awayKit.primary, borderColor: awayKit.trim }}
          />
          {getTeamCode(match.awayTeam)}
        </span>
      </div>

      {/* Broadcast Goal Celebration Banner inside Pitch */}
      {isGoalFlash && latestFeedEvent && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center px-4">
          <div className="rounded-xl border border-[#FDE047]/60 bg-[#07150E]/90 px-5 py-2.5 text-center shadow-2xl backdrop-blur-sm">
            <p className="font-display text-lg sm:text-xl font-black tracking-wider text-[#FDE047]">
              GOAL · {latestFeedEvent.team === 'HOME' ? match.homeTeam : match.awayTeam}!
            </p>
            <p className="font-mono-tabular text-xs font-bold text-white">
              {match.homeTeam} {match.currentScore.home} – {match.currentScore.away}{' '}
              {match.awayTeam} ({latestMinute}′)
            </p>
          </div>
        </div>
      )}

      {/* Synchronized Server Feed Live Ticker Inside the Screening */}
      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#06110D]/95 px-3 py-2 text-xs text-white">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-extrabold ${
              latestFeedEvent?.type === 'GOAL'
                ? 'bg-[#159E0D] text-white'
                : 'bg-white/10 text-[#FDE047]'
            }`}
          >
            {latestTag ?? 'FEED'}
          </span>
          <p className="truncate text-xs font-medium text-[#E2E8F0]">
            {latestFeedEvent
              ? latestFeedEvent.detail
              : status === 'UPCOMING'
                ? 'Awaiting kick-off whistle from the match server…'
                : 'Live server commentary active.'}
          </p>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1 shrink-0 text-[10px] font-bold uppercase tracking-wider text-[#34D399]">
          <Activity className="h-3 w-3" aria-hidden="true" />
          <span>Server Live</span>
        </span>
      </div>
    </div>
  );
}

export function FootballGame({
  balance,
  config: initialConfig,
  pausedForBreak,
  onWalletChange,
  externalStake,
  onExternalStakeChange,
}: FootballGameProps) {
  const [snapshot, setSnapshot] = useState<FootballStateSnapshot | null>(null);
  const [footballConfig, setFootballConfig] = useState(initialConfig);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [stakeInput, setStakeInput] = useState(() =>
    externalStake !== undefined ? String(externalStake) : '100'
  );
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [betFeedback, setBetFeedback] = useState<string | null>(null);
  const [feedTab, setFeedTab] = useState<'timeline' | 'stats' | 'lineups'>('timeline');
  const [sideTab, setSideTab] = useState<'bets' | 'standings' | 'results'>('bets');

  useEffect(() => {
    setFootballConfig(initialConfig);
  }, [initialConfig]);

  useEffect(() => {
    if (externalStake !== undefined && Number(stakeInput) !== externalStake) {
      setStakeInput(String(externalStake));
    }
  }, [externalStake]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    let requestInFlight = false;

    const refresh = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const response = await fetchFootballState();
        if (!active) return;
        setSnapshot(response.state);
        setFootballConfig(response.config);
        setClockOffsetMs(response.state.serverTimeMs - Date.now());
        if (
          selectedMatchId &&
          response.state.matches.some(
            (match) => match.id === selectedMatchId && match.status === 'FINISHED'
          )
        ) {
          setSelectedMatchId(null);
        }
        setError(null);
        onWalletChange(response.wallet);
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Unable to synchronize virtual football.'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
          requestInFlight = false;
        }
      }
    };

    void refresh();
    const refreshId = window.setInterval(() => void refresh(), 750);
    return () => {
      active = false;
      window.clearInterval(refreshId);
    };
  }, [onWalletChange, selectedMatchId]);

  useEffect(() => {
    const clockId = window.setInterval(() => {
      setNowMs(Date.now() + clockOffsetMs);
    }, 100);
    return () => window.clearInterval(clockId);
  }, [clockOffsetMs]);

  const activeMatches = useMemo(
    () => snapshot?.matches.filter((match) => match.status !== 'FINISHED') ?? [],
    [snapshot]
  );

  const visibleFixtures = useMemo(() => {
    if (leagueFilter === 'ALL') return activeMatches;
    return activeMatches.filter((m) => m.leagueName === leagueFilter);
  }, [activeMatches, leagueFilter]);

  const selectedMatch =
    snapshot?.matches.find((match) => match.id === selectedMatchId) ??
    visibleFixtures.find((match) => match.status === 'IN_PLAY') ??
    visibleFixtures[0] ??
    activeMatches.find((match) => match.status === 'IN_PLAY') ??
    activeMatches[0] ??
    snapshot?.matches[0] ??
    null;

  const postMatchWindow = useMemo(() => {
    if (!snapshot) return null;
    const finishedMatches = snapshot.matches
      .filter((match) => match.status === 'FINISHED' && match.endsAtMs <= nowMs)
      .sort((a, b) => b.endsAtMs - a.endsAtMs);
    for (const finished of finishedMatches) {
      const next = snapshot.matches
        .filter(
          (match) =>
            match.leagueId === finished.leagueId &&
            match.status === 'UPCOMING' &&
            match.kickoffAtMs >= finished.endsAtMs
        )
        .sort((a, b) => a.kickoffAtMs - b.kickoffAtMs)[0];
      if (next && nowMs < next.kickoffAtMs) {
        return {
          finished,
          next,
          seconds: Math.ceil((next.kickoffAtMs - nowMs) / 1000),
        };
      }
    }
    return null;
  }, [nowMs, snapshot]);

  const currentStandings =
    snapshot?.standings.filter(
      (standing) => standing.leagueId === selectedMatch?.leagueId
    ) ?? [];

  const updateStake = (nextVal: string) => {
    setStakeInput(nextVal);
    setBetFeedback(null);
    const n = Number(nextVal);
    if (Number.isInteger(n) && n >= MIN_DEMO_STAKE && onExternalStakeChange) {
      onExternalStakeChange(n);
    }
  };

  const submitBet = async (selection: FootballSelection) => {
    if (!selectedMatch || submitting) return;
    setSubmitting(true);
    setError(null);
    setBetFeedback(null);
    try {
      const stakeNum = Number(stakeInput);
      const response = await postFootballBet(selectedMatch.id, selection, stakeNum);
      setSnapshot(response.state);
      onWalletChange(response.wallet);
      setBetFeedback(
        `Placed ${stakeNum.toLocaleString()} Ksh on ${selection} (${FOOTBALL_ODDS[selection].toFixed(2)}×)`
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not place virtual bet.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectedClock = selectedMatch ? getMatchClock(selectedMatch, nowMs) : null;
  const marketCutoffMs = footballConfig.marketCutoffSeconds * 1000;
  const marketOpen = selectedMatch
    ? nowMs < selectedMatch.kickoffAtMs - marketCutoffMs ||
      (nowMs >= selectedMatch.kickoffAtMs &&
        nowMs < selectedMatch.endsAtMs &&
        footballConfig.inPlayEnabled &&
        nowMs < selectedMatch.endsAtMs - marketCutoffMs)
    : false;
  const selectedStatus = selectedMatch
    ? nowMs < selectedMatch.kickoffAtMs
      ? 'UPCOMING'
      : nowMs < selectedMatch.endsAtMs
        ? 'IN_PLAY'
        : 'FINISHED'
    : null;
  const marketLabel =
    selectedStatus === 'IN_PLAY' ? 'IN-PLAY OPEN' : 'PRE-MATCH OPEN';
  const selectedDurationMs = selectedMatch
    ? selectedMatch.endsAtMs - selectedMatch.kickoffAtMs
    : 0;
  const elapsedMs = selectedMatch
    ? Math.max(0, Math.min(selectedDurationMs, nowMs - selectedMatch.kickoffAtMs))
    : 0;
  const matchMinute = getFootballMinute(elapsedMs, selectedDurationMs);
  const numericStake = Math.max(0, Math.floor(Number(stakeInput) || 0));

  return (
    <div className="space-y-2.5 sm:space-y-3.5">
      {/* Compact Top League Filter & Fixture Switcher Strip */}
      <div className="space-y-2 rounded-xl border border-[#D6DEE8] bg-white px-3 py-2 sm:px-3.5 sm:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* League Filter Row */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto pb-0.5">
          <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Filter by league">
            <button
              type="button"
              onClick={() => {
                setLeagueFilter('ALL');
                setBetFeedback(null);
              }}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap min-h-[32px] ${
                leagueFilter === 'ALL'
                  ? 'bg-[#159E0D] text-white'
                  : 'bg-[#F1F5F9] text-[#475569] hover:text-[#111827]'
              }`}
            >
              All Leagues
            </button>
            {footballConfig.leagueNames.map((league) => {
              const active = leagueFilter === league;
              return (
                <button
                  key={league}
                  type="button"
                  onClick={() => {
                    setLeagueFilter(league);
                    const nextInLeague = activeMatches.find((m) => m.leagueName === league);
                    if (nextInLeague) setSelectedMatchId(nextInLeague.id);
                    setBetFeedback(null);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap min-h-[32px] ${
                    active
                      ? 'bg-[#159E0D] text-white'
                      : 'bg-[#F1F5F9] text-[#475569] hover:text-[#111827]'
                  }`}
                >
                  {getLeagueShortLabel(league)}
                </button>
              );
            })}
          </div>

          {postMatchWindow && (
            <div className="hidden md:inline-flex items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 text-[11px] font-bold text-[#166534] whitespace-nowrap shrink-0">
              <span>
                FT {getTeamCode(postMatchWindow.finished.homeTeam)}{' '}
                {postMatchWindow.finished.finalScore?.home}–
                {postMatchWindow.finished.finalScore?.away}{' '}
                {getTeamCode(postMatchWindow.finished.awayTeam)}
              </span>
              <span className="text-[#94A3B8]">·</span>
              <span className="font-mono-tabular">Next {postMatchWindow.seconds}s</span>
            </div>
          )}
        </div>

        {/* Fixture Buttons */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 sm:pb-0">
          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#111827] whitespace-nowrap shrink-0 pr-1.5 border-r border-[#E2E8F0]">
            <Trophy className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
            <span>Matches</span>
          </span>
          {visibleFixtures.map((match) => {
            const isSelected = selectedMatch?.id === match.id;
            const isLive = match.status === 'IN_PLAY';
            const countdown = Math.max(0, Math.ceil((match.kickoffAtMs - nowMs) / 1000));
            return (
              <button
                key={match.id}
                type="button"
                onClick={() => {
                  setSelectedMatchId(match.id);
                  setBetFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                  isSelected
                    ? 'border-[#159E0D] bg-[#F0FDF4] text-[#0F172A]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#94A3B8]'
                }`}
              >
                <span
                  className={`font-mono-tabular text-[10px] font-extrabold ${
                    isLive ? 'text-[#DC2626]' : 'text-[#159E0D]'
                  }`}
                >
                  {isLive ? 'LIVE' : `${countdown}s`}
                </span>
                <span>
                  {getTeamCode(match.homeTeam)} v {getTeamCode(match.awayTeam)}
                </span>
                {isLive && (
                  <span className="font-mono-tabular text-[#0F172A]">
                    {match.currentScore.home}:{match.currentScore.away}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-semibold text-[#DC2626]"
        >
          {error}
        </div>
      )}

      {pausedForBreak && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs font-semibold text-[#92400E]">
          Betting is paused while your responsible-play break is active.
        </div>
      )}

      {loading && !snapshot ? (
        <div className="rounded-xl border border-[#D6DEE8] bg-white p-8 text-center text-sm text-[#64748B]">
          Synchronizing match clock and server feed…
        </div>
      ) : (
        /* Side-by-Side Desktop Cockpit / Mobile Zero-Scroll Pitch -> 1X2 Slip -> Server Feed */
        <div className="grid grid-cols-1 gap-3.5 sm:gap-4 lg:grid-cols-12 items-start">
          {/* LEFT TOP: Live Match Screening */}
          <section className="order-1 lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-1">
            {selectedMatch && selectedClock ? (
              <article className="overflow-hidden rounded-xl border border-[#16382b] bg-[#0b1713] text-white shadow-[0_14px_34px_-14px_rgba(15,23,42,0.65)]">
                {/* Slim Broadcast Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0D1E17] px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {selectedStatus === 'IN_PLAY' ? (
                      <Radio className="h-3.5 w-3.5 text-[#EF4444] shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock3 className="h-3.5 w-3.5 text-[#FDE047] shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate text-[11px] font-bold uppercase tracking-wider text-[#9FB8A9]">
                      {selectedMatch.leagueName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                        selectedStatus === 'IN_PLAY'
                          ? 'bg-[#DC2626]/20 text-[#FCA5A5]'
                          : 'bg-white/10 text-[#D3DFD8]'
                      }`}
                    >
                      {selectedStatus === 'IN_PLAY'
                        ? `LIVE · ${matchMinute}′`
                        : selectedStatus === 'FINISHED'
                          ? 'FULL TIME'
                          : `KICKOFF IN ${String(selectedClock.seconds).padStart(2, '0')}s`}
                    </span>
                    <span className="font-mono-tabular text-xs font-extrabold text-[#FDE047]">
                      {String(selectedClock.seconds).padStart(2, '0')}s
                    </span>
                  </div>
                </div>

                {/* Compact Scoreboard + Live Pitch Screening */}
                <div className="px-3.5 pt-3 pb-3.5 sm:px-5 space-y-3">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-[#22d3a6]/40 bg-[#22d3a6]/10 font-display text-xs font-black text-[#4de1bd]">
                        {getTeamCode(selectedMatch.homeTeam)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs sm:text-sm font-extrabold">
                          {selectedMatch.homeTeam}
                        </p>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#739385]">
                          Home
                        </p>
                      </div>
                    </div>

                    <div className="min-w-[84px] text-center">
                      <p className="font-mono-tabular text-3xl sm:text-4xl font-black tracking-wider">
                        {selectedMatch.currentScore.home}
                        <span className="mx-1 text-white/30">:</span>
                        {selectedMatch.currentScore.away}
                      </p>
                      <p className="text-[9px] font-bold uppercase tracking-wider text-[#9FB8A9]">
                        {selectedStatus === 'FINISHED'
                          ? 'Full time'
                          : selectedStatus === 'UPCOMING'
                            ? 'Pre-match'
                            : matchMinute < 45
                              ? `1H · ${getFootballPhase(elapsedMs, selectedDurationMs)}`
                              : `2H · ${getFootballPhase(elapsedMs, selectedDurationMs)}`}
                      </p>
                    </div>

                    <div className="flex min-w-0 flex-row-reverse items-center gap-2.5 text-right sm:flex-row sm:text-left sm:justify-end">
                      <div className="min-w-0 sm:text-right">
                        <p className="truncate text-xs sm:text-sm font-extrabold">
                          {selectedMatch.awayTeam}
                        </p>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#a99c77]">
                          Away
                        </p>
                      </div>
                      <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-[#f3c768]/40 bg-[#f3c768]/10 font-display text-xs font-black text-[#f3c768]">
                        {getTeamCode(selectedMatch.awayTeam)}
                      </div>
                    </div>
                  </div>

                  <FootballPitch
                    match={selectedMatch}
                    status={selectedStatus}
                    elapsedMs={elapsedMs}
                    durationMs={selectedDurationMs}
                  />
                </div>

                {/* Compact Telemetry Strip */}
                <div className="grid grid-cols-3 border-t border-white/10 bg-black/25 text-center text-xs">
                  <div className="px-2 py-2">
                    <span className="font-mono-tabular font-black text-[#55dfbd]">
                      {selectedMatch.stats.home.possession}%
                    </span>
                    <span className="ml-1.5 text-[10px] font-semibold text-white/50 uppercase">
                      Poss
                    </span>
                  </div>
                  <div className="border-x border-white/10 px-2 py-2 font-mono-tabular font-black">
                    <span>{selectedMatch.stats.home.shotsOnTarget}</span>
                    <span className="mx-1.5 text-[10px] text-white/45">SOT</span>
                    <span>{selectedMatch.stats.away.shotsOnTarget}</span>
                  </div>
                  <div className="px-2 py-2">
                    <span className="font-mono-tabular font-black text-[#f3c768]">
                      {selectedMatch.stats.away.possession}%
                    </span>
                    <span className="ml-1.5 text-[10px] font-semibold text-white/50 uppercase">
                      Poss
                    </span>
                  </div>
                </div>
              </article>
            ) : (
              <div className="rounded-xl border border-[#D6DEE8] bg-white p-8 text-center text-sm text-[#64748B]">
                No fixtures scheduled yet. Waiting for server match schedule…
              </div>
            )}
          </section>

          {/* LEFT BOTTOM (Desktop) / Below Slip (Mobile): Integrated Server Feed */}
          {selectedMatch && (
            <section className="order-3 lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-2 overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                <div
                  className="flex items-center border-b border-[#E6EAF0] px-3 sm:px-4"
                  role="tablist"
                  aria-label="Live server feed tabs"
                >
                  {(
                    [
                      { id: 'timeline', label: `Server Feed (${selectedMatch.events.length})` },
                      { id: 'stats', label: 'Match Stats' },
                      { id: 'lineups', label: 'Line-Ups' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={feedTab === tab.id}
                      onClick={() => setFeedTab(tab.id)}
                      className={`border-b-2 px-3 py-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        feedTab === tab.id
                          ? 'border-[#159E0D] text-[#159E0D]'
                          : 'border-transparent text-[#64748B] hover:text-[#111827]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                  <span className="ml-auto hidden sm:inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#159E0D]">
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Live Sync</span>
                  </span>
                </div>

                {feedTab === 'timeline' && (
                  <div className="p-3.5 sm:p-4" role="tabpanel">
                    {selectedMatch.events.length ? (
                      <ol className="max-h-[250px] overflow-y-auto space-y-1.5 pr-1">
                        {[...selectedMatch.events].reverse().slice(0, 14).map((event) => {
                          const minute = getFootballMinute(event.atMs, selectedDurationMs);
                          const eventTeam =
                            event.team === 'HOME'
                              ? selectedMatch.homeTeam
                              : event.team === 'AWAY'
                                ? selectedMatch.awayTeam
                                : 'Match official';
                          const isGoal = event.type === 'GOAL';
                          return (
                            <li
                              key={event.id}
                              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 ${
                                isGoal ? 'border border-[#BBF7D0] bg-[#F0FDF4]' : 'bg-[#F8FAFC]'
                              }`}
                            >
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-black ${
                                  isGoal
                                    ? 'bg-[#159E0D] text-white'
                                    : event.type === 'YELLOW_CARD'
                                      ? 'bg-[#FDE047] text-[#422006]'
                                      : 'bg-[#E2E8F0] text-[#334155]'
                                }`}
                              >
                                {isGoal ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : event.type === 'SUBSTITUTION' ? (
                                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : event.type === 'HALF_TIME' ? (
                                  'HT'
                                ) : event.type === 'FULL_TIME' ? (
                                  'FT'
                                ) : event.type === 'YELLOW_CARD' ? (
                                  'YC'
                                ) : event.type === 'CORNER' ? (
                                  'CK'
                                ) : event.type === 'FOUL' ? (
                                  'FK'
                                ) : event.type === 'KICK_OFF' ? (
                                  'KO'
                                ) : (
                                  'EV'
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`text-xs font-bold ${
                                    isGoal ? 'text-[#14532D]' : 'text-[#1E293B]'
                                  }`}
                                >
                                  {event.detail}
                                </p>
                                <p className="truncate text-[10px] text-[#64748B]">
                                  {eventTeam}
                                  {event.team !== 'NEUTRAL'
                                    ? ` · ${event.team === 'HOME' ? getTeamCode(selectedMatch.homeTeam) : getTeamCode(selectedMatch.awayTeam)}`
                                    : ''}
                                </p>
                              </div>
                              <span className="font-mono-tabular text-[11px] font-extrabold text-[#475569] shrink-0">
                                {event.type === 'KICK_OFF'
                                  ? 'KO'
                                  : event.type === 'HALF_TIME'
                                    ? 'HT'
                                    : event.type === 'FULL_TIME'
                                      ? 'FT'
                                      : `${minute}′`}
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <p className="rounded-lg bg-[#F8FAFC] px-3 py-4 text-xs text-[#64748B]">
                        {selectedStatus === 'UPCOMING'
                          ? 'Match feed connected — awaiting kick-off whistle.'
                          : 'Waiting for first confirmed event from the match server.'}
                      </p>
                    )}
                  </div>
                )}

                {feedTab === 'stats' && (
                  <div className="space-y-3 p-4" role="tabpanel">
                    <div className="flex items-center justify-between text-xs font-extrabold text-[#263344]">
                      <span>{getTeamCode(selectedMatch.homeTeam)}</span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                        Confirmed Server Stats
                      </span>
                      <span>{getTeamCode(selectedMatch.awayTeam)}</span>
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between font-mono-tabular text-xs font-black">
                        <span>{selectedMatch.stats.home.possession}%</span>
                        <span className="text-[10px] font-bold uppercase text-[#64748B]">
                          Possession
                        </span>
                        <span>{selectedMatch.stats.away.possession}%</span>
                      </div>
                      <div className="flex h-2 overflow-hidden rounded-full bg-[#f3c768]">
                        <div
                          className="bg-[#22b98f] transition-[width] duration-700"
                          style={{ width: `${selectedMatch.stats.home.possession}%` }}
                        />
                      </div>
                    </div>
                    {[
                      ['Shots', selectedMatch.stats.home.shots, selectedMatch.stats.away.shots],
                      ['On target', selectedMatch.stats.home.shotsOnTarget, selectedMatch.stats.away.shotsOnTarget],
                      ['Corners', selectedMatch.stats.home.corners, selectedMatch.stats.away.corners],
                      ['Fouls', selectedMatch.stats.home.fouls, selectedMatch.stats.away.fouls],
                      ['Yellow cards', selectedMatch.stats.home.yellowCards, selectedMatch.stats.away.yellowCards],
                      ['Saves', selectedMatch.stats.home.saves, selectedMatch.stats.away.saves],
                    ].map(([label, home, away]) => (
                      <div
                        key={label}
                        className="grid grid-cols-[1fr_auto_1fr] items-center border-t border-[#EDF0F4] py-2 text-xs"
                      >
                        <span className="font-mono-tabular font-extrabold text-[#1E293B]">
                          {home}
                        </span>
                        <span className="px-3 text-[11px] font-medium text-[#64748B]">
                          {label}
                        </span>
                        <span className="text-right font-mono-tabular font-extrabold text-[#1E293B]">
                          {away}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {feedTab === 'lineups' && (
                  <div className="grid gap-4 p-4 sm:grid-cols-2" role="tabpanel">
                    {(
                      [
                        { side: 'HOME', team: selectedMatch.homeTeam, color: '#159e0d' },
                        { side: 'AWAY', team: selectedMatch.awayTeam, color: '#ba8b29' },
                      ] as const
                    ).map(({ side, team, color }) => {
                      const squad = getTeamSquad(team);
                      return (
                        <div key={side}>
                          <div className="mb-2 flex items-center justify-between">
                            <p className="text-xs font-extrabold text-[#172333] truncate">
                              {team}
                            </p>
                            <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-bold text-[#475569]">
                              {side} · 4-3-3
                            </span>
                          </div>
                          <ol className="grid grid-cols-2 gap-1.5">
                            {FORMATION.map((player, index) => (
                              <li
                                key={player.number}
                                className="flex items-center gap-1.5 rounded-md bg-[#F8FAFC] px-2 py-1.5"
                              >
                                <span
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-black text-white"
                                  style={{ backgroundColor: color }}
                                >
                                  {player.number}
                                </span>
                                <span className="min-w-0 truncate text-[10px] font-semibold text-[#334155]">
                                  {squad[index] ?? `Player ${player.number}`}
                                </span>
                                <span className="ml-auto text-[8px] font-bold text-[#64748B]">
                                  {player.role}
                                </span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

          {/* RIGHT (Desktop) / Immediately Under Pitch (Mobile): 1X2 Match Slip + Tabbed Standings */}
          <aside className="order-2 lg:order-none lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-[76px] space-y-3.5 sm:space-y-4">
            {selectedMatch && (
              <section className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
                <div className="flex items-center justify-between bg-[#159E0D] px-4 py-2 sm:py-2.5 text-white">
                  <div>
                    <h2 className="font-display text-sm font-extrabold tracking-tight">
                      Match Slip · 1X2
                    </h2>
                    <p className="text-[11px] text-white/90 truncate max-w-[230px]">
                      {selectedMatch.homeTeam} v {selectedMatch.awayTeam}
                    </p>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                      marketOpen
                        ? 'bg-[#0E7608] text-[#FDE047] ring-1 ring-white/25'
                        : 'bg-black/25 text-white/80'
                    }`}
                  >
                    {marketOpen ? marketLabel : 'SUSPENDED'}
                  </span>
                </div>

                <div className="p-3 sm:p-4 flex flex-col gap-3 sm:gap-3.5">
                  {/* Stake Input + Quick Presets */}
                  <div className="order-2 lg:order-1 space-y-1.5 sm:space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="football-stake-input" className="font-bold text-[#1E293B]">
                        Stake (Ksh)
                      </label>
                      <span className="font-mono-tabular text-[#64748B]">
                        Avail:{' '}
                        <strong className="text-[#0F172A]">
                          {balance.toLocaleString()} Ksh
                        </strong>
                      </span>
                    </div>
                    <input
                      id="football-stake-input"
                      type="number"
                      min={10}
                      step={1}
                      value={stakeInput}
                      onChange={(event) => updateStake(event.target.value)}
                      disabled={submitting || pausedForBreak}
                      className="min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 font-mono-tabular text-sm font-extrabold text-[#0F172A] focus:border-[#159E0D] focus:outline-none"
                    />
                    <div className="grid grid-cols-5 gap-1.5">
                      {QUICK_STAKES.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={submitting || pausedForBreak || preset > balance}
                          onClick={() => updateStake(String(preset))}
                          className={`rounded-md border py-1.5 font-mono-tabular text-xs font-bold transition-colors min-h-[36px] ${
                            numericStake === preset
                              ? 'border-[#159E0D] bg-[#F0FDF4] text-[#159E0D]'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:border-[#94A3B8]'
                          } disabled:opacity-45`}
                        >
                          {preset >= 1000 ? `${preset / 1000}K` : preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Direct 1-Tap 1X2 Betting Controls — First inside slip on mobile! */}
                  <div className="order-1 lg:order-2 space-y-2">
                    {marketOpen && !pausedForBreak && (
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[#159E0D]">
                        <span>Tap outcome to place bet immediately</span>
                        <span className="font-mono-tabular text-[#475569]">
                          Stake {numericStake.toLocaleString()} Ksh
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      {SELECTIONS.map((selection) => {
                        const estReturn = Math.floor(numericStake * FOOTBALL_ODDS[selection.id]);
                        return (
                          <button
                            key={selection.id}
                            type="button"
                            disabled={!marketOpen || pausedForBreak || submitting || numericStake < 10}
                            onClick={() => void submitBet(selection.id)}
                            className="spinx-cta-odd group rounded-xl px-2 py-2.5 text-center disabled:cursor-not-allowed disabled:opacity-50 min-h-[72px] sm:min-h-[78px]"
                          >
                            <span className="block text-[11px] font-bold tracking-wide text-white/90 group-disabled:text-[#64748B]">
                              {selection.shortLabel}
                            </span>
                            <span className="mt-0.5 block font-mono-tabular text-lg font-extrabold text-[#FDE047] group-hover:text-white group-disabled:text-[#64748B]">
                              {FOOTBALL_ODDS[selection.id].toFixed(2)}×
                            </span>
                            <span className="mt-0.5 block font-mono-tabular text-[10px] font-bold text-[#86EFAC] group-hover:text-[#DCFCE7] group-disabled:text-[#64748B]">
                              Win {estReturn.toLocaleString()}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {betFeedback && (
                    <p
                      role="status"
                      className="order-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs font-bold text-[#15803D]"
                    >
                      {betFeedback}
                    </p>
                  )}

                  {!footballConfig.inPlayEnabled && selectedStatus === 'IN_PLAY' ? (
                    <p className="order-4 flex items-center gap-1.5 text-xs font-semibold text-[#64748B]">
                      <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Pre-match betting closed at kickoff.</span>
                    </p>
                  ) : selectedStatus === 'UPCOMING' ? (
                    <p className="order-4 text-[11px] text-[#64748B]">
                      Pre-match markets close {footballConfig.marketCutoffSeconds}s before kickoff.
                    </p>
                  ) : footballConfig.inPlayEnabled && selectedStatus === 'IN_PLAY' ? (
                    <p className="order-4 text-[11px] text-[#64748B]">
                      In-play markets suspend {footballConfig.marketCutoffSeconds}s before full-time.
                    </p>
                  ) : null}
                </div>
              </section>
            )}

            {/* Compact Tabbed Reference Panel: Bets / Standings / Results (No Endless Scroll) */}
            <section className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
              <div
                className="grid grid-cols-3 border-b border-[#E6EAF0] bg-[#F8FAFC] text-xs font-bold"
                role="tablist"
                aria-label="League and bet information"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideTab === 'bets'}
                  onClick={() => setSideTab('bets')}
                  className={`border-b-2 py-2.5 transition-colors ${
                    sideTab === 'bets'
                      ? 'border-[#159E0D] bg-white text-[#159E0D]'
                      : 'border-transparent text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  My Bets ({snapshot?.bets.length ?? 0})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideTab === 'standings'}
                  onClick={() => setSideTab('standings')}
                  className={`border-b-2 py-2.5 transition-colors ${
                    sideTab === 'standings'
                      ? 'border-[#159E0D] bg-white text-[#159E0D]'
                      : 'border-transparent text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  Standings
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideTab === 'results'}
                  onClick={() => setSideTab('results')}
                  className={`border-b-2 py-2.5 transition-colors ${
                    sideTab === 'results'
                      ? 'border-[#159E0D] bg-white text-[#159E0D]'
                      : 'border-transparent text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  Results
                </button>
              </div>

              {sideTab === 'bets' && (
                <div className="max-h-[260px] overflow-y-auto p-3.5 space-y-2" role="tabpanel">
                  {snapshot?.bets.slice(0, 10).map((bet) => (
                    <div
                      key={bet.id}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#111827]">
                          {bet.selection} · {bet.stake.toLocaleString()} Ksh
                        </p>
                        <p className="text-[10px] text-[#64748B]">
                          {bet.market === 'PRE_MATCH' ? 'Pre-match' : 'In-play'} ·{' '}
                          {bet.odds.toFixed(2)}×
                        </p>
                      </div>
                      <span
                        className={`font-mono-tabular font-bold ${
                          bet.status === 'WON'
                            ? 'text-[#15803D]'
                            : bet.status === 'LOST' || bet.status === 'VOID'
                              ? 'text-[#64748B]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {bet.status === 'WON'
                          ? `+${bet.payout.toLocaleString()} Ksh`
                          : bet.status}
                      </span>
                    </div>
                  ))}
                  {!snapshot?.bets.length && (
                    <p className="py-4 text-center text-xs text-[#64748B]">
                      No virtual football bets yet. Pick 1, X, or 2 above.
                    </p>
                  )}
                </div>
              )}

              {sideTab === 'standings' && (
                <div className="p-2" role="tabpanel">
                  {currentStandings.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-[#F8FAFC] text-[9px] font-black uppercase tracking-wider text-[#64748B]">
                          <tr>
                            <th className="px-2 py-2 text-center">#</th>
                            <th className="px-2 py-2">Club</th>
                            <th className="px-1.5 py-2 text-center">P</th>
                            <th className="px-1.5 py-2 text-center">GD</th>
                            <th className="px-2 py-2 text-right">Pts</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFF2F5]">
                          {currentStandings.map((standing) => (
                            <tr
                              key={standing.team}
                              className={standing.position <= 2 ? 'bg-[#FBFDFB]' : ''}
                            >
                              <td className="px-2 py-2 text-center font-mono-tabular text-[11px] font-bold text-[#64748B]">
                                {standing.position}
                              </td>
                              <td className="max-w-[140px] truncate px-2 py-2 text-[11px] font-bold text-[#1E293B]">
                                {standing.team}
                              </td>
                              <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] text-[#64748B]">
                                {standing.played}
                              </td>
                              <td className="px-1.5 py-2 text-center font-mono-tabular text-[11px] text-[#64748B]">
                                {standing.goalDifference > 0 ? '+' : ''}
                                {standing.goalDifference}
                              </td>
                              <td className="px-2 py-2 text-right font-mono-tabular text-[11px] font-black text-[#0F172A]">
                                {standing.points}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="px-3 py-4 text-center text-xs text-[#64748B]">
                      Table populates after the first match reaches full-time.
                    </p>
                  )}
                </div>
              )}

              {sideTab === 'results' && (
                <div className="max-h-[260px] overflow-y-auto p-3.5 space-y-2" role="tabpanel">
                  {snapshot?.matches
                    .filter((match) => match.status === 'FINISHED')
                    .slice(-6)
                    .reverse()
                    .map((match) => (
                      <div
                        key={match.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-semibold text-[#64748B]">
                            {match.leagueName}
                          </p>
                          <p className="truncate text-xs font-semibold text-[#111827]">
                            {match.homeTeam} – {match.awayTeam}
                          </p>
                        </div>
                        <span className="font-mono-tabular text-sm font-extrabold text-[#111827]">
                          {match.finalScore?.home}–{match.finalScore?.away}
                        </span>
                      </div>
                    ))}
                  {!snapshot?.matches.some((match) => match.status === 'FINISHED') && (
                    <p className="py-4 text-center text-xs text-[#64748B]">
                      First results appear after full-time.
                    </p>
                  )}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

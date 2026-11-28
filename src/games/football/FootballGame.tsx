import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Clock3,
  LockKeyhole,
  Radio,
  ShieldCheck,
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
import { FOOTBALL_ODDS, getFootballMinute, getFootballPhase } from './footballEngine';

interface FootballGameProps {
  balance: number;
  config: FootballConfig;
  pausedForBreak: boolean;
  onWalletChange: (wallet: WalletState) => void;
}

const SELECTIONS: { id: FootballSelection; label: string }[] = [
  { id: 'HOME', label: 'Home win' },
  { id: 'DRAW', label: 'Draw' },
  { id: 'AWAY', label: 'Away win' },
];

function getMatchClock(match: PublicFootballMatch, nowMs: number): {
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
  { number: 1, role: 'GK', x: 65, y: 275 },
  { number: 2, role: 'RB', x: 190, y: 115 },
  { number: 4, role: 'CB', x: 160, y: 220 },
  { number: 5, role: 'CB', x: 160, y: 330 },
  { number: 3, role: 'LB', x: 190, y: 435 },
  { number: 6, role: 'DM', x: 340, y: 275 },
  { number: 8, role: 'CM', x: 365, y: 175 },
  { number: 10, role: 'CM', x: 365, y: 375 },
  { number: 7, role: 'RW', x: 590, y: 125 },
  { number: 9, role: 'ST', x: 710, y: 275 },
  { number: 11, role: 'LW', x: 590, y: 425 },
];

const PLAYER_NAMES = [
  'A. Otieno',
  'K. Mwangi',
  'B. Kiptoo',
  'D. Wekesa',
  'E. Njoroge',
  'F. Ouma',
  'G. Kariuki',
  'H. Maina',
  'I. Barasa',
  'J. Kamau',
  'L. Mutua',
];

function getTeamCode(team: string): string {
  return team
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .slice(0, 3)
    .toUpperCase();
}

function getPitchPathPoint(matchId: string, segment: number): { x: number; y: number } {
  let seed = 2_166_136_261;
  for (let index = 0; index < matchId.length; index += 1) {
    seed = Math.imul(seed ^ matchId.charCodeAt(index), 16_777_619);
  }
  seed = Math.imul(seed ^ segment, 16_777_619);
  seed ^= seed >>> 16;
  return {
    x: 90 + ((seed >>> 0) % 400),
    y: 82 + ((seed >>> 9) % 386),
  };
}

function FootballPitch({
  match,
  status,
  elapsedMs,
}: {
  match: PublicFootballMatch;
  status: string | null;
  elapsedMs: number;
}) {
  const currentEvent = [...match.events]
    .reverse()
    .find((event) => event.team !== 'NEUTRAL');
  const homeAttacking = currentEvent
    ? currentEvent.team === 'HOME'
    : match.stats.home.possession >= match.stats.away.possession;
  const pathSegment = Math.floor(elapsedMs / 4500);
  const segmentProgress = (elapsedMs % 4500) / 4500;
  const easedProgress =
    segmentProgress * segmentProgress * (3 - 2 * segmentProgress);
  const pathStart = getPitchPathPoint(match.id, pathSegment - 1);
  const pathEnd = getPitchPathPoint(match.id, pathSegment);
  const ballSideX = pathStart.x + (pathEnd.x - pathStart.x) * easedProgress;
  const ballY = pathStart.y + (pathEnd.y - pathStart.y) * easedProgress;
  const celebratingGoal =
    currentEvent?.type === 'GOAL' && elapsedMs - currentEvent.atMs < 2500;
  const ballX = celebratingGoal
    ? homeAttacking
      ? 945
      : 55
    : homeAttacking
      ? 245 + ballSideX * 0.8
      : 755 - ballSideX * 0.8;

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/15 bg-[#103b29] shadow-inner">
      <svg
        className="block h-auto w-full"
        viewBox="0 0 1000 550"
        role="img"
        aria-label={`${match.homeTeam} versus ${match.awayTeam}, 4-3-3 formations`}
      >
        <defs>
          <linearGradient id="pitch-grass" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#237a46" />
            <stop offset="100%" stopColor="#145833" />
          </linearGradient>
          <filter id="pitch-shadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000" floodOpacity=".65" />
          </filter>
        </defs>
        <rect width="1000" height="550" fill="url(#pitch-grass)" />
        {[0, 2, 4, 6, 8].map((stripe) => (
          <rect
            key={stripe}
            x={22 + stripe * 95.6}
            y="18"
            width="95.6"
            height="514"
            fill="#8bd49b"
            opacity={stripe % 4 === 0 ? '.075' : '.035'}
          />
        ))}
        <g fill="none" stroke="rgba(255,255,255,.72)" strokeWidth="2">
          <rect x="22" y="18" width="956" height="514" rx="2" />
          <path d="M500 18v514" />
          <circle cx="500" cy="275" r="75" />
          <rect x="22" y="120" width="145" height="310" />
          <rect x="833" y="120" width="145" height="310" />
          <rect x="22" y="205" width="53" height="140" />
          <rect x="925" y="205" width="53" height="140" />
          <path d="M167 215a62 62 0 0 1 0 120M833 215a62 62 0 0 0 0 120" />
          <path d="M22 205a12 12 0 0 1-12-12M22 345a12 12 0 0 0-12 12M978 205a12 12 0 0 0 12-12M978 345a12 12 0 0 1 12 12" />
        </g>
        <g fill="#fff" opacity=".8">
          <circle cx="108" cy="275" r="3" />
          <circle cx="892" cy="275" r="3" />
          <circle cx="500" cy="275" r="3" />
        </g>
        <g stroke="rgba(255,255,255,.48)" strokeWidth="1">
          <path d="M10 225v100M10 225h-8v100h8M990 225v100M990 225h8v100h-8" />
          {[...Array(9)].map((_, index) => (
            <path key={index} d={`M${2 + index} 225v100M${998 - index} 225v100`} />
          ))}
        </g>
        {FORMATION.map((player) => {
          const movement = elapsedMs / 1800 + player.number * 1.7;
          const x = player.x + Math.sin(movement) * (player.role === 'GK' ? 3 : 12);
          const y = player.y + Math.cos(movement * 0.8) * (player.role === 'GK' ? 4 : 15);
          return (
            <g key={`home-${player.number}`} filter="url(#pitch-shadow)">
              <circle cx={x} cy={y} r="18" fill="#22d3a6" stroke="#dcfff5" strokeWidth="2" />
              <text x={x} y={y + 4} textAnchor="middle" fill="#062b25" fontSize="12" fontWeight="900">
                {player.number}
              </text>
            </g>
          );
        })}
        {FORMATION.map((player) => {
          const movement = elapsedMs / 1900 + player.number * 1.9;
          const x = 1000 - player.x + Math.sin(movement) * (player.role === 'GK' ? 3 : 12);
          const y = player.y + Math.cos(movement * 0.78) * (player.role === 'GK' ? 4 : 15);
          return (
            <g key={`away-${player.number}`} filter="url(#pitch-shadow)">
              <circle cx={x} cy={y} r="18" fill="#f3c768" stroke="#fff4d3" strokeWidth="2" />
              <text x={x} y={y + 4} textAnchor="middle" fill="#362609" fontSize="12" fontWeight="900">
                {player.number}
              </text>
            </g>
          );
        })}
        {status === 'IN_PLAY' && (
          <g filter="url(#pitch-shadow)">
            <circle cx={ballX} cy={ballY} r="10" fill="#fff" stroke="#111827" strokeWidth="2" style={{ transition: 'cx 1.2s ease, cy 1.2s ease' }} />
            <path d={`M${ballX - 4} ${ballY}l4-4 4 4-4 4z`} fill="#1f2937" />
          </g>
        )}
      </svg>
      <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border border-white/10 bg-[#07130fcc] px-2.5 py-1 text-[9px] font-black uppercase tracking-[.15em] text-white/85 backdrop-blur">
        <span className="h-1.5 w-1.5 rounded-full bg-[#22d3a6]" />
        {status === 'IN_PLAY' ? 'Live tactical view' : status === 'FINISHED' ? 'Full-time' : 'Starting formations'}
      </div>
      <div className="absolute bottom-3 left-3 flex items-center gap-3 rounded-lg bg-[#07130fcc] px-2.5 py-1.5 text-[9px] font-bold text-white backdrop-blur">
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#22d3a6]" />{getTeamCode(match.homeTeam)} · 4-3-3</span>
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#f3c768]" />{getTeamCode(match.awayTeam)} · 4-3-3</span>
      </div>
    </div>
  );
}

export function FootballGame({
  balance,
  config: initialConfig,
  pausedForBreak,
  onWalletChange,
}: FootballGameProps) {
  const [snapshot, setSnapshot] = useState<FootballStateSnapshot | null>(null);
  const [footballConfig, setFootballConfig] = useState(initialConfig);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [stakeInput, setStakeInput] = useState('100');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matchTab, setMatchTab] = useState<'timeline' | 'stats' | 'lineups'>('timeline');

  useEffect(() => {
    setFootballConfig(initialConfig);
  }, [initialConfig]);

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
    const refreshId = window.setInterval(() => void refresh(), 1000);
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
  const selectedMatch =
    snapshot?.matches.find((match) => match.id === selectedMatchId) ??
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

  const submitBet = async (selection: FootballSelection) => {
    if (!selectedMatch || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await postFootballBet(
        selectedMatch.id,
        selection,
        Number(stakeInput)
      );
      setSnapshot(response.state);
      onWalletChange(response.wallet);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Could not place virtual bet.'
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
    selectedStatus === 'IN_PLAY' ? 'IN-PLAY MARKET' : 'PRE-MATCH MARKET';
  const selectedDurationMs = selectedMatch
    ? selectedMatch.endsAtMs - selectedMatch.kickoffAtMs
    : 0;
  const elapsedMs = selectedMatch
    ? Math.max(0, Math.min(selectedDurationMs, nowMs - selectedMatch.kickoffAtMs))
    : 0;
  const matchMinute = getFootballMinute(elapsedMs, selectedDurationMs);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 rounded-xl border border-[#D6DEE8] bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-[#159E0D]" aria-hidden="true" />
            <h1 className="font-display text-xl font-extrabold text-[#111827] sm:text-2xl">
              Bet Mtaani Virtual Football
            </h1>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">
            {footballConfig.durationSeconds}-second matches · server-timed · virtual Ksh only
          </p>
        </div>
        <div className="inline-flex items-center gap-2 self-start rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs font-bold text-[#166534] sm:self-auto">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>Demo credits only · no cash value</span>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#DC2626]"
        >
          {error}
        </div>
      )}
      {pausedForBreak && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]">
          Betting is paused while your responsible-play break is active.
        </div>
      )}
      {postMatchWindow && (
        <div className="flex flex-col gap-3 rounded-xl border border-[#D7E8DE] bg-[linear-gradient(110deg,#f0fdf4,#fff)] px-4 py-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dcfce7] text-[#15803d]">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[9px] font-black uppercase tracking-[.16em] text-[#47815b]">
                Full-time · {postMatchWindow.finished.leagueName} recovery break
              </p>
              <p className="mt-1 text-xs font-extrabold text-[#172a1e]">
                {postMatchWindow.finished.homeTeam}{' '}
                <span className="font-mono-tabular text-[#15803d]">
                  {postMatchWindow.finished.finalScore?.home}–{postMatchWindow.finished.finalScore?.away}
                </span>{' '}
                {postMatchWindow.finished.awayTeam}
                <span className="mx-2 text-[#a2b3a5]">·</span>
                Next: {postMatchWindow.next.homeTeam} v {postMatchWindow.next.awayTeam}
              </p>
            </div>
          </div>
          <div className="shrink-0 rounded-lg border border-[#d6e8dc] bg-white px-3 py-2 text-center">
            <p className="font-mono-tabular text-lg font-black text-[#176b3a]">
              {String(postMatchWindow.seconds).padStart(2, '0')}s
            </p>
            <p className="text-[8px] font-black uppercase tracking-[.12em] text-[#718578]">
              Until kickoff
            </p>
          </div>
        </div>
      )}

      {loading && !snapshot ? (
        <div className="rounded-xl border border-[#E2E7EE] bg-white p-8 text-center text-sm text-[#64748B]">
          Synchronizing match clock with the server…
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <section className="space-y-4 lg:col-span-8">
            {selectedMatch && selectedClock ? (
              <article className="overflow-hidden rounded-2xl border border-[#16382b] bg-[#0b1713] text-white shadow-[0_18px_48px_-20px_rgba(15,23,42,.75)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[linear-gradient(110deg,#10291f,#111c1a_55%,#17251e)] px-4 py-3 sm:px-6">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${selectedStatus === 'IN_PLAY' ? 'animate-pulse bg-red-500' : selectedStatus === 'UPCOMING' ? 'bg-amber-300' : 'bg-slate-400'}`} />
                    <div className="min-w-0">
                      <p className="truncate text-[10px] font-black uppercase tracking-[.18em] text-[#9fb8a9]">{selectedMatch.leagueName}</p>
                      <p className="mt-0.5 truncate text-xs font-bold text-white">{selectedMatch.homeTeam} <span className="text-white/35">v</span> {selectedMatch.awayTeam}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-md px-2.5 py-1 text-[9px] font-black uppercase tracking-[.14em] ${selectedStatus === 'IN_PLAY' ? 'bg-red-500/15 text-red-300' : 'bg-white/10 text-[#d3dfd8]'}`}>
                      {selectedStatus === 'IN_PLAY' ? 'LIVE' : selectedStatus === 'FINISHED' ? 'FULL TIME' : 'UP NEXT'}
                    </span>
                    <span className="font-mono-tabular text-xs font-black text-[#f4d57d]">
                      {selectedStatus === 'UPCOMING' ? `${String(selectedClock.seconds).padStart(2, '0')}s` : `${matchMinute}′`}
                    </span>
                  </div>
                </div>

                <div className="relative overflow-hidden px-3 py-5 sm:px-8 sm:py-7">
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(62,107,79,.25),transparent_65%)]" />
                  <div className="relative mx-auto grid max-w-2xl grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-6">
                    <div className="flex min-w-0 items-center gap-2 sm:gap-4">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#22d3a6]/40 bg-[#22d3a6]/10 font-display text-sm font-black text-[#4de1bd] sm:h-14 sm:w-14 sm:text-base">
                        {getTeamCode(selectedMatch.homeTeam)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold sm:text-base">{selectedMatch.homeTeam}</p>
                        <p className="mt-1 text-[9px] font-bold uppercase tracking-[.15em] text-[#739385]">Home</p>
                      </div>
                    </div>
                    <div className="min-w-[95px] text-center sm:min-w-[155px]">
                      <p className="font-mono-tabular text-4xl font-black tracking-[.08em] sm:text-6xl">
                        {selectedMatch.currentScore.home}<span className="mx-1.5 text-white/25">:</span>{selectedMatch.currentScore.away}
                      </p>
                      <p className="mt-2 text-[9px] font-black uppercase tracking-[.16em] text-[#a2b3aa]">
                        {selectedStatus === 'FINISHED'
                          ? 'Full-time result'
                          : selectedStatus === 'UPCOMING'
                            ? 'Kick-off soon'
                            : matchMinute < 45
                              ? `1st half · ${getFootballPhase(elapsedMs, selectedDurationMs)}`
                              : `2nd half · ${getFootballPhase(elapsedMs, selectedDurationMs)}`}
                      </p>
                    </div>
                    <div className="flex min-w-0 flex-row-reverse items-center gap-2 text-right sm:flex-row sm:gap-4 sm:text-left">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#f3c768]/40 bg-[#f3c768]/10 font-display text-sm font-black text-[#f3c768] sm:h-14 sm:w-14 sm:text-base">
                        {getTeamCode(selectedMatch.awayTeam)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold sm:text-base">{selectedMatch.awayTeam}</p>
                        <p className="mt-1 text-[9px] font-bold uppercase tracking-[.15em] text-[#a99c77]">Away</p>
                      </div>
                    </div>
                  </div>
                  <div className="relative mx-auto mt-5 max-w-4xl">
                    <FootballPitch match={selectedMatch} status={selectedStatus} elapsedMs={elapsedMs} />
                  </div>
                </div>

                <div className="grid grid-cols-3 border-t border-white/10 bg-black/20 text-center">
                  <div className="px-2 py-3">
                    <p className="font-mono-tabular text-lg font-black text-[#55dfbd]">{selectedMatch.stats.home.possession}%</p>
                    <p className="mt-0.5 text-[8px] font-black uppercase tracking-[.15em] text-white/45">Possession</p>
                  </div>
                  <div className="border-x border-white/10 px-2 py-3">
                    <div className="flex items-center justify-center gap-2 text-xs font-black">
                      <span>{selectedMatch.stats.home.shotsOnTarget}</span><span className="text-white/35">SOT</span><span>{selectedMatch.stats.away.shotsOnTarget}</span>
                    </div>
                    <p className="mt-1 text-[8px] font-black uppercase tracking-[.15em] text-white/45">Shots on target</p>
                  </div>
                  <div className="px-2 py-3">
                    <p className="font-mono-tabular text-lg font-black text-[#f3c768]">{selectedMatch.stats.away.possession}%</p>
                    <p className="mt-0.5 text-[8px] font-black uppercase tracking-[.15em] text-white/45">Possession</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-[#07110d] px-4 py-3 sm:px-6">
                  <div className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[.14em] text-[#91a59a]">
                    {selectedStatus === 'IN_PLAY' ? <Radio className="h-3.5 w-3.5 text-red-400" aria-hidden="true" /> : <Clock3 className="h-3.5 w-3.5 text-[#f3c768]" aria-hidden="true" />}
                    {selectedClock.label}
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedStatus === 'IN_PLAY' && <span className="text-[9px] font-bold text-white/40">SIMULATION CLOCK</span>}
                    <p className={`font-mono-tabular text-xl font-black ${selectedStatus === 'IN_PLAY' ? 'text-[#f3c768]' : 'text-white'}`} aria-label={`${selectedClock.seconds} seconds`}>
                      {String(selectedClock.seconds).padStart(2, '0')}<span className="ml-1 text-[10px] text-white/45">SEC</span>
                    </p>
                  </div>
                </div>
              </article>
            ) : (
              <div className="rounded-xl border border-[#E2E7EE] bg-white p-8 text-center text-sm text-[#64748B]">
                No fixtures are scheduled yet. The server will prepare the next virtual match.
              </div>
            )}

            {selectedMatch && (
              <section className="rounded-xl border border-[#D6DEE8] bg-white p-4 shadow-xs sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#111827]">
                      Match result · 1X2
                    </h2>
                    <p className="mt-1 text-xs text-[#64748B]">
                      Decimal odds include the original stake in any winning return.
                    </p>
                  </div>
                  <span
                    className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${
                      marketOpen
                        ? 'bg-[#DCFCE7] text-[#166534]'
                        : 'bg-[#F1F5F9] text-[#64748B]'
                    }`}
                  >
                    {marketOpen ? marketLabel : 'MARKETS SUSPENDED'}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  {SELECTIONS.map((selection) => (
                    <button
                      key={selection.id}
                      type="button"
                      disabled={!marketOpen || pausedForBreak || submitting}
                      onClick={() => void submitBet(selection.id)}
                      className="rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-2 py-3 text-center transition-colors hover:border-[#159E0D] hover:bg-[#F0FDF4] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="block text-[11px] font-bold text-[#374151]">
                        {selection.label}
                      </span>
                      <span className="mt-1 block font-mono-tabular text-sm font-extrabold text-[#159E0D]">
                        {FOOTBALL_ODDS[selection.id].toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="min-w-[130px] flex-1 text-xs font-semibold text-[#374151]">
                    Stake · virtual Ksh
                    <input
                      type="number"
                      min={10}
                      step={1}
                      value={stakeInput}
                      onChange={(event) => setStakeInput(event.target.value)}
                      disabled={submitting || pausedForBreak}
                      className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#D1D8E2] bg-white px-3 py-2 font-mono-tabular text-sm font-bold text-[#111827]"
                    />
                  </label>
                  <p className="text-xs text-[#64748B]">
                    Available: <strong className="text-[#111827]">{balance.toLocaleString()} Ksh</strong>
                  </p>
                </div>
                {!footballConfig.inPlayEnabled && selectedStatus === 'IN_PLAY' && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#64748B]">
                    <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
                    Pre-match betting closed at kickoff. In-play betting is disabled.
                  </p>
                )}
                {selectedStatus === 'UPCOMING' && (
                  <p className="mt-3 text-xs text-[#64748B]">
                    Pre-match markets close {footballConfig.marketCutoffSeconds} seconds before kickoff.
                  </p>
                )}
                {footballConfig.inPlayEnabled && selectedStatus === 'IN_PLAY' && (
                  <p className="mt-3 text-xs text-[#64748B]">
                    In-play markets suspend {footballConfig.marketCutoffSeconds} seconds before full-time.
                  </p>
                )}
                <p className="mt-3 text-[10px] leading-relaxed text-[#94A3B8]">
                  Virtual-credit demo only. Bets are locked to this match, settled automatically
                  from the server-generated result, and cannot be redeemed for money or prizes.
                </p>
              </section>
            )}

            {selectedMatch && (
              <section className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-xs">
                <div className="flex border-b border-[#E6EAF0] px-2 sm:px-4" role="tablist" aria-label="Match center">
                  {([
                    { id: 'timeline', label: 'Commentary' },
                    { id: 'stats', label: 'Match stats' },
                    { id: 'lineups', label: 'Line-ups' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={matchTab === tab.id}
                      onClick={() => setMatchTab(tab.id)}
                      className={`border-b-2 px-3 py-3 text-[10px] font-black uppercase tracking-[.12em] sm:px-4 ${matchTab === tab.id ? 'border-[#159E0D] text-[#166534]' : 'border-transparent text-[#788397] hover:text-[#263344]'}`}
                    >
                      {tab.label}
                    </button>
                  ))}
                  <span className="ml-auto flex items-center gap-1.5 px-2 text-[9px] font-bold uppercase tracking-[.12em] text-[#8290a1]">
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                    Server feed
                  </span>
                </div>

                {matchTab === 'timeline' && (
                  <div className="p-4 sm:p-5" role="tabpanel">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="font-display text-sm font-extrabold text-[#111827]">Match commentary</h2>
                      <span className="text-[9px] font-bold uppercase tracking-wide text-[#8490a0]">{selectedMatch.events.length} events</span>
                    </div>
                    {selectedMatch.events.length ? (
                      <ol className="relative space-y-2 before:absolute before:bottom-3 before:left-[19px] before:top-3 before:w-px before:bg-[#e2e8ef]">
                        {[...selectedMatch.events].reverse().slice(0, 12).map((event) => {
                          const minute = getFootballMinute(event.atMs, selectedDurationMs);
                          const eventTeam = event.team === 'HOME' ? selectedMatch.homeTeam : event.team === 'AWAY' ? selectedMatch.awayTeam : 'Match official';
                          const isGoal = event.type === 'GOAL';
                          return (
                            <li key={event.id} className={`relative flex items-center gap-3 rounded-lg px-2 py-2 ${isGoal ? 'bg-[#F0FDF4]' : 'bg-[#F8FAFC]'}`}>
                              <span className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-white shadow-sm ${isGoal ? 'bg-[#159E0D] text-white' : event.type === 'YELLOW_CARD' ? 'bg-[#f5ce51] text-[#523d0c]' : 'bg-[#e7edf3] text-[#425368]'}`}>
                                {isGoal ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : event.type === 'SUBSTITUTION' ? <ArrowLeftRight className="h-4 w-4" aria-hidden="true" /> : <span className="text-[8px] font-black">{event.type === 'HALF_TIME' ? 'HT' : event.type === 'FULL_TIME' ? 'FT' : event.type === 'YELLOW_CARD' ? 'YC' : event.type === 'CORNER' ? 'CK' : event.type === 'FOUL' ? 'FK' : event.type === 'KICK_OFF' ? 'KO' : 'S'}</span>}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className={`text-xs font-bold ${isGoal ? 'text-[#166534]' : 'text-[#243244]'}`}>{event.detail}</p>
                                <p className="mt-0.5 truncate text-[10px] text-[#748195]">{eventTeam}{event.team !== 'NEUTRAL' ? ` · ${event.team === 'HOME' ? getTeamCode(selectedMatch.homeTeam) : getTeamCode(selectedMatch.awayTeam)}` : ''}</p>
                              </div>
                              <span className="font-mono-tabular text-[10px] font-black text-[#657386]">{event.type === 'KICK_OFF' ? 'KO' : event.type === 'HALF_TIME' ? 'HT' : event.type === 'FULL_TIME' ? 'FT' : `${minute}′`}</span>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <p className="rounded-lg bg-[#F8FAFC] px-3 py-4 text-xs text-[#64748B]">
                        {selectedStatus === 'UPCOMING' ? 'The referee will signal kick-off shortly. Match events appear here as the server clock advances.' : 'The match feed is waiting for its first event.'}
                      </p>
                    )}
                  </div>
                )}

                {matchTab === 'stats' && (
                  <div className="space-y-4 p-4 sm:p-5" role="tabpanel">
                    <div className="flex items-center justify-between text-xs font-extrabold text-[#263344]">
                      <span>{getTeamCode(selectedMatch.homeTeam)}</span>
                      <span className="text-[9px] font-black uppercase tracking-[.14em] text-[#788397]">Match statistics</span>
                      <span>{getTeamCode(selectedMatch.awayTeam)}</span>
                    </div>
                    <div>
                      <div className="mb-2 flex items-center justify-between font-mono-tabular text-xs font-black">
                        <span>{selectedMatch.stats.home.possession}%</span><span className="text-[9px] font-bold uppercase tracking-wide text-[#7b8797]">Possession</span><span>{selectedMatch.stats.away.possession}%</span>
                      </div>
                      <div className="flex h-2 overflow-hidden rounded-full bg-[#f3c768]">
                        <div className="bg-[#22b98f] transition-[width] duration-700" style={{ width: `${selectedMatch.stats.home.possession}%` }} />
                      </div>
                    </div>
                    {[
                      ['Shots', selectedMatch.stats.home.shots, selectedMatch.stats.away.shots],
                      ['On target', selectedMatch.stats.home.shotsOnTarget, selectedMatch.stats.away.shotsOnTarget],
                      ['Corners', selectedMatch.stats.home.corners, selectedMatch.stats.away.corners],
                      ['Fouls', selectedMatch.stats.home.fouls, selectedMatch.stats.away.fouls],
                      ['Yellow cards', selectedMatch.stats.home.yellowCards, selectedMatch.stats.away.yellowCards],
                      ['Goalkeeper saves', selectedMatch.stats.home.saves, selectedMatch.stats.away.saves],
                    ].map(([label, home, away]) => (
                      <div key={label} className="grid grid-cols-[1fr_auto_1fr] items-center border-t border-[#edf0f4] py-2.5 text-xs">
                        <span className="font-mono-tabular font-extrabold text-[#243244]">{home}</span>
                        <span className="px-3 text-[10px] font-semibold text-[#7b8797]">{label}</span>
                        <span className="text-right font-mono-tabular font-extrabold text-[#243244]">{away}</span>
                      </div>
                    ))}
                    <p className="text-[10px] leading-relaxed text-[#8a95a4]">Statistics update only from events already confirmed by the match server.</p>
                  </div>
                )}

                {matchTab === 'lineups' && (
                  <div className="grid gap-5 p-4 sm:grid-cols-2 sm:p-5" role="tabpanel">
                    {([
                      { side: 'HOME', team: selectedMatch.homeTeam, color: '#159e0d' },
                      { side: 'AWAY', team: selectedMatch.awayTeam, color: '#ba8b29' },
                    ] as const).map(({ side, team, color }) => {
                      const nameOffset = team.charCodeAt(0) % PLAYER_NAMES.length;
                      return (
                        <div key={side}>
                          <div className="mb-3 flex items-center justify-between">
                            <div>
                              <p className="text-xs font-extrabold text-[#172333]">{team}</p>
                              <p className="mt-0.5 text-[9px] font-bold uppercase tracking-[.13em] text-[#7d8999]">Starting XI · 4-3-3</p>
                            </div>
                            <span className="rounded-md bg-[#f1f5f9] px-2 py-1 text-[9px] font-black text-[#566577]">{side}</span>
                          </div>
                          <ol className="grid grid-cols-2 gap-1.5">
                            {FORMATION.map((player, index) => (
                              <li key={player.number} className="flex items-center gap-2 rounded-md bg-[#f8fafc] px-2 py-2">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-black text-white" style={{ backgroundColor: color }}>{player.number}</span>
                                <span className="min-w-0 truncate text-[10px] font-semibold text-[#344255]">{PLAYER_NAMES[(index + nameOffset) % PLAYER_NAMES.length]}</span>
                                <span className="ml-auto text-[8px] font-black text-[#8994a2]">{player.role}</span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      );
                    })}
                    <div className="sm:col-span-2 flex items-center gap-2 border-t border-[#edf0f4] pt-3 text-[10px] text-[#778496]">
                      <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Tactical shape shown in the live pitch view. Player names are fictional matchday line-ups.
                    </div>
                  </div>
                )}
              </section>
            )}
          </section>

          <aside className="space-y-4 lg:col-span-4">
            <section className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-[#E8EDF2] px-4 py-3">
                <div>
                  <h2 className="font-display text-sm font-extrabold text-[#111827]">
                    League standings
                  </h2>
                  <p className="mt-0.5 text-[9px] font-semibold text-[#7b8797]">
                    {selectedMatch?.leagueName ?? 'Season table'}
                  </p>
                </div>
                <Trophy className="h-4 w-4 text-[#bc922f]" aria-hidden="true" />
              </div>
              {currentStandings.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[330px] text-left">
                    <thead className="bg-[#f8fafc] text-[8px] font-black uppercase tracking-[.1em] text-[#758294]">
                      <tr>
                        <th className="px-2 py-2 text-center">#</th>
                        <th className="px-2 py-2">Club</th>
                        <th className="px-1 py-2 text-center">P</th>
                        <th className="px-1 py-2 text-center">GD</th>
                        <th className="px-2 py-2 text-right">Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eff2f5]">
                      {currentStandings.map((standing) => (
                        <tr
                          key={standing.team}
                          className={standing.position <= 2 ? 'bg-[#fbfdfb]' : ''}
                        >
                          <td className="px-2 py-2 text-center font-mono-tabular text-[10px] font-bold text-[#768294]">
                            {standing.position}
                          </td>
                          <td className="max-w-[120px] truncate px-2 py-2 text-[10px] font-bold text-[#263344]">
                            {standing.team}
                            {standing.form.length > 0 && (
                              <span className="ml-1.5 inline-flex gap-0.5 align-middle">
                                {standing.form.slice(-3).map((result, index) => (
                                  <span
                                    key={`${result}-${index}`}
                                    aria-label={result === 'W' ? 'Win' : result === 'D' ? 'Draw' : 'Loss'}
                                    className={`flex h-3 w-3 items-center justify-center rounded-full text-[7px] font-black text-white ${result === 'W' ? 'bg-[#16a34a]' : result === 'D' ? 'bg-[#94a3b8]' : 'bg-[#ef4444]'}`}
                                  >
                                    {result}
                                  </span>
                                ))}
                              </span>
                            )}
                          </td>
                          <td className="px-1 py-2 text-center font-mono-tabular text-[10px] text-[#64748B]">
                            {standing.played}
                          </td>
                          <td className="px-1 py-2 text-center font-mono-tabular text-[10px] text-[#64748B]">
                            {standing.goalDifference > 0 ? '+' : ''}{standing.goalDifference}
                          </td>
                          <td className="px-2 py-2 text-right font-mono-tabular text-[10px] font-black text-[#172333]">
                            {standing.points}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-4 py-3 text-xs text-[#64748B]">
                  The table will update when the first fixture reaches full-time.
                </p>
              )}
              <p className="border-t border-[#edf0f4] px-4 py-2 text-[9px] text-[#8792a0]">
                Points · goal difference · goals scored
              </p>
            </section>

            <section className="rounded-xl border border-[#D6DEE8] bg-white p-4 shadow-xs">
              <h2 className="font-display text-sm font-extrabold text-[#111827]">
                League schedule
              </h2>
              <div className="mt-3 space-y-2">
                {snapshot?.matches
                  .filter((match) => match.status !== 'FINISHED')
                  .map((match) => (
                    <button
                      key={match.id}
                      type="button"
                      onClick={() => setSelectedMatchId(match.id)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        selectedMatch?.id === match.id
                          ? 'border-[#159E0D] bg-[#F0FDF4]'
                          : 'border-[#E2E7EE] bg-[#F8FAFC] hover:border-[#94A3B8]'
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                          {match.leagueName}
                        </span>
                        <span className="text-[10px] font-bold text-[#159E0D]">
                          {match.status === 'IN_PLAY' ? 'LIVE' : 'UP NEXT'}
                        </span>
                      </span>
                      <span className="mt-1.5 block text-xs font-bold text-[#111827]">
                        {match.homeTeam} <span className="text-[#94A3B8]">vs</span> {match.awayTeam}
                      </span>
                      <span className="mt-1 flex items-center justify-between text-[9px] font-semibold text-[#7b8797]">
                        <span>{match.status === 'IN_PLAY' ? 'Match in progress' : 'Pre-match'}</span>
                        {match.status === 'UPCOMING' && (
                          <span className="font-mono-tabular text-[#566577]">
                            Kick-off in {Math.max(0, Math.ceil((match.kickoffAtMs - nowMs) / 1000))}s
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
              </div>
            </section>

            <section className="rounded-xl border border-[#D6DEE8] bg-white p-4 shadow-xs">
              <h2 className="font-display text-sm font-extrabold text-[#111827]">
                Recent results
              </h2>
              <div className="mt-3 space-y-2">
                {snapshot?.matches
                  .filter((match) => match.status === 'FINISHED')
                  .slice(-5)
                  .map((match) => (
                    <div
                      key={match.id}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2.5"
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
                  <p className="py-2 text-xs text-[#64748B]">First results will appear after full-time.</p>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-[#D6DEE8] bg-white p-4 shadow-xs">
              <h2 className="font-display text-sm font-extrabold text-[#111827]">
                Virtual bet history
              </h2>
              <div className="mt-3 space-y-2">
                {snapshot?.bets.slice(0, 8).map((bet) => (
                  <div
                    key={bet.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#111827]">
                        {bet.selection} · {bet.stake.toLocaleString()} Ksh
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#64748B]">
                        {bet.market === 'PRE_MATCH' ? 'Pre-match' : 'In-play'} · {bet.odds.toFixed(2)}×
                      </p>
                    </div>
                    <span
                      className={`font-bold ${
                        bet.status === 'WON'
                          ? 'text-[#15803D]'
                          : bet.status === 'LOST' || bet.status === 'VOID'
                            ? 'text-[#64748B]'
                            : 'text-[#B45309]'
                      }`}
                    >
                      {bet.status === 'WON'
                        ? `+${bet.payout.toLocaleString()}`
                        : bet.status}
                    </span>
                  </div>
                ))}
                {!snapshot?.bets.length && (
                  <p className="py-2 text-xs text-[#64748B]">
                    Your accepted virtual bets will appear here.
                  </p>
                )}
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

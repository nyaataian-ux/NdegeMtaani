import { createUniqueId, secureRandomFloat, type RandomFloatFn } from '../../utils/random.ts';
import type {
  FootballConfig,
  FootballGoalEvent,
  FootballMatchEvent,
  FootballMatchStats,
  FootballMatch,
  FootballStanding,
  FootballTeamStats,
  FootballMatchStatus,
  FootballScore,
  FootballSelection,
  PublicFootballMatch,
} from '../../types/index.ts';

export const DEFAULT_FOOTBALL_CONFIG: FootballConfig = {
  durationSeconds: 60,
  scheduleIntervalSeconds: 60,
  betweenMatchBreakSeconds: 15,
  marketCutoffSeconds: 5,
  inPlayEnabled: false,
  leagueNames: ['Nairobi Premier', 'Coastal League', 'Great Rift League'],
};

export const FOOTBALL_ODDS: Record<FootballSelection, number> = {
  HOME: 2.1,
  DRAW: 3.2,
  AWAY: 3.2,
};

const TEAM_NAMES = [
  'Nairobi City',
  'Kisumu United',
  'Mombasa Stars',
  'Eldoret Athletic',
  'Thika Rangers',
  'Nakuru FC',
  'Machakos Rovers',
  'Nyeri Town',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeFootballConfig(value: unknown): FootballConfig {
  const raw = isRecord(value) ? value : {};
  const rawLeagues = Array.isArray(raw.leagueNames) ? raw.leagueNames : [];
  const leagueNames = rawLeagues
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 8);

  return {
    durationSeconds:
      Number.isInteger(raw.durationSeconds) &&
      Number(raw.durationSeconds) >= 30 &&
      Number(raw.durationSeconds) <= 180
        ? Number(raw.durationSeconds)
        : DEFAULT_FOOTBALL_CONFIG.durationSeconds,
    scheduleIntervalSeconds:
      Number.isInteger(raw.scheduleIntervalSeconds) &&
      Number(raw.scheduleIntervalSeconds) >= 30 &&
      Number(raw.scheduleIntervalSeconds) <= 600
        ? Number(raw.scheduleIntervalSeconds)
        : DEFAULT_FOOTBALL_CONFIG.scheduleIntervalSeconds,
    betweenMatchBreakSeconds:
      Number.isInteger(raw.betweenMatchBreakSeconds) &&
      Number(raw.betweenMatchBreakSeconds) >= 5 &&
      Number(raw.betweenMatchBreakSeconds) <= 120
        ? Number(raw.betweenMatchBreakSeconds)
        : DEFAULT_FOOTBALL_CONFIG.betweenMatchBreakSeconds,
    marketCutoffSeconds:
      Number.isInteger(raw.marketCutoffSeconds) &&
      Number(raw.marketCutoffSeconds) >= 0 &&
      Number(raw.marketCutoffSeconds) <= 30
        ? Number(raw.marketCutoffSeconds)
        : DEFAULT_FOOTBALL_CONFIG.marketCutoffSeconds,
    inPlayEnabled:
      typeof raw.inPlayEnabled === 'boolean'
        ? raw.inPlayEnabled
        : DEFAULT_FOOTBALL_CONFIG.inPlayEnabled,
    leagueNames: leagueNames.length > 0 ? leagueNames : [...DEFAULT_FOOTBALL_CONFIG.leagueNames],
  };
}

export function validateFootballConfig(
  value: unknown
): { valid: true } | { valid: false; error: string } {
  if (!isRecord(value)) {
    return { valid: false, error: 'Football settings must be an object.' };
  }
  const config = normalizeFootballConfig(value);
  if (
    !Number.isInteger(value.durationSeconds) ||
    Number(value.durationSeconds) < 30 ||
    Number(value.durationSeconds) > 180
  ) {
    return { valid: false, error: 'Match duration must be from 30 to 180 seconds.' };
  }
  if (
    !Number.isInteger(value.scheduleIntervalSeconds) ||
    Number(value.scheduleIntervalSeconds) < 30 ||
    Number(value.scheduleIntervalSeconds) > 600
  ) {
    return { valid: false, error: 'Match scheduling interval must be from 30 to 600 seconds.' };
  }
  if (
    !Number.isInteger(value.betweenMatchBreakSeconds) ||
    Number(value.betweenMatchBreakSeconds) < 5 ||
    Number(value.betweenMatchBreakSeconds) > 120
  ) {
    return { valid: false, error: 'Between-match break must be from 5 to 120 seconds.' };
  }
  if (
    !Number.isInteger(value.marketCutoffSeconds) ||
    Number(value.marketCutoffSeconds) < 0 ||
    Number(value.marketCutoffSeconds) > 30
  ) {
    return { valid: false, error: 'Market cutoff must be from 0 to 30 seconds.' };
  }
  if (typeof value.inPlayEnabled !== 'boolean') {
    return { valid: false, error: 'In-play betting must be enabled or disabled.' };
  }
  if (
    !Array.isArray(value.leagueNames) ||
    value.leagueNames.length < 1 ||
    value.leagueNames.length > 8 ||
    value.leagueNames.some(
      (name) => typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 40
    )
  ) {
    return { valid: false, error: 'Configure between 1 and 8 league names (1–40 characters each).' };
  }
  const names = config.leagueNames.map((name) => name.toLocaleLowerCase());
  if (new Set(names).size !== names.length) {
    return { valid: false, error: 'League names must be unique.' };
  }
  return { valid: true };
}

export function getNextFootballKickoffAtMs(
  previous: Pick<FootballMatch, 'kickoffAtMs' | 'endsAtMs'> | null,
  nowMs: number,
  scheduleIntervalSeconds: number,
  betweenMatchBreakSeconds: number
): number {
  const earliestNextKickoff = previous
    ? Math.max(
        previous.kickoffAtMs + scheduleIntervalSeconds * 1000,
        previous.endsAtMs + betweenMatchBreakSeconds * 1000
      )
    : nowMs + 5000;
  return Math.max(nowMs + 5000, earliestNextKickoff);
}

export function buildFootballStandings(
  matches: FootballMatch[],
  leagueNames: string[],
  nowMs: number
): FootballStanding[] {
  const standings: FootballStanding[] = [];

  leagueNames.forEach((leagueName, leagueIndex) => {
    const leagueId = getFootballLeagueId(leagueName, leagueIndex);
    const teamRows = new Map(
      TEAM_NAMES.map((team) => [
        team,
        {
          leagueId,
          leagueName,
          position: 0,
          team,
          played: 0,
          won: 0,
          drawn: 0,
          lost: 0,
          goalsFor: 0,
          goalsAgainst: 0,
          goalDifference: 0,
          points: 0,
          form: [] as ('W' | 'D' | 'L')[],
        },
      ])
    );

    matches
      .filter(
        (match) =>
          match.leagueId === leagueId &&
          getFootballMatchStatus(match, nowMs) === 'FINISHED'
      )
      .sort((a, b) => a.kickoffAtMs - b.kickoffAtMs)
      .forEach((match) => {
        const home = teamRows.get(match.homeTeam);
        const away = teamRows.get(match.awayTeam);
        if (!home || !away) return;

        home.played += 1;
        away.played += 1;
        home.goalsFor += match.finalScore.home;
        home.goalsAgainst += match.finalScore.away;
        away.goalsFor += match.finalScore.away;
        away.goalsAgainst += match.finalScore.home;

        if (match.finalScore.home > match.finalScore.away) {
          home.won += 1;
          away.lost += 1;
          home.points += 3;
          home.form.push('W');
          away.form.push('L');
        } else if (match.finalScore.home < match.finalScore.away) {
          away.won += 1;
          home.lost += 1;
          away.points += 3;
          home.form.push('L');
          away.form.push('W');
        } else {
          home.drawn += 1;
          away.drawn += 1;
          home.points += 1;
          away.points += 1;
          home.form.push('D');
          away.form.push('D');
        }
      });

    const leagueStandings = [...teamRows.values()]
      .map((row) => ({
        ...row,
        goalDifference: row.goalsFor - row.goalsAgainst,
        form: row.form.slice(-5),
      }))
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.goalDifference - a.goalDifference ||
          b.goalsFor - a.goalsFor ||
          a.team.localeCompare(b.team)
      )
      .map((row, index) => ({ ...row, position: index + 1 }));

    standings.push(...leagueStandings);
  });

  return standings;
}

export function getFootballLeagueId(name: string, index: number): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || `league-${index + 1}`;
  return `${slug}-${index + 1}`;
}

function createGoals(
  durationMs: number,
  randomFn?: RandomFloatFn
): { goals: FootballGoalEvent[]; finalScore: FootballScore } {
  const scoreRoll = secureRandomFloat(randomFn);
  const count =
    scoreRoll < 0.2
      ? 0
      : scoreRoll < 0.65
        ? 1
        : scoreRoll < 0.9
          ? 2
          : scoreRoll < 0.98
            ? 3
            : scoreRoll < 0.998
              ? 4
              : 5;
  const goals: FootballGoalEvent[] = [];

  for (let index = 0; index < count; index += 1) {
    const atMs = Math.floor(
      secureRandomFloat(randomFn) * Math.max(1, durationMs - 2000)
    ) + 1000;
    goals.push({
      id: createUniqueId('goal'),
      atMs: Math.min(durationMs - 1, atMs),
      team: secureRandomFloat(randomFn) < 0.5 ? 'HOME' : 'AWAY',
    });
  }

  goals.sort((a, b) => a.atMs - b.atMs);
  const finalScore = goals.reduce<FootballScore>(
    (score, goal) => ({
      ...score,
      [goal.team === 'HOME' ? 'home' : 'away']:
        score[goal.team === 'HOME' ? 'home' : 'away'] + 1,
    }),
    { home: 0, away: 0 }
  );
  return { goals, finalScore };
}

function createMatchAction(randomFn?: RandomFloatFn): {
  type: FootballMatchEvent['type'];
  detail: string;
} {
  const roll = secureRandomFloat(randomFn);
  if (roll < 0.4) {
    return {
      type: 'SHOT_WIDE',
      detail:
        secureRandomFloat(randomFn) < 0.5
          ? 'Shot from the edge of the box goes wide'
          : 'Forward effort drifts just past the post',
    };
  }
  if (roll < 0.64) {
    return {
      type: 'SAVE',
      detail:
        secureRandomFloat(randomFn) < 0.5
          ? 'Goalkeeper gets down quickly to make the save'
          : 'Keeper claims the shot at the second attempt',
    };
  }
  if (roll < 0.81) {
    return {
      type: 'CORNER',
      detail:
        secureRandomFloat(randomFn) < 0.5
          ? 'Defender puts it behind for a corner'
          : 'Corner awarded after a dangerous cross',
    };
  }
  if (roll < 0.95) {
    return {
      type: 'FOUL',
      detail:
        secureRandomFloat(randomFn) < 0.5
          ? 'Referee awards a free kick in midfield'
          : 'Late challenge stopped by the referee',
    };
  }
  if (roll < 0.985) {
    return {
      type: 'YELLOW_CARD',
      detail: 'Yellow card shown for a mistimed challenge',
    };
  }
  return {
    type: 'SUBSTITUTION',
    detail: 'Tactical substitution on the touchline',
  };
}

function createMatchEvents(
  goals: FootballGoalEvent[],
  durationMs: number,
  randomFn?: RandomFloatFn
): FootballMatchEvent[] {
  const events: FootballMatchEvent[] = [
    { id: createUniqueId('event'), atMs: 0, team: 'NEUTRAL', type: 'KICK_OFF', detail: 'Kick-off' },
    ...goals.map((goal) => ({
      id: goal.id,
      atMs: goal.atMs,
      team: goal.team,
      type: 'GOAL' as const,
      detail: 'Goal! Clinical finish',
    })),
  ];

  const actionCount = Math.max(5, Math.floor(durationMs / 8000));
  for (let index = 0; index < actionCount; index += 1) {
    const action = createMatchAction(randomFn);
    const atMs = Math.floor(
      secureRandomFloat(randomFn) * Math.max(1, durationMs - 2000)
    ) + 1000;
    events.push({
      id: createUniqueId('event'),
      atMs: Math.min(durationMs - 1, atMs),
      team: secureRandomFloat(randomFn) < 0.5 ? 'HOME' : 'AWAY',
      type: action.type,
      detail: action.detail,
    });
  }

  events.push(
    {
      id: createUniqueId('event'),
      atMs: Math.floor(durationMs / 2),
      team: 'NEUTRAL',
      type: 'HALF_TIME',
      detail: 'Half-time',
    },
    {
      id: createUniqueId('event'),
      atMs: durationMs - 1,
      team: 'NEUTRAL',
      type: 'FULL_TIME',
      detail: 'Full-time',
    }
  );
  return events.sort((a, b) => a.atMs - b.atMs);
}

function createEmptyTeamStats(): FootballTeamStats {
  return {
    possession: 50,
    shots: 0,
    shotsOnTarget: 0,
    corners: 0,
    fouls: 0,
    yellowCards: 0,
    saves: 0,
  };
}

function getVisibleStats(events: FootballMatchEvent[]): FootballMatchStats {
  const home = createEmptyTeamStats();
  const away = createEmptyTeamStats();
  let homeActions = 0;
  let awayActions = 0;

  for (const event of events) {
    if (event.team === 'NEUTRAL') continue;
    const teamStats = event.team === 'HOME' ? home : away;
    const opponentStats = event.team === 'HOME' ? away : home;
    if (event.type !== 'HALF_TIME' && event.type !== 'FULL_TIME' && event.type !== 'KICK_OFF') {
      if (event.team === 'HOME') homeActions += 1;
      else awayActions += 1;
    }

    switch (event.type) {
      case 'GOAL':
        teamStats.shots += 1;
        teamStats.shotsOnTarget += 1;
        break;
      case 'SAVE':
        teamStats.shots += 1;
        teamStats.shotsOnTarget += 1;
        opponentStats.saves += 1;
        break;
      case 'SHOT_WIDE':
        teamStats.shots += 1;
        break;
      case 'CORNER':
        teamStats.corners += 1;
        break;
      case 'FOUL':
        teamStats.fouls += 1;
        break;
      case 'YELLOW_CARD':
        teamStats.yellowCards += 1;
        teamStats.fouls += 1;
        break;
    }
  }

  home.possession = Math.max(
    35,
    Math.min(65, Math.round(50 + (homeActions - awayActions) * 2))
  );
  away.possession = 100 - home.possession;
  return { home, away };
}

function getMatchEvents(match: FootballMatch): FootballMatchEvent[] {
  if (match.events) return match.events;
  const durationMs = match.endsAtMs - match.kickoffAtMs;
  const events: FootballMatchEvent[] = [
    { id: `${match.id}-kickoff`, atMs: 0, team: 'NEUTRAL', type: 'KICK_OFF', detail: 'Kick-off' },
    ...match.goals.map((goal) => ({
      id: goal.id,
      atMs: goal.atMs,
      team: goal.team,
      type: 'GOAL' as const,
      detail: 'Goal! Clinical finish',
    })),
    {
      id: `${match.id}-halftime`,
      atMs: Math.floor(durationMs / 2),
      team: 'NEUTRAL' as const,
      type: 'HALF_TIME' as const,
      detail: 'Half-time',
    },
    {
      id: `${match.id}-fulltime`,
      atMs: durationMs - 1,
      team: 'NEUTRAL' as const,
      type: 'FULL_TIME' as const,
      detail: 'Full-time',
    },
  ];
  return events.sort((a, b) => a.atMs - b.atMs);
}

export function getFootballMinute(atMs: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.max(0, Math.min(90, Math.floor((atMs / durationMs) * 90)));
}

export function createFootballMatch(
  leagueName: string,
  leagueIndex: number,
  fixtureNumber: number,
  kickoffAtMs: number,
  durationSeconds: number,
  randomFn?: RandomFloatFn
): FootballMatch {
  const homeIndex = (fixtureNumber * 2) % TEAM_NAMES.length;
  const awayIndex = (homeIndex + 3 + fixtureNumber % 3) % TEAM_NAMES.length;
  const durationMs = durationSeconds * 1000;
  const { goals, finalScore } = createGoals(durationMs, randomFn);
  const events = createMatchEvents(goals, durationMs, randomFn);

  return {
    id: createUniqueId('match'),
    leagueId: getFootballLeagueId(leagueName, leagueIndex),
    leagueName,
    homeTeam: TEAM_NAMES[homeIndex],
    awayTeam: TEAM_NAMES[awayIndex],
    kickoffAtMs,
    endsAtMs: kickoffAtMs + durationMs,
    status: 'UPCOMING',
    goals,
    finalScore,
    createdAtMs: Date.now(),
    events,
  };
}

export function getFootballMatchStatus(
  match: FootballMatch,
  nowMs: number
): FootballMatchStatus {
  if (nowMs < match.kickoffAtMs) return 'UPCOMING';
  if (nowMs < match.endsAtMs) return 'IN_PLAY';
  return 'FINISHED';
}

export function getFootballBettingMarket(
  match: FootballMatch,
  config: FootballConfig,
  nowMs: number
): 'PRE_MATCH' | 'IN_PLAY' | null {
  const status = getFootballMatchStatus(match, nowMs);
  const cutoffMs = config.marketCutoffSeconds * 1000;
  if (status === 'UPCOMING' && nowMs < match.kickoffAtMs - cutoffMs) {
    return 'PRE_MATCH';
  }
  if (
    status === 'IN_PLAY' &&
    config.inPlayEnabled &&
    nowMs < match.endsAtMs - cutoffMs
  ) {
    return 'IN_PLAY';
  }
  return null;
}

export function getFootballPhase(elapsedMs: number, durationMs: number): string {
  const elapsed = Math.max(0, elapsedMs);
  if (elapsed < durationMs * (10 / 60)) return 'Opening play';
  if (elapsed < durationMs * (25 / 60)) return 'First attacking phase';
  if (elapsed < durationMs * (40 / 60)) return 'Midfield and attacking action';
  if (elapsed < durationMs * (50 / 60)) return 'Final attacking phase';
  if (elapsed < durationMs) return 'Closing moments';
  return 'Full-time';
}

export function toPublicFootballMatch(
  match: FootballMatch,
  nowMs: number
): PublicFootballMatch {
  const status = getFootballMatchStatus(match, nowMs);
  const elapsedMs = Math.max(0, Math.min(match.endsAtMs - match.kickoffAtMs, nowMs - match.kickoffAtMs));
  const goals =
    status === 'UPCOMING'
      ? []
      : match.goals.filter((goal) => goal.atMs <= elapsedMs);
  const currentScore = goals.reduce<FootballScore>(
    (score, goal) => ({
      ...score,
      [goal.team === 'HOME' ? 'home' : 'away']:
        score[goal.team === 'HOME' ? 'home' : 'away'] + 1,
    }),
    { home: 0, away: 0 }
  );
  const events =
    status === 'UPCOMING'
      ? []
      : getMatchEvents(match).filter((event) => event.atMs <= elapsedMs);

  return {
    id: match.id,
    leagueId: match.leagueId,
    leagueName: match.leagueName,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    kickoffAtMs: match.kickoffAtMs,
    endsAtMs: match.endsAtMs,
    status,
    goals,
    currentScore,
    finalScore: status === 'FINISHED' ? match.finalScore : null,
    events,
    stats: getVisibleStats(events),
  };
}

export function getFootballSelectionResult(
  score: FootballScore
): FootballSelection {
  if (score.home > score.away) return 'HOME';
  if (score.home < score.away) return 'AWAY';
  return 'DRAW';
}

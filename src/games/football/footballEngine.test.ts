import { describe, expect, it } from 'vitest';
import {
  createFootballMatch,
  DEFAULT_FOOTBALL_CONFIG,
  buildFootballStandings,
  getFootballBettingMarket,
  getFootballMinute,
  getFootballMatchStatus,
  getNextFootballKickoffAtMs,
  getFootballPhase,
  getFootballSelectionResult,
  normalizeFootballConfig,
  toPublicFootballMatch,
  validateFootballConfig,
} from './footballEngine';

describe('footballEngine', () => {
  it('creates exactly the configured real-time duration and reveals only elapsed goals', () => {
    const values = [0.75, 0.2, 0.2, 0.8, 0.2, 0.3, 0.2];
    let index = 0;
    const match = createFootballMatch(
      'Nairobi Premier',
      0,
      0,
      10_000,
      60,
      () => values[index++ % values.length]
    );

    expect(match.endsAtMs - match.kickoffAtMs).toBe(60_000);
    expect(getFootballMatchStatus(match, 9_999)).toBe('UPCOMING');
    expect(getFootballMatchStatus(match, 10_000)).toBe('IN_PLAY');
    expect(getFootballMatchStatus(match, 70_000)).toBe('FINISHED');

    const inPlay = toPublicFootballMatch(match, 30_000);
    expect(inPlay.goals).toHaveLength(1);
    expect(inPlay.finalScore).toBeNull();
    expect(inPlay.currentScore).toEqual({ home: 1, away: 0 });
    expect(inPlay.events.every((event) => event.atMs <= 30_000)).toBe(true);
    expect(inPlay.stats.home.shotsOnTarget).toBeGreaterThanOrEqual(1);
    expect(inPlay.stats.home.possession + inPlay.stats.away.possession).toBe(100);

    const finished = toPublicFootballMatch(match, 70_000);
    expect(finished.goals).toHaveLength(2);
    expect(finished.finalScore).toEqual(match.finalScore);
    expect(getFootballSelectionResult(finished.finalScore!)).toBe('HOME');
  });

  it('maps the 60-second simulation to a regulation-time football clock', () => {
    expect(getFootballMinute(0, 60_000)).toBe(0);
    expect(getFootballMinute(30_000, 60_000)).toBe(45);
    expect(getFootballMinute(60_000, 60_000)).toBe(90);
  });

  it('keeps a configurable recovery window after full-time before the next kickoff', () => {
    const previous = { kickoffAtMs: 100_000, endsAtMs: 160_000 };
    expect(getNextFootballKickoffAtMs(previous, 150_000, 60, 15)).toBe(175_000);
    expect(getNextFootballKickoffAtMs(previous, 150_000, 120, 15)).toBe(220_000);
    expect(getNextFootballKickoffAtMs(null, 150_000, 60, 15)).toBe(155_000);
  });

  it('builds league rankings from completed results and ignores unfinished scores', () => {
    const first = createFootballMatch('Nairobi Premier', 0, 0, 0, 60, () => 0);
    const second = createFootballMatch('Nairobi Premier', 0, 1, 0, 60, () => 0);
    const table = buildFootballStandings(
      [
        {
          ...first,
          status: 'FINISHED',
          finalScore: { home: 2, away: 0 },
          homeTeam: 'Nairobi City',
          awayTeam: 'Thika Rangers',
        },
        {
          ...second,
          status: 'FINISHED',
          finalScore: { home: 1, away: 1 },
          homeTeam: 'Thika Rangers',
          awayTeam: 'Nairobi City',
        },
        {
          ...createFootballMatch('Nairobi Premier', 0, 2, 100_000, 60, () => 0),
          finalScore: { home: 5, away: 0 },
        },
      ],
      ['Nairobi Premier'],
      100_000
    );
    const nairobi = table.find((row) => row.team === 'Nairobi City');
    const thika = table.find((row) => row.team === 'Thika Rangers');

    expect(nairobi).toMatchObject({
      position: 1,
      played: 2,
      won: 1,
      drawn: 1,
      points: 4,
      goalsFor: 3,
      goalsAgainst: 1,
      form: ['W', 'D'],
    });
    expect(thika).toMatchObject({
      position: 2,
      played: 2,
      points: 1,
      form: ['L', 'D'],
    });
    expect(table).toHaveLength(8);
  });

  it('maps the configured phase boundaries for a 60-second match', () => {
    expect(getFootballPhase(0, 60_000)).toBe('Opening play');
    expect(getFootballPhase(10_000, 60_000)).toBe('First attacking phase');
    expect(getFootballPhase(25_000, 60_000)).toBe('Midfield and attacking action');
    expect(getFootballPhase(40_000, 60_000)).toBe('Final attacking phase');
    expect(getFootballPhase(50_000, 60_000)).toBe('Closing moments');
    expect(getFootballPhase(60_000, 60_000)).toBe('Full-time');
  });

  it('suspends pre-match bets at cutoff and never treats started matches as pre-match', () => {
    const match = createFootballMatch(
      'Nairobi Premier',
      0,
      0,
      60_000,
      60,
      () => 0
    );
    const config = { ...DEFAULT_FOOTBALL_CONFIG, marketCutoffSeconds: 5 };

    expect(getFootballBettingMarket(match, config, 54_999)).toBe('PRE_MATCH');
    expect(getFootballBettingMarket(match, config, 55_000)).toBeNull();
    expect(getFootballBettingMarket(match, config, 60_000)).toBeNull();
    expect(
      getFootballBettingMarket(match, { ...config, inPlayEnabled: true }, 60_000)
    ).toBe('IN_PLAY');
    expect(
      getFootballBettingMarket(match, { ...config, inPlayEnabled: true }, 115_000)
    ).toBeNull();
  });

  it('normalizes missing legacy settings and rejects invalid league configuration', () => {
    const normalized = normalizeFootballConfig(undefined);
    expect(normalized.durationSeconds).toBe(60);
    expect(normalized.betweenMatchBreakSeconds).toBe(15);
    expect(normalizeFootballConfig({ durationSeconds: 60 }).betweenMatchBreakSeconds).toBe(15);
    expect(normalized.leagueNames).toHaveLength(3);

    expect(
      validateFootballConfig({
        ...DEFAULT_FOOTBALL_CONFIG,
        leagueNames: ['Same League', ' same league '],
      }).valid
    ).toBe(false);
    expect(
      validateFootballConfig({
        ...DEFAULT_FOOTBALL_CONFIG,
        durationSeconds: 0,
      }).valid
    ).toBe(false);
    expect(
      validateFootballConfig({
        ...DEFAULT_FOOTBALL_CONFIG,
        betweenMatchBreakSeconds: 4,
      }).valid
    ).toBe(false);
  });
});

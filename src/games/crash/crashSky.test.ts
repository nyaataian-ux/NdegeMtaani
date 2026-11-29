import { describe, expect, it } from 'vitest';
import { getCrashSkyTheme } from './crashSky';

describe('crashSky', () => {
  it('returns bright clear daylight synced to 9:00 AM morning time', () => {
    const nineAm = new Date(2026, 10, 29, 9, 0, 0);
    const sky = getCrashSkyTheme(nineAm);
    expect(sky.phase).toBe('MORNING');
    expect(sky.label).toBe('Morning Daylight');
    expect(sky.timeFormatted).toBe('09:00');
    expect(sky.isLightSky).toBe(true);
    expect(sky.sunVisible).toBe(true);
    expect(sky.moonVisible).toBe(false);
    expect(sky.starsOpacity).toBe(0);
  });

  it('transitions smoothly across midday, sunset golden hour, and night', () => {
    const midday = getCrashSkyTheme(new Date(2026, 10, 29, 13, 30, 0));
    expect(midday.phase).toBe('MIDDAY');
    expect(midday.isLightSky).toBe(true);
    expect(midday.sunVisible).toBe(true);

    const sunset = getCrashSkyTheme(new Date(2026, 10, 29, 17, 45, 0));
    expect(sunset.phase).toBe('GOLDEN_HOUR');
    expect(sunset.sunVisible).toBe(true);

    const night = getCrashSkyTheme(new Date(2026, 10, 29, 23, 15, 0));
    expect(night.phase).toBe('NIGHT');
    expect(night.isLightSky).toBe(false);
    expect(night.sunVisible).toBe(false);
    expect(night.moonVisible).toBe(true);
    expect(night.starsOpacity).toBeGreaterThan(0.5);
  });
});

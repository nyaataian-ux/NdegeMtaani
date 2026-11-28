import { describe, expect, it } from 'vitest';
import {
  getDefaultAdSlots,
  normalizeAdSlots,
  validateAdSlots,
} from './adConfig';

describe('adConfig', () => {
  it('fills missing campaign slots when loading an older config', () => {
    const slots = normalizeAdSlots({
      leaderboard: {
        enabled: false,
        headline: 'Updated campaign',
      },
    });

    expect(slots.leaderboard.enabled).toBe(false);
    expect(slots.leaderboard.headline).toBe('Updated campaign');
    expect(slots.leftRail.headline).toBe(getDefaultAdSlots().leftRail.headline);
    expect(slots.rightRailExtra.enabled).toBe(true);
  });

  it('accepts HTTPS and site-relative links but rejects unsafe destinations', () => {
    const slots = getDefaultAdSlots();
    slots.leaderboard.imageUrl = 'javascript:alert(1)';
    expect(validateAdSlots(slots).valid).toBe(false);

    const normalized = normalizeAdSlots({
      ...slots,
      leaderboard: {
        ...slots.leaderboard,
        clickUrl: '//outside.example/path',
      },
    });
    expect(normalized.leaderboard.clickUrl).toBe('');

    slots.leaderboard.imageUrl = '/images/banner.jpg';
    slots.leaderboard.clickUrl = 'https://example.com/campaign';
    expect(validateAdSlots(slots).valid).toBe(true);
  });

  it('rejects empty or oversized headlines', () => {
    const slots = getDefaultAdSlots();
    slots.brandSlot.headline = ' ';
    expect(validateAdSlots(slots).valid).toBe(false);

    slots.brandSlot.headline = 'x'.repeat(101);
    expect(validateAdSlots(slots).valid).toBe(false);
  });
});

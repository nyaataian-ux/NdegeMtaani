import type { AdSlotConfig, AdSlotId, AdSlots } from '../types/index.ts';

export const AD_SLOT_DEFINITIONS: readonly {
  id: AdSlotId;
  label: string;
  placement: string;
  size: string;
}[] = [
  { id: 'leaderboard', label: 'Top leaderboard', placement: 'Lobby top', size: '728 × 90' },
  { id: 'leftRail', label: 'Left rail feature', placement: 'Lobby left rail', size: '300 × 250' },
  { id: 'rightRail', label: 'Right rail feature', placement: 'Lobby right rail', size: '300 × 250' },
  { id: 'housePromo', label: 'House flight promo', placement: 'Lobby lower showcase', size: '580 × 140' },
  { id: 'brandSlot', label: 'Partner brand slot', placement: 'Lobby lower showcase', size: '580 × 140' },
  { id: 'inlineBanner', label: 'Featured games banner', placement: 'Between games and missions', size: '728 × 100' },
  { id: 'leftRailExtra', label: 'Left margin tile', placement: 'Below left rail', size: '300 × 250' },
  { id: 'rightRailExtra', label: 'Right margin tile', placement: 'Below right rail', size: '300 × 250' },
];

export const DEFAULT_AD_SLOTS: AdSlots = {
  leaderboard: {
    enabled: true,
    eyebrow: 'FEATURED NAIROBI FLIGHT · FROM 10 KSH',
    headline: 'Fly High on Ndege Mtaani · Reserve This Partner Banner Slot',
    description: 'Explore the virtual-credit flight demo.',
    imageUrl: '/assets/aistudio/Bet_Mtaani_Crown_Kickoff_Logo_67fafed5.webp',
    clickUrl: '',
  },
  leftRail: {
    enabled: true,
    eyebrow: 'PARTNER SPOTLIGHT · LUCKY LOTTO',
    headline: 'Match 5 of 30 for 10,000 Ksh',
    description: 'Instant Quick Pick and a simulated sphere draw.',
    imageUrl: '/src/assets/images/card_lucky_lotto_1795808812201.jpg',
    clickUrl: '',
  },
  rightRail: {
    enabled: true,
    eyebrow: 'PARTNER SPOTLIGHT · SPIN & WIN',
    headline: 'Spin & Win Brass Wheel',
    description: 'Try the virtual prize wheel from 10 Ksh.',
    imageUrl: '/src/assets/images/card_spin_wheel_1795808810314.jpg',
    clickUrl: '',
  },
  housePromo: {
    enabled: true,
    eyebrow: 'ADVERT SPACE · HOUSE FLIGHT PROMO',
    headline: 'Ndege Mtaani Studio',
    description: 'Real-time animated takeoff and instant virtual-credit cash-out.',
    imageUrl: '/assets/aistudio/Bet_Mtaani_Crown_Kickoff_Logo_67fafed5.webp',
    clickUrl: '',
  },
  brandSlot: {
    enabled: true,
    eyebrow: 'OPEN ADVERT SPACE · KENYAN BRAND SLOT',
    headline: 'Feature Your Campaign Here',
    description: 'A dedicated sponsor unit for partner banners and announcements.',
    imageUrl: '',
    clickUrl: '',
  },
  inlineBanner: {
    enabled: true,
    eyebrow: 'SPONSORED · LOBBY BANNER',
    headline: 'Feature your campaign between games and missions',
    description: 'Use this flexible banner for partner promotions and announcements.',
    imageUrl: '',
    clickUrl: '',
  },
  leftRailExtra: {
    enabled: true,
    eyebrow: 'SPONSORED · LEFT RAIL',
    headline: 'Promote your brand here',
    description: 'A second left-margin placement in the lobby.',
    imageUrl: '',
    clickUrl: '',
  },
  rightRailExtra: {
    enabled: true,
    eyebrow: 'SPONSORED · RIGHT RAIL',
    headline: 'Reach players from the right rail',
    description: 'A second right-margin placement in the lobby.',
    imageUrl: '',
    clickUrl: '',
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeText(value: unknown, fallback: string, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback;
}

function normalizeSlot(value: unknown, fallback: AdSlotConfig): AdSlotConfig {
  const slot = isRecord(value) ? value : {};
  const imageUrl = normalizeText(slot.imageUrl, fallback.imageUrl, 500);
  const clickUrl = normalizeText(slot.clickUrl, fallback.clickUrl, 500);
  return {
    enabled: typeof slot.enabled === 'boolean' ? slot.enabled : fallback.enabled,
    eyebrow: normalizeText(slot.eyebrow, fallback.eyebrow, 64),
    headline: normalizeText(slot.headline, fallback.headline, 100),
    description: normalizeText(slot.description, fallback.description, 240),
    imageUrl: isAllowedAdUrl(imageUrl) ? imageUrl : fallback.imageUrl,
    clickUrl: isAllowedAdUrl(clickUrl) ? clickUrl : fallback.clickUrl,
  };
}

export function getDefaultAdSlots(): AdSlots {
  return {
    leaderboard: { ...DEFAULT_AD_SLOTS.leaderboard },
    leftRail: { ...DEFAULT_AD_SLOTS.leftRail },
    rightRail: { ...DEFAULT_AD_SLOTS.rightRail },
    housePromo: { ...DEFAULT_AD_SLOTS.housePromo },
    brandSlot: { ...DEFAULT_AD_SLOTS.brandSlot },
    inlineBanner: { ...DEFAULT_AD_SLOTS.inlineBanner },
    leftRailExtra: { ...DEFAULT_AD_SLOTS.leftRailExtra },
    rightRailExtra: { ...DEFAULT_AD_SLOTS.rightRailExtra },
  };
}

export function normalizeAdSlots(value: unknown): AdSlots {
  const slots = isRecord(value) ? value : {};
  return {
    leaderboard: normalizeSlot(slots.leaderboard, DEFAULT_AD_SLOTS.leaderboard),
    leftRail: normalizeSlot(slots.leftRail, DEFAULT_AD_SLOTS.leftRail),
    rightRail: normalizeSlot(slots.rightRail, DEFAULT_AD_SLOTS.rightRail),
    housePromo: normalizeSlot(slots.housePromo, DEFAULT_AD_SLOTS.housePromo),
    brandSlot: normalizeSlot(slots.brandSlot, DEFAULT_AD_SLOTS.brandSlot),
    inlineBanner: normalizeSlot(slots.inlineBanner, DEFAULT_AD_SLOTS.inlineBanner),
    leftRailExtra: normalizeSlot(slots.leftRailExtra, DEFAULT_AD_SLOTS.leftRailExtra),
    rightRailExtra: normalizeSlot(slots.rightRailExtra, DEFAULT_AD_SLOTS.rightRailExtra),
  };
}

function isAllowedAdUrl(value: string): boolean {
  if (!value) return true;
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    return true;
  }
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateAdSlots(
  value: unknown
): { valid: true } | { valid: false; error: string } {
  if (!isRecord(value)) {
    return { valid: false, error: 'Ad placements must be an object.' };
  }

  for (const definition of AD_SLOT_DEFINITIONS) {
    const rawSlot = value[definition.id];
    if (!isRecord(rawSlot) || typeof rawSlot.enabled !== 'boolean') {
      return { valid: false, error: `Invalid settings for ${definition.label}.` };
    }

    const textFields = [
      ['eyebrow', 64, false],
      ['headline', 100, true],
      ['description', 240, false],
      ['imageUrl', 500, false],
      ['clickUrl', 500, false],
    ] as const;

    for (const [field, maxLength, required] of textFields) {
      const fieldValue = rawSlot[field];
      if (
        typeof fieldValue !== 'string' ||
        fieldValue.trim().length > maxLength ||
        (required && fieldValue.trim().length === 0)
      ) {
        return { valid: false, error: `Invalid ${field} for ${definition.label}.` };
      }
    }

    const imageUrl = rawSlot.imageUrl;
    const clickUrl = rawSlot.clickUrl;
    if (
      typeof imageUrl !== 'string' ||
      typeof clickUrl !== 'string' ||
      !isAllowedAdUrl(imageUrl) ||
      !isAllowedAdUrl(clickUrl)
    ) {
      return {
        valid: false,
        error: `Use HTTPS or a site-relative URL for ${definition.label}.`,
      };
    }
  }

  return { valid: true };
}

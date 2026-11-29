export type SkyPhaseId =
  | 'DAWN'
  | 'MORNING'
  | 'MIDDAY'
  | 'GOLDEN_HOUR'
  | 'DUSK'
  | 'NIGHT';

export interface CrashSkyTheme {
  phase: SkyPhaseId;
  label: string;
  timeFormatted: string;
  isLightSky: boolean;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  sunVisible: boolean;
  sunX: number;
  sunY: number;
  sunColor: string;
  sunGlow: string;
  moonVisible: boolean;
  moonX: number;
  moonY: number;
  moonOpacity: number;
  starsOpacity: number;
  cloudColor: string;
  cloudHighlight: string;
  cloudOpacity: number;
  ridgeColor: string;
  runwayColor: string;
  strobeOpacity: number;
  stageBorderClass: string;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function formatLocalClock(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function getCrashSkyTheme(date: Date = new Date()): CrashSkyTheme {
  const hour = date.getHours() + date.getMinutes() / 60;
  const timeFormatted = formatLocalClock(date);

  // Dawn: 05:15 – 07:15
  if (hour >= 5.25 && hour < 7.25) {
    const t = (hour - 5.25) / 2;
    return {
      phase: 'DAWN',
      label: 'Dawn Sky',
      timeFormatted,
      isLightSky: false,
      skyTop: '#172554',
      skyMid: '#7C4D6B',
      skyHorizon: '#FDBA74',
      sunVisible: true,
      sunX: lerp(575, 530, t),
      sunY: lerp(262, 195, t),
      sunColor: '#FDE047',
      sunGlow: '#FB923C',
      moonVisible: false,
      moonX: 140,
      moonY: 72,
      moonOpacity: 0,
      starsOpacity: lerp(0.45, 0, t),
      cloudColor: '#FED7AA',
      cloudHighlight: '#FFF7ED',
      cloudOpacity: 0.56,
      ridgeColor: '#233042',
      runwayColor: '#111827',
      strobeOpacity: lerp(0.65, 0.28, t),
      stageBorderClass: 'border-[#94A3B8]/50',
    };
  }

  // Morning Daylight: 07:15 – 11:15 (e.g. 9:00 AM clear real-life daylight)
  if (hour >= 7.25 && hour < 11.25) {
    const t = (hour - 7.25) / 4;
    return {
      phase: 'MORNING',
      label: 'Morning Daylight',
      timeFormatted,
      isLightSky: true,
      skyTop: '#1D6FA5',
      skyMid: '#4FA3E3',
      skyHorizon: '#D4EBFF',
      sunVisible: true,
      sunX: lerp(528, 410, t),
      sunY: lerp(180, 74, t),
      sunColor: '#FFFBEB',
      sunGlow: '#FDE68A',
      moonVisible: false,
      moonX: 140,
      moonY: 72,
      moonOpacity: 0,
      starsOpacity: 0,
      cloudColor: '#E2E8F0',
      cloudHighlight: '#FFFFFF',
      cloudOpacity: 0.88,
      ridgeColor: '#48755E',
      runwayColor: '#1E293B',
      strobeOpacity: 0.16,
      stageBorderClass: 'border-[#93C5FD]',
    };
  }

  // Midday / Afternoon Daylight: 11:15 – 16:30
  if (hour >= 11.25 && hour < 16.5) {
    const t = (hour - 11.25) / 5.25;
    return {
      phase: 'MIDDAY',
      label: 'Daylight Sky',
      timeFormatted,
      isLightSky: true,
      skyTop: '#0369A1',
      skyMid: '#38BDF8',
      skyHorizon: '#E0F2FE',
      sunVisible: true,
      sunX: lerp(405, 225, t),
      sunY: lerp(62, 125, t),
      sunColor: '#FFFFFF',
      sunGlow: '#FEF9C3',
      moonVisible: false,
      moonX: 140,
      moonY: 72,
      moonOpacity: 0,
      starsOpacity: 0,
      cloudColor: '#F1F5F9',
      cloudHighlight: '#FFFFFF',
      cloudOpacity: 0.84,
      ridgeColor: '#3B6651',
      runwayColor: '#1E293B',
      strobeOpacity: 0.12,
      stageBorderClass: 'border-[#7DD3FC]',
    };
  }

  // Golden Hour / Sunset: 16:30 – 18:45
  if (hour >= 16.5 && hour < 18.75) {
    const t = (hour - 16.5) / 2.25;
    return {
      phase: 'GOLDEN_HOUR',
      label: 'Golden Hour',
      timeFormatted,
      isLightSky: false,
      skyTop: '#1E3A8A',
      skyMid: '#C2410C',
      skyHorizon: '#FBBF24',
      sunVisible: true,
      sunX: lerp(220, 126, t),
      sunY: lerp(136, 250, t),
      sunColor: '#FDE047',
      sunGlow: '#F97316',
      moonVisible: false,
      moonX: 540,
      moonY: 68,
      moonOpacity: 0,
      starsOpacity: lerp(0, 0.14, t),
      cloudColor: '#FDBA74',
      cloudHighlight: '#FEF3C7',
      cloudOpacity: 0.6,
      ridgeColor: '#291D2A',
      runwayColor: '#111827',
      strobeOpacity: lerp(0.3, 0.68, t),
      stageBorderClass: 'border-[#475569]',
    };
  }

  // Dusk / Twilight: 18:45 – 19:45
  if (hour >= 18.75 && hour < 19.75) {
    const t = hour - 18.75;
    return {
      phase: 'DUSK',
      label: 'Dusk Sky',
      timeFormatted,
      isLightSky: false,
      skyTop: '#0B132B',
      skyMid: '#312E81',
      skyHorizon: '#9A3412',
      sunVisible: false,
      sunX: 120,
      sunY: 268,
      sunColor: '#FB923C',
      sunGlow: '#EA580C',
      moonVisible: true,
      moonX: 548,
      moonY: 68,
      moonOpacity: lerp(0.2, 0.72, t),
      starsOpacity: lerp(0.2, 0.62, t),
      cloudColor: '#475569',
      cloudHighlight: '#64748B',
      cloudOpacity: 0.34,
      ridgeColor: '#0F172A',
      runwayColor: '#090D16',
      strobeOpacity: 0.8,
      stageBorderClass: 'border-[#334155]',
    };
  }

  // Night: 19:45 – 05:15
  return {
    phase: 'NIGHT',
    label: 'Night Sky',
    timeFormatted,
    isLightSky: false,
    skyTop: '#030814',
    skyMid: '#0A192F',
    skyHorizon: '#142E4F',
    sunVisible: false,
    sunX: 120,
    sunY: 280,
    sunColor: '#FDE047',
    sunGlow: '#F59E0B',
    moonVisible: true,
    moonX: 548,
    moonY: 66,
    moonOpacity: 0.9,
    starsOpacity: 0.78,
    cloudColor: '#1E293B',
    cloudHighlight: '#334155',
    cloudOpacity: 0.28,
    ridgeColor: '#07111E',
    runwayColor: '#050A12',
    strobeOpacity: 0.88,
    stageBorderClass: 'border-[#1E293B]',
  };
}

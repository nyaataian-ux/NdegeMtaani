import { useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleDot,
  Disc,
  Gamepad2,
  History,
  Home,
  Lock,
  Plane,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  ActivityRecord,
  AdSlotConfig,
  AdSlots,
  GameId,
  MissionId,
  MissionsSnapshot,
  MpesaDarajaStatus,
  MpesaDepositRecord,
  NavRoute,
  SimulatedWithdrawalRequest,
} from '../types';
import {
  MIN_DEMO_STAKE,
  MIN_MPESA_DEPOSIT,
  MIN_SIMULATED_TOPUP,
  MIN_SIMULATED_WITHDRAWAL,
} from '../wallet/demoWallet';
import type { CashierModalMode } from './CashierModal';
import { MpesaMark } from './MpesaMark';

interface LobbyViewProps {
  balance: number;
  adSlots: AdSlots;
  roundsPlayed: number;
  recentActivity: ActivityRecord[];
  withdrawals: SimulatedWithdrawalRequest[];
  mpesaDeposits: MpesaDepositRecord[];
  missions: MissionsSnapshot;
  mpesaStatus: MpesaDarajaStatus;
  onPlayGame: (game: GameId) => void;
  onNavigate: (route: NavRoute) => void;
  onOpenResetModal: () => void;
  onOpenCashier: (mode: CashierModalMode) => void;
  onClaimMission: (
    missionId: MissionId
  ) => Promise<{ ok: true; reward: number; title: string } | { ok: false; error: string }>;
  onMpesaStkDeposit: (
    amount: number,
    phone: string
  ) => Promise<{ ok: true; deposit: MpesaDepositRecord } | { ok: false; error: string }>;
  onSimulatedTopUp: (
    amount: number,
    phoneRef?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRequestWithdrawal: (
    amount: number,
    accountRef: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

const HERO_IMAGE = '/src/assets/images/hero_spinx_studio_1795808811792.jpg';

const GAME_CARDS: {
  id: GameId;
  title: string;
  category: string;
  meta: string;
  highlight: string;
  image: string;
  alt: string;
  description: string;
}[] = [
  {
    id: 'crash',
    title: 'Ndege Mtaani',
    category: 'Flight',
    meta: 'From 10 Ksh · Auto Cash-Out',
    highlight: 'Up to 50.00×',
    image: '/src/assets/images/card_crash_flight_1795808812806.jpg',
    alt: 'Red stunt plane climbing through emerald twilight sky over golden horizon',
    description:
      'Launch Ndege Mtaani from 1.00× with as little as 10 Ksh and lock in your cash-out before takeoff ends.',
  },
  {
    id: 'wheel',
    title: 'Spin & Win',
    category: 'Wheel',
    meta: 'From 10 Ksh · Instant Spin',
    highlight: 'Up to 10×',
    image: '/src/assets/images/card_spin_wheel_1795808810314.jpg',
    alt: 'Precision mechanical brushed-brass and emerald enamel prize wheel',
    description:
      'Pick your Ksh stake, spin the illuminated brass wheel, and score instant multipliers.',
  },
  {
    id: 'lotto',
    title: 'Lucky Lotto',
    category: 'Draw',
    meta: '5 of 30 Draw · Quick Pick',
    highlight: '10,000 Ksh',
    image: '/src/assets/images/card_lucky_lotto_1795808812201.jpg',
    alt: 'Glossy emerald green, gold, and ivory lottery spheres in a steel glass draw chamber',
    description:
      'Pick five numbers from 1 to 30, trigger the sphere draw, and match up to five numbers.',
  },
  {
    id: 'football',
    title: 'Virtual Football',
    category: 'Football',
    meta: '60-Second Matches · 1X2',
    highlight: '3 Virtual Leagues',
    image: '',
    alt: 'Virtual football match',
    description:
      'Follow server-timed virtual matches, place demo-credit 1X2 picks, and see results settle at full-time.',
  },
];

function ResilientMediaFrame({
  src,
  alt,
  fallbackLabel,
  className = '',
}: {
  src: string;
  alt: string;
  fallbackLabel: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#0F3F14] via-[#1B2533] to-[#0D131D] text-xs font-semibold text-white/85 ${className}`}
      >
        <span>{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

function AdPlacement({
  slot,
  label,
  tone = 'light',
  layout = 'card',
  actionLabel,
  onAction,
}: {
  slot: AdSlotConfig;
  label: string;
  tone?: 'light' | 'dark';
  layout?: 'banner' | 'card' | 'showcase';
  actionLabel?: string;
  onAction?: () => void;
}) {
  if (!slot.enabled) return null;

  const isDark = tone === 'dark';
  const copy = (
    <div
      className={`overflow-hidden rounded-xl border shadow-[0_4px_18px_-6px_rgba(15,23,42,0.2)] ${
        isDark
          ? 'border-[#24303F] bg-[#111821] text-white'
          : 'border-[#D6DEE8] bg-white text-[#0F172A]'
      } ${layout === 'banner' ? 'flex flex-col sm:flex-row sm:items-stretch' : ''}`}
    >
      {slot.imageUrl && (
        <ResilientMediaFrame
          src={slot.imageUrl}
          alt={slot.headline}
          fallbackLabel={slot.headline}
          className={
            layout === 'banner'
              ? 'h-36 w-full shrink-0 sm:h-auto sm:w-56'
              : layout === 'showcase'
                ? 'h-36 w-full object-cover'
                : 'h-32 w-full object-cover'
          }
        />
      )}
      <div className={`min-w-0 flex-1 p-4 ${layout === 'showcase' ? 'sm:p-5' : ''}`}>
        <p
          className={`text-[10px] font-bold uppercase tracking-[0.06em] ${
            isDark ? 'text-[#FDE047]' : 'text-[#159E0D]'
          }`}
        >
          {slot.eyebrow || label}
        </p>
        <h3 className="mt-1 font-display text-sm font-extrabold">{slot.headline}</h3>
        {slot.description && (
          <p
            className={`mt-1.5 text-xs leading-relaxed ${
              isDark ? 'text-[#CBD5E1]' : 'text-[#475569]'
            }`}
          >
            {slot.description}
          </p>
        )}
        {slot.clickUrl ? (
          <span
            className={`mt-3 inline-flex items-center gap-1 text-xs font-bold ${
              isDark ? 'text-[#34D399]' : 'text-[#159E0D]'
            }`}
          >
            Visit sponsor <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        ) : onAction && actionLabel ? (
          <button
            type="button"
            onClick={onAction}
            className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#159E0D] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#12850B]"
          >
            <span>{actionLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <section aria-label={label} className="space-y-1.5">
      <p className="px-1 text-[10px] font-semibold tracking-[0.06em] text-[#64748B] uppercase">
        {label}
      </p>
      {slot.clickUrl ? (
        <a
          href={slot.clickUrl}
          target={slot.clickUrl.startsWith('/') ? undefined : '_blank'}
          rel="noopener noreferrer"
          className="block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#159E0D]"
          aria-label={`Visit sponsor: ${slot.headline}`}
        >
          {copy}
        </a>
      ) : (
        copy
      )}
    </section>
  );
}

export function LobbyView({
  balance,
  adSlots,
  roundsPlayed,
  recentActivity,
  withdrawals,
  mpesaDeposits,
  missions,
  mpesaStatus,
  onPlayGame,
  onNavigate,
  onOpenResetModal,
  onOpenCashier,
  onClaimMission,
  onMpesaStkDeposit,
  onSimulatedTopUp,
  onRequestWithdrawal,
}: LobbyViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | GameId>('all');
  const [slipTab, setSlipTab] = useState<'wallet' | 'recent'>('wallet');
  const [cashierMode, setCashierMode] = useState<'topup' | 'withdraw'>('topup');
  const [topUpInput, setTopUpInput] = useState('100');
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('200');
  const [phoneRefInput, setPhoneRefInput] = useState('');
  const [cashierBusy, setCashierBusy] = useState(false);
  const [claimingMissionId, setClaimingMissionId] = useState<MissionId | null>(null);
  const [cashierNotice, setCashierNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [quickLaunchGame, setQuickLaunchGame] = useState<GameId>('crash');

  const slipRecent = recentActivity.slice(0, 6);
  const recentWithdrawals = withdrawals.slice(0, 3);
  const latestMpesaDeposits = mpesaDeposits
    .filter(
      (d): d is MpesaDepositRecord =>
        Boolean(d && typeof d.checkoutRequestId === 'string' && typeof d.status === 'string')
    )
    .slice(0, 2);
  const visibleCards =
    categoryFilter === 'all'
      ? GAME_CARDS
      : GAME_CARDS.filter((c) => c.id === categoryFilter);

  const handleTopUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCashierNotice(null);
    setCashierBusy(true);
    try {
      const amount = Number(topUpInput);
      if (mpesaStatus.stkConfigured) {
        const res = await onMpesaStkDeposit(amount, phoneRefInput);
        if (!res.ok) {
          setCashierNotice({ type: 'error', text: res.error });
        } else if (!res.deposit) {
          setCashierNotice({
            type: 'error',
            text: 'M-Pesa request did not return a transaction record.',
          });
        } else {
          setCashierNotice({
            type: 'ok',
            text: `STK Push sent to ${res.deposit.maskedPhone} (${res.deposit.amount.toLocaleString()} Ksh). Confirm PIN on phone.`,
          });
        }
      } else {
        const res = await onSimulatedTopUp(amount, phoneRefInput.trim() || undefined);
        if (!res.ok) {
          setCashierNotice({ type: 'error', text: res.error ?? 'Top-up failed.' });
        } else {
          setCashierNotice({
            type: 'ok',
            text: `Added +${amount.toLocaleString()} Ksh (offline test credit).`,
          });
        }
      }
    } finally {
      setCashierBusy(false);
    }
  };

  const handleWithdrawSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCashierNotice(null);
    setCashierBusy(true);
    try {
      const amount = Number(withdrawAmountInput);
      const res = await onRequestWithdrawal(amount, phoneRefInput);
      if (!res.ok) {
        setCashierNotice({ type: 'error', text: res.error ?? 'Request failed.' });
      } else {
        setCashierNotice({
          type: 'ok',
          text: mpesaStatus.b2cConfigured
            ? `Queued ${amount.toLocaleString()} Ksh M-Pesa B2C payout for Admin approval.`
            : `Submitted ${amount.toLocaleString()} Ksh withdrawal to Admin queue.`,
        });
      }
    } finally {
      setCashierBusy(false);
    }
  };

  const quickTiles = [
    {
      label: 'Lobby',
      tileBg: 'bg-white text-[#159E0D]',
      Icon: Home,
      onClick: () => setCategoryFilter('all'),
    },
    {
      label: 'Ndege Mtaani',
      tileBg: 'bg-[#E11D48] text-white',
      Icon: Plane,
      onClick: () => onPlayGame('crash'),
    },
    {
      label: 'Spin & Win',
      tileBg: 'bg-[#F59E0B] text-[#111827]',
      Icon: Disc,
      onClick: () => onPlayGame('wheel'),
    },
    {
      label: 'Lucky Lotto',
      tileBg: 'bg-[#0284C7] text-white',
      Icon: Sparkles,
      onClick: () => onPlayGame('lotto'),
    },
    {
      label: 'Virtual Football',
      tileBg: 'bg-[#166534] text-white',
      Icon: CircleDot,
      onClick: () => onPlayGame('football'),
    },
    {
      label: 'All Games',
      tileBg: 'bg-[#1F2937] text-[#34D399]',
      Icon: Gamepad2,
      onClick: () => onPlayGame('crash'),
    },
    {
      label: 'Missions',
      tileBg: 'bg-[#111821] text-[#FDE047]',
      Icon: Trophy,
      onClick: () => onNavigate('missions'),
    },
    {
      label: 'Activity',
      tileBg: 'bg-[#7C3AED] text-white',
      Icon: History,
      onClick: () => onNavigate('activity'),
    },
    {
      label: 'Rules',
      tileBg: 'bg-[#0F766E] text-white',
      Icon: BookOpen,
      onClick: () => onNavigate('rules'),
    },
    {
      label: 'Safety',
      tileBg: 'bg-[#374151] text-[#FDE047]',
      Icon: ShieldCheck,
      onClick: () => onNavigate('responsible'),
    },
    {
      label: 'Admin',
      tileBg: 'bg-[#111827] text-[#34D399]',
      Icon: Lock,
      onClick: () => onNavigate('admin'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* OdiBets-Style Vivid Green Quick-Tile Strip */}
      <section
        aria-label="Quick launch shortcuts"
        className="rounded-xl border-t border-white/25 bg-[#159E0D] [background-image:repeating-linear-gradient(-45deg,rgba(255,255,255,0.035)_0px,rgba(255,255,255,0.035)_6px,transparent_6px,transparent_12px)] px-4 py-3 shadow-[0_4px_14px_-4px_rgba(21,158,13,0.45)]"
      >
        <div className="flex items-center gap-3.5 overflow-x-auto pb-0.5">
          {quickTiles.map(({ label, tileBg, Icon, onClick }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className="group flex flex-col items-center gap-1.5 px-1.5 py-0.5 text-white shrink-0"
            >
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-xl ring-1 ring-black/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_2px_6px_rgba(0,0,0,0.2)] transition-transform duration-150 group-hover:-translate-y-0.5 ${tileBg}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-bold tracking-tight text-white whitespace-nowrap">
                {label}
              </span>
            </button>
          ))}
        </div>
      </section>

      <AdPlacement
        slot={adSlots.leaderboard}
        label="Leaderboard advert · 728×90"
        tone="dark"
        layout="banner"
        actionLabel="Play Ndege Mtaani"
        onAction={() => onPlayGame('crash')}
      />

      {/* 3-Column OdiBets Kenyan Desktop Lobby */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6 items-start">
        {/* Left Rail */}
        <aside
          aria-label="Games and navigation directory"
          className="hidden lg:block lg:col-span-3 space-y-5"
        >
          <div className="grid grid-cols-2 gap-2.5">
            {GAME_CARDS.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onPlayGame(card.id)}
                className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[#D4DCE6] bg-[#111827] text-left shadow-xs"
              >
                <ResilientMediaFrame
                  src={card.image}
                  alt={card.alt}
                  fallbackLabel={card.title}
                  className="h-full w-full transition-transform duration-200 group-hover:scale-105"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent"
                />
                <span className="absolute bottom-2 left-2.5 right-2 font-display text-xs font-extrabold text-white truncate">
                  {card.title}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="group relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-xl border border-[#D4DCE6] bg-gradient-to-br from-[#373D47] to-[#1F242D] p-3 text-left shadow-xs hover:border-[#159E0D]"
            >
              <Trophy className="h-5 w-5 text-[#F5A623]" aria-hidden="true" />
              <div>
                <span className="block font-display text-xs font-extrabold text-white">
                  Admin Console
                </span>
                <span className="block text-[10px] text-white/75">
                  Profit & Queue
                </span>
              </div>
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
            <div className="border-t-2 border-[#159E0D] bg-[#1E2530] px-4 py-2.5 text-white">
              <h2 className="font-display text-sm font-bold tracking-tight">
                Instant Demo Games
              </h2>
            </div>
            <div className="divide-y divide-[#EDF0F4]">
              <button
                type="button"
                onClick={() => onPlayGame('crash')}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-sm text-[#111827] hover:bg-[#F4FBF4] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Plane className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
                  <span className="font-semibold">Ndege Mtaani</span>
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#159E0D]">
                  50×
                </span>
              </button>
              <button
                type="button"
                onClick={() => onPlayGame('wheel')}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-sm text-[#111827] hover:bg-[#F4FBF4] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Disc className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                  <span className="font-semibold">Spin & Win</span>
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#D97706]">
                  10×
                </span>
              </button>
              <button
                type="button"
                onClick={() => onPlayGame('lotto')}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-sm text-[#111827] hover:bg-[#F4FBF4] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="h-4 w-4 text-[#0284C7]" aria-hidden="true" />
                  <span className="font-semibold">Lucky Lotto</span>
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#0284C7]">
                  10K
                </span>
              </button>
              <button
                type="button"
                onClick={() => onPlayGame('football')}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-sm text-[#111827] transition-colors hover:bg-[#F4FBF4]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <CircleDot className="h-4 w-4 text-[#166534]" aria-hidden="true" />
                  <span className="font-semibold">Virtual Football</span>
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#166534]">
                  60s
                </span>
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
            <div className="border-t-2 border-[#F5A623] bg-[#1E2530] px-4 py-2.5 text-white">
              <h2 className="font-display text-sm font-bold tracking-tight">
                Platform & Controls
              </h2>
            </div>
            <div className="divide-y divide-[#EDF0F4]">
              <button
                type="button"
                onClick={() => onNavigate('missions')}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-[#374151] hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Trophy className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                  <span className="font-semibold">Daily Missions</span>
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#159E0D]">
                  {missions.readyToClaimCount > 0
                    ? `${missions.readyToClaimCount} ready`
                    : `${missions.completedCount}/${missions.missions.length}`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('activity')}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-[#374151] hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <History className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
                  <span>Activity & Ledger</span>
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#111827]">
                  {roundsPlayed}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-[#374151] hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <BookOpen className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
                  <span>How to Play</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('responsible')}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-[#374151] hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
                  <span>Responsible Play</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-[#374151] hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Lock className="h-4 w-4 text-[#159E0D]" aria-hidden="true" />
                  <span>Owner Admin Console</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('config')}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-[#374151] hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <SlidersHorizontal className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
                  <span>Demo Config</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
              </button>
            </div>
          </div>

          <AdPlacement
            slot={adSlots.leftRail}
            label="Left rail advert · 300×250"
            tone="dark"
            actionLabel="Try Lucky Lotto"
            onAction={() => onPlayGame('lotto')}
          />
          <AdPlacement
            slot={adSlots.leftRailExtra}
            label="Left margin advert · 300×250"
            tone="dark"
          />
        </aside>

        {/* Center Stage */}
        <div className="lg:col-span-6 space-y-5">
          <section className="relative overflow-hidden rounded-xl border border-[#24303F] bg-[#0B1218] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.45)] min-h-[250px]">
            <div
              aria-hidden="true"
              className="relative z-20 h-[2px] w-full bg-gradient-to-r from-[#159E0D] via-[#FDE047] to-[#DC2626]"
            />
            <ResilientMediaFrame
              src={HERO_IMAGE}
              alt="Luxury studio gaming desk with brushed brass wheel accents and emerald ambient lighting"
              fallbackLabel="Bet Mtaani Studio"
              className="absolute inset-0 h-full w-full"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#070E14]/96 via-[#0A131A]/85 to-[#070E14]/35"
            />

            <div className="relative z-10 flex flex-col justify-between p-5 sm:p-7 max-w-xl space-y-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-3.5">
                  <img
                    src="/assets/aistudio/Bet_Mtaani_Crown_Kickoff_Logo_67fafed5.webp"
                    alt="Bet Mtaani Logo"
                    className="h-12 w-auto object-contain mix-blend-lighten"
                  />
                  <span aria-hidden="true" className="h-6 w-px bg-white/20" />
                  <p className="text-xs font-bold tracking-wide text-[#FDE047] uppercase">
                    Karibu Nairobi · Virtual Ksh
                  </p>
                </div>
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  Play from {MIN_DEMO_STAKE} Ksh with live server settlement.
                </h1>
                <p className="text-sm leading-relaxed text-[#E2E8F0]">
                  Launch Ndege Mtaani, spin the brushed-brass wheel, or draw Lucky Lotto
                  numbers with virtual Ksh. Zero cash risk.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onPlayGame('crash')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#159E0D] px-5 py-2.5 text-sm font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] transition-colors hover:bg-[#12850B] min-h-[42px]"
                >
                  <span>Play Ndege Mtaani</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-[#111821]/80 px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E293B] min-h-[42px]"
                >
                  <span>Admin Console</span>
                </button>
                <span className="font-mono-tabular text-[11px] font-semibold text-[#94A3B8]">
                  Min 10 Ksh · Max 50.00×
                </span>
              </div>
            </div>
          </section>

          <section
            aria-labelledby="lobby-games-heading"
            className="rounded-xl border border-[#D6DEE8] bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)] space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="h-4 w-1 rounded-xs bg-[#159E0D]"
                />
                <h2
                  id="lobby-games-heading"
                  className="font-display text-base font-bold text-[#0F172A]"
                >
                  Featured Instant Games
                </h2>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-[#64748B]">
                Min {MIN_DEMO_STAKE} Ksh · Server-Authoritative
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'All Games · 4' },
                  { id: 'crash', label: 'Ndege Mtaani · 50×' },
                  { id: 'wheel', label: 'Spin & Win · 10×' },
                  { id: 'lotto', label: 'Lucky Lotto · 10K' },
                  { id: 'football', label: 'Virtual Football · 60 sec' },
                ] as { id: 'all' | GameId; label: string }[]
              ).map((tab) => {
                const isActive = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap min-h-[34px] ${
                      isActive
                        ? 'bg-[#111821] text-white shadow-xs'
                        : 'bg-[#EEF1F5] text-[#374151] hover:bg-[#E2E7EE]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              className={`grid gap-4 ${
                visibleCards.length === 1
                  ? 'grid-cols-1'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {visibleCards.map((card) => {
                const accentLine =
                  card.id === 'crash'
                    ? 'bg-[#E11D48]'
                    : card.id === 'wheel'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#0284C7]';
                return (
                  <article
                    key={card.id}
                    className="group flex flex-col justify-between overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#159E0D] hover:shadow-[0_10px_22px_-8px_rgba(15,23,42,0.14)]"
                  >
                    <div>
                      <div className={`h-[3px] w-full ${accentLine}`} />
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#111827]">
                        <ResilientMediaFrame
                          src={card.image}
                          alt={card.alt}
                          fallbackLabel={card.title}
                          className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent"
                        />
                        <span className="absolute bottom-2.5 right-2.5 font-mono-tabular text-xs font-extrabold text-[#FDE047] drop-shadow">
                          {card.highlight}
                        </span>
                      </div>

                      <div className="p-3.5">
                        <h3 className="font-display text-base font-bold text-[#0F172A]">
                          {card.title}
                        </h3>
                        <p className="mt-0.5 font-mono-tabular text-[11px] font-semibold text-[#64748B]">
                          {card.meta}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-[#475569]">
                          {card.description}
                        </p>
                      </div>
                    </div>

                    <div className="px-3.5 pb-3.5">
                      <button
                        type="button"
                        onClick={() => onPlayGame(card.id)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#159E0D] px-3 py-2 text-xs font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors hover:bg-[#12850B] min-h-[40px]"
                      >
                        <span>Play {card.title}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <AdPlacement
            slot={adSlots.inlineBanner}
            label="Sponsored lobby banner"
            layout="banner"
            actionLabel="Explore games"
            onAction={() => onNavigate('games')}
          />

          {/* Compact Daily Missions & Streak Progress Widget */}
          <section
            aria-labelledby="lobby-missions-heading"
            className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-[#159E0D] via-[#FDE047] to-[#111821]" />
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2.5">
                <Trophy className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
                <h2
                  id="lobby-missions-heading"
                  className="font-display text-sm font-bold text-[#0F172A]"
                >
                  Daily Missions & Streak
                </h2>
                <span className="font-mono-tabular text-[11px] font-bold text-[#159E0D]">
                  {missions.loginStreak}d Streak
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('missions')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#159E0D] hover:underline"
              >
                <span>All {missions.missions.length} Missions</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="divide-y divide-[#EDF0F4]">
              {missions.missions
                .filter((m) =>
                  m.id === 'daily_checkin' ||
                  m.id === 'play_crash_5' ||
                  m.id === 'streak_3_days'
                )
                .map((m) => {
                  const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
                  return (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-[#0F172A] truncate">
                            {m.title}
                          </p>
                          <span className="font-mono-tabular text-[11px] font-bold text-[#159E0D] shrink-0">
                            +{m.reward} Ksh
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                            <div
                              className={`h-full transition-all duration-300 ${
                                m.claimed
                                  ? 'bg-[#64748B]'
                                  : m.completed
                                    ? 'bg-[#159E0D]'
                                    : 'bg-[#F59E0B]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono-tabular text-[11px] font-semibold text-[#64748B] shrink-0">
                            {m.progress}/{m.target}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {m.claimed ? (
                          <span className="font-mono-tabular text-[11px] font-bold text-[#64748B]">
                            Claimed
                          </span>
                        ) : m.canClaim ? (
                          <button
                            type="button"
                            disabled={claimingMissionId === m.id}
                            onClick={async () => {
                              setClaimingMissionId(m.id);
                              try {
                                await onClaimMission(m.id);
                              } finally {
                                setClaimingMissionId(null);
                              }
                            }}
                            className="rounded-lg bg-[#159E0D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#12850B] disabled:opacity-50 min-h-[34px]"
                          >
                            {claimingMissionId === m.id ? 'Claiming...' : `Claim +${m.reward}`}
                          </button>
                        ) : m.targetGame ? (
                          <button
                            type="button"
                            onClick={() => onPlayGame(m.targetGame!)}
                            className="rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-1.5 text-xs font-bold text-[#0F172A] hover:border-[#159E0D] min-h-[34px]"
                          >
                            Play
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onNavigate('missions')}
                            className="rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#475569] hover:border-[#159E0D] min-h-[34px]"
                          >
                            Details
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>

          <div className="flex items-center gap-2 overflow-x-auto rounded-xl border border-[#E2E7EE] bg-white px-4 py-3 shadow-xs">
            <button
              type="button"
              onClick={() => onPlayGame('crash')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F1F3F6] px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#E2E7EE] whitespace-nowrap shrink-0"
            >
              <Plane className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>Ndege Mtaani</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayGame('wheel')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F1F3F6] px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#E2E7EE] whitespace-nowrap shrink-0"
            >
              <Disc className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
              <span>Spin Wheel</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayGame('lotto')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F1F3F6] px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#E2E7EE] whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
              <span>Lucky Lotto</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F1F3F6] px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#E2E7EE] whitespace-nowrap shrink-0"
            >
              <History className="h-3.5 w-3.5 text-[#4B5563]" aria-hidden="true" />
              <span>Session Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F1F3F6] px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#E2E7EE] whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>Admin Console</span>
            </button>
          </div>
        </div>

        {/* Right Rail: OdiBets-Style Play Slip + Simulated Ksh Top-Up & Withdrawal */}
        <aside
          aria-label="Demo wallet, simulated cashier, and recent slip"
          className="lg:col-span-3 space-y-5"
        >
          <div className="overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_20px_-6px_rgba(15,23,42,0.07)]">
            <div className="flex items-center justify-between bg-[#159E0D] px-4 py-2.5 text-white">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md bg-[#0E7608] px-1.5 font-mono-tabular text-xs font-extrabold text-[#FDE047] ring-1 ring-white/20">
                  {roundsPlayed}
                </span>
                <h2 className="font-display text-sm font-bold tracking-tight">
                  Demo Play Slip
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('activity')}
                className="text-xs font-semibold text-white/95 hover:text-white hover:underline whitespace-nowrap"
              >
                My History
              </button>
            </div>

            <div className="grid grid-cols-2 bg-[#0E7608] px-2 pt-2 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSlipTab('wallet')}
                className={`rounded-t-lg py-2 transition-colors ${
                  slipTab === 'wallet'
                    ? 'bg-white text-[#111827]'
                    : 'text-white/85 hover:text-white'
                }`}
              >
                Demo Wallet
              </button>
              <button
                type="button"
                onClick={() => setSlipTab('recent')}
                className={`rounded-t-lg py-2 transition-colors ${
                  slipTab === 'recent'
                    ? 'bg-white text-[#111827]'
                    : 'text-white/85 hover:text-white'
                }`}
              >
                Recent ({slipRecent.length})
              </button>
            </div>

            <div className="p-4 space-y-4">
              {slipTab === 'wallet' ? (
                <>
                  <div className="border-b border-dashed border-[#CBD5E1] pb-3.5">
                    <p className="text-[11px] font-semibold tracking-wide text-[#64748B] uppercase">
                      Available Demo Balance
                    </p>
                    <p className="mt-1 font-mono-tabular text-[26px] leading-tight font-extrabold text-[#0F172A]">
                      {balance.toLocaleString()}{' '}
                      <span className="text-xs font-bold text-[#159E0D]">
                        Ksh
                      </span>
                    </p>
                  </div>

                  {/* M-Pesa Express Cashier */}
                  <div className="rounded-lg border border-[#E2E7EE] bg-[#FAFBFD] p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                      <MpesaMark
                        tone="light"
                        size="compact"
                        tagLabel={
                          mpesaStatus.stkConfigured
                            ? mpesaStatus.environment.toUpperCase()
                            : 'TEST MODE'
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCashier(
                            cashierMode === 'topup' ? 'deposit' : 'withdraw'
                          )
                        }
                        className="text-[11px] font-bold text-[#159E0D] hover:underline whitespace-nowrap"
                      >
                        {cashierMode === 'topup'
                          ? 'Open Deposit Modal'
                          : 'Open Withdraw Modal'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#EEF1F5] p-1 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          setCashierNotice(null);
                          setCashierMode('topup');
                        }}
                        className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 transition-colors ${
                          cashierMode === 'topup'
                            ? 'bg-white text-[#159E0D] shadow-xs'
                            : 'text-[#4B5563] hover:text-[#111827]'
                        }`}
                      >
                        <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{mpesaStatus.stkConfigured ? 'STK Deposit' : 'Top-Up'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashierNotice(null);
                          setCashierMode('withdraw');
                        }}
                        className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 transition-colors ${
                          cashierMode === 'withdraw'
                            ? 'bg-white text-[#159E0D] shadow-xs'
                            : 'text-[#4B5563] hover:text-[#111827]'
                        }`}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Withdraw</span>
                      </button>
                    </div>

                    <p className="text-[11px] leading-snug text-[#6B7280]">
                      {mpesaStatus.stkConfigured
                        ? `Daraja ${mpesaStatus.environment} connected — sends real M-Pesa STK prompt to handset.`
                        : 'Set MPESA_* Daraja secrets on server for live STK prompts, or use offline test credit.'}
                    </p>

                    {cashierMode === 'topup' ? (
                      <form onSubmit={handleTopUpSubmit} className="space-y-2.5">
                        <div>
                          <label
                            htmlFor="sim-topup-phone"
                            className="block text-[11px] font-semibold text-[#374151]"
                          >
                            Safaricom Number (07xx / 2547xx)
                          </label>
                          <input
                            id="sim-topup-phone"
                            type="tel"
                            value={phoneRefInput}
                            onChange={(e) => setPhoneRefInput(e.target.value)}
                            placeholder="0712345678"
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-white px-2.5 py-2 font-mono-tabular text-xs font-semibold text-[#111827]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="sim-topup-amount"
                            className="block text-[11px] font-semibold text-[#374151]"
                          >
                            Amount (Min{' '}
                            {mpesaStatus.stkConfigured
                              ? MIN_MPESA_DEPOSIT
                              : MIN_SIMULATED_TOPUP}{' '}
                            Ksh)
                          </label>
                          <input
                            id="sim-topup-amount"
                            type="number"
                            min={
                              mpesaStatus.stkConfigured
                                ? MIN_MPESA_DEPOSIT
                                : MIN_SIMULATED_TOPUP
                            }
                            max={150000}
                            step={1}
                            value={topUpInput}
                            onChange={(e) => setTopUpInput(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-white px-2.5 py-2 font-mono-tabular text-xs font-bold text-[#111827]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={cashierBusy}
                          className="w-full rounded-lg bg-[#159E0D] px-3 py-2 text-xs font-bold text-white hover:bg-[#12850B] disabled:opacity-50 min-h-[38px]"
                        >
                          {cashierBusy
                            ? 'Sending...'
                            : mpesaStatus.stkConfigured
                              ? 'Send M-Pesa STK Push'
                              : 'Add Offline Test Ksh'}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleWithdrawSubmit} className="space-y-2.5">
                        <div>
                          <label
                            htmlFor="sim-withdraw-ref"
                            className="block text-[11px] font-semibold text-[#374151]"
                          >
                            Safaricom M-Pesa Number
                          </label>
                          <input
                            id="sim-withdraw-ref"
                            type="tel"
                            value={phoneRefInput}
                            onChange={(e) => setPhoneRefInput(e.target.value)}
                            placeholder="0712345678"
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-white px-2.5 py-2 font-mono-tabular text-xs font-semibold text-[#111827]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="sim-withdraw-amount"
                            className="block text-[11px] font-semibold text-[#374151]"
                          >
                            Amount (Min {MIN_SIMULATED_WITHDRAWAL} Ksh)
                          </label>
                          <input
                            id="sim-withdraw-amount"
                            type="number"
                            min={MIN_SIMULATED_WITHDRAWAL}
                            step={1}
                            value={withdrawAmountInput}
                            onChange={(e) => setWithdrawAmountInput(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-white px-2.5 py-2 font-mono-tabular text-xs font-bold text-[#111827]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={cashierBusy || balance < MIN_SIMULATED_WITHDRAWAL}
                          className="w-full rounded-lg bg-[#373D47] px-3 py-2 text-xs font-bold text-white hover:bg-[#1F242D] disabled:opacity-50 min-h-[38px]"
                        >
                          {cashierBusy ? 'Submitting...' : 'Request M-Pesa Payout'}
                        </button>
                      </form>
                    )}

                    {cashierNotice && (
                      <p
                        className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold ${
                          cashierNotice.type === 'ok'
                            ? 'bg-[#DCFCE7] text-[#15803D]'
                            : 'bg-[#FEE2E2] text-[#B91C1C]'
                        }`}
                      >
                        {cashierNotice.text}
                      </p>
                    )}

                    {latestMpesaDeposits.length > 0 && (
                      <div className="border-t border-[#E2E7EE] pt-2 space-y-1">
                        <p className="text-[11px] font-semibold text-[#4B5563]">
                          Recent M-Pesa STK Deposits
                        </p>
                        {latestMpesaDeposits.map((dep) => (
                          <div
                            key={dep.id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-mono-tabular text-[#111827] truncate">
                              {dep.amount.toLocaleString()} Ksh
                              {dep.mpesaReceiptNumber ? ` · ${dep.mpesaReceiptNumber}` : ''}
                            </span>
                            <span
                              className={`font-mono-tabular font-bold shrink-0 ${
                                dep.status === 'PENDING'
                                  ? 'text-[#B45309]'
                                  : dep.status === 'COMPLETED'
                                    ? 'text-[#159E0D]'
                                    : 'text-[#DC2626]'
                              }`}
                            >
                              {dep.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {recentWithdrawals.length > 0 && (
                      <div className="border-t border-[#E2E7EE] pt-2 space-y-1">
                        <p className="text-[11px] font-semibold text-[#4B5563]">
                          Latest Payout Requests
                        </p>
                        {recentWithdrawals.map((w) => (
                          <div
                            key={w.id}
                            className="flex items-center justify-between text-[11px]"
                          >
                            <span className="font-mono-tabular text-[#111827]">
                              {w.amount.toLocaleString()} Ksh
                            </span>
                            <span
                              className={`font-mono-tabular font-bold ${
                                w.status === 'PENDING'
                                  ? 'text-[#B45309]'
                                  : w.status === 'APPROVED'
                                    ? 'text-[#159E0D]'
                                    : 'text-[#DC2626]'
                              }`}
                            >
                              {w.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onOpenResetModal}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#D1D8E2] bg-white px-3.5 py-2.5 text-xs font-bold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] min-h-[40px]"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
                    <span>Reset Ksh Wallet</span>
                  </button>

                  <div className="border-t border-[#EDF0F4] pt-3.5 space-y-2.5">
                    <label
                      htmlFor="quick-launch-select"
                      className="block text-xs font-semibold text-[#374151]"
                    >
                      Quick Demo Launcher
                    </label>
                    <select
                      id="quick-launch-select"
                      value={quickLaunchGame}
                      onChange={(e) => setQuickLaunchGame(e.target.value as GameId)}
                      className="w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#111827] focus:border-[#159E0D] focus:outline-none min-h-[40px]"
                    >
                      <option value="crash">Ndege Mtaani · Flight Multiplier</option>
                      <option value="wheel">Spin & Win · Prize Wheel</option>
                      <option value="lotto">Lucky Lotto · 5-of-30 Draw</option>
                      <option value="football">Virtual Football · 60-Second Match</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onPlayGame(quickLaunchGame)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#159E0D] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#12850B] min-h-[42px]"
                    >
                      <span>Launch Selected Game</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </>
              ) : (
                <div>
                  {slipRecent.length === 0 ? (
                    <div className="py-6 text-center space-y-2">
                      <p className="text-sm font-bold text-[#111827]">
                        No demo rounds yet
                      </p>
                      <p className="text-xs leading-relaxed text-[#6B7280]">
                        Select any instant game from the lobby to play from 10 Ksh.
                      </p>
                      <button
                        type="button"
                        onClick={() => onPlayGame('crash')}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#159E0D] px-4 py-2 text-xs font-bold text-white hover:bg-[#12850B]"
                      >
                        <span>Start with Ndege Mtaani</span>
                      </button>
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#EDF0F4] text-xs">
                      {slipRecent.map((item) => {
                        const isWin = item.outcome === 'WIN';
                        const isLoss = item.outcome === 'LOSS';
                        return (
                          <li
                            key={item.roundId}
                            className="flex items-center justify-between gap-2 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-[#111827] truncate">
                                {item.gameName}
                              </p>
                              <p className="text-[11px] text-[#6B7280] truncate">
                                {item.resultSummary}
                              </p>
                            </div>
                            <span
                              className={`font-mono-tabular font-bold whitespace-nowrap ${
                                isWin
                                  ? 'text-[#159E0D]'
                                  : isLoss
                                    ? 'text-[#DC2626]'
                                    : 'text-[#B45309]'
                              }`}
                            >
                              {item.netChange > 0 ? '+' : item.netChange < 0 ? '−' : ''}
                              {Math.abs(item.netChange).toLocaleString()}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>

          <AdPlacement
            slot={adSlots.rightRail}
            label="Right rail advert · 300×250"
            actionLabel="Spin Now"
            onAction={() => onPlayGame('wheel')}
          />
          <AdPlacement
            slot={adSlots.rightRailExtra}
            label="Right margin advert · 300×250"
          />
        </aside>
      </div>

      {/* Bottom Pre-Footer Dual Partner & Promo Advert Showcase */}
      <section aria-label="Partner and promo advert showcase" className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1 text-[11px] font-semibold tracking-[0.06em] text-[#64748B] uppercase">
          <span>Partner & Promo Showcase</span>
          <span>580×140 Dual Slots</span>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <AdPlacement
            slot={adSlots.housePromo}
            label="House flight promo · 580×140"
            tone="dark"
            layout="showcase"
            actionLabel="Fly Ndege Mtaani"
            onAction={() => onPlayGame('crash')}
          />
          <AdPlacement
            slot={adSlots.brandSlot}
            label="Kenyan brand partner · 580×140"
            layout="showcase"
            actionLabel="Open Admin Console"
            onAction={() => onNavigate('admin')}
          />
        </div>
      </section>
    </div>
  );
}

import { Plus, Wallet } from 'lucide-react';
import type { NavRoute } from '../types';
import type { CashierModalMode } from './CashierModal';

interface HeaderProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  balance: number;
  missionsReadyCount?: number;
  onOpenResetModal: () => void;
  onOpenCashier: (mode: CashierModalMode) => void;
}

const NAV_ITEMS: { id: NavRoute; label: string }[] = [
  { id: 'lobby', label: 'Lobby' },
  { id: 'games', label: 'Games' },
  { id: 'missions', label: 'Missions' },
  { id: 'activity', label: 'Activity' },
  { id: 'rules', label: 'Rules' },
  { id: 'responsible', label: 'Responsible Play' },
  { id: 'admin', label: 'Admin' },
];

export function Header({
  activeRoute,
  onNavigate,
  balance,
  missionsReadyCount = 0,
  onOpenResetModal,
  onOpenCashier,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b-[3px] border-[#159E0D] bg-[#0D131A] text-white shadow-md">
      <div className="mx-auto flex max-w-[1220px] items-center justify-between gap-4 px-5 py-3 sm:gap-8 sm:px-8 lg:px-10">
        {/* Zone 1: Clean unboxed Bet Mtaani brand logo */}
        <button
          type="button"
          onClick={() => onNavigate('lobby')}
          aria-label="Bet Mtaani Home"
          className="inline-flex items-center transition-opacity duration-150 hover:opacity-90 shrink-0"
        >
          <img
            src="/assets/aistudio/Bet_Mtaani_Crown_Kickoff_Logo_67fafed5.webp"
            alt="Bet Mtaani"
            className="h-11 w-auto sm:h-12 object-contain mix-blend-lighten"
          />
        </button>

        {/* Zone 2: Primary navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-semibold"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-1.5 tracking-tight whitespace-nowrap shrink-0 transition-colors duration-150 ${
                  isActive
                    ? 'text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'missions' && missionsReadyCount > 0 && (
                  <span className="ml-1.5 font-mono-tabular text-[11px] font-extrabold text-[#FDE047]">
                    ({missionsReadyCount})
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-[3px] bg-[#FDE047]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary actions — Deposit modal & Ksh wallet */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenCashier('deposit')}
            title="Open simulated M-Pesa deposit or withdrawal dialog"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#34D399]/30 bg-[#159E0D] px-3 py-2 text-xs sm:text-sm font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors duration-150 hover:bg-[#12850B] whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={onOpenResetModal}
            title="Ksh wallet balance (virtual credits only) — click to manage or reset"
            className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#161F2B] px-3 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:border-[#159E0D] hover:bg-[#1E293B] whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Wallet className="h-4 w-4 text-[#FDE047] shrink-0" aria-hidden="true" />
            <span className="font-mono-tabular font-bold text-white">
              {balance.toLocaleString()}
            </span>
            <span className="hidden sm:inline text-xs text-[#94A3B8]">Ksh</span>
          </button>
        </div>
      </div>
    </header>
  );
}

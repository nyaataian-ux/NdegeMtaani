import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  CircleDot,
  Plane,
  Plus,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import type { GameId } from '../types';
import { MIN_DEMO_STAKE } from '../wallet/demoWallet';

interface GameActionBarProps {
  activeGame: GameId;
  balance: number;
  stake: number;
  disabled?: boolean;
  onStakeChange: (stake: number) => void;
  onGameChange: (game: GameId) => void;
  onOpenDeposit?: () => void;
}

const STAKE_CHIPS = [10, 50, 100, 500, 1000, 5000];

const GAMES: { id: GameId; label: string; shortLabel: string; Icon: typeof Plane; badgeClass: string }[] = [
  { id: 'crash', label: 'Ndege Mtaani', shortLabel: 'Ndege', Icon: Plane, badgeClass: 'bg-[#E11D48]' },
  { id: 'wheel', label: 'Spin & Win', shortLabel: 'Wheel', Icon: RotateCw, badgeClass: 'bg-[#F59E0B]' },
  { id: 'lotto', label: 'Lucky Lotto', shortLabel: 'Lotto', Icon: Sparkles, badgeClass: 'bg-[#0284C7]' },
  { id: 'football', label: 'Virtual Football', shortLabel: 'Football', Icon: CircleDot, badgeClass: 'bg-[#166534]' },
];

export function GameActionBar({
  activeGame,
  balance,
  stake,
  disabled = false,
  onStakeChange,
  onGameChange,
  onOpenDeposit,
}: GameActionBarProps) {
  const [showGameSwitcher, setShowGameSwitcher] = useState(false);
  const gameSwitcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        showGameSwitcher &&
        gameSwitcherRef.current &&
        !gameSwitcherRef.current.contains(e.target as Node)
      ) {
        setShowGameSwitcher(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showGameSwitcher]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (!disabled) {
        if (e.key === '1') onGameChange('crash');
        else if (e.key === '2') onGameChange('wheel');
        else if (e.key === '3') onGameChange('lotto');
        else if (e.key === '4') onGameChange('football');
      }

      if ((activeGame === 'crash' || activeGame === 'wheel' || activeGame === 'football') && !disabled) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          const nextStake = Math.min(balance, Math.round((stake || MIN_DEMO_STAKE) * 1.5));
          if (nextStake >= MIN_DEMO_STAKE) onStakeChange(nextStake);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          const prevStake = Math.max(MIN_DEMO_STAKE, Math.round((stake || MIN_DEMO_STAKE) / 1.5));
          onStakeChange(prevStake);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeGame, balance, disabled, onGameChange, onStakeChange, stake]);

  const activeMeta = GAMES.find((g) => g.id === activeGame) ?? GAMES[0];
  const ActiveIcon = activeMeta.Icon;
  const supportsStakeSync =
    activeGame === 'crash' || activeGame === 'wheel' || activeGame === 'football';

  const handleStakeChipClick = (chipValue: number) => {
    if (disabled) return;
    const newStake = Math.min(chipValue, balance);
    if (newStake >= MIN_DEMO_STAKE) {
      onStakeChange(newStake);
    }
  };

  return (
    <div
      className="hidden md:block pointer-events-none fixed inset-x-0 bottom-3 z-30"
      role="region"
      aria-label="Quick game and stake dock"
    >
      <div className="mx-auto max-w-[920px] px-3 sm:px-6">
        {showGameSwitcher && (
          <div
            ref={gameSwitcherRef}
            role="menu"
            aria-label="Switch game"
            className="pointer-events-auto mb-2 w-60 overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-xl"
          >
            {GAMES.map(({ id, label, Icon, badgeClass }) => (
              <button
                key={id}
                type="button"
                role="menuitem"
                disabled={disabled && activeGame !== id}
                onClick={() => {
                  onGameChange(id);
                  setShowGameSwitcher(false);
                }}
                aria-current={activeGame === id ? 'true' : 'false'}
                className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-xs font-semibold transition-colors disabled:opacity-45 min-h-[44px] ${
                  activeGame === id
                    ? 'bg-[#F0FDF4] text-[#159E0D]'
                    : 'text-[#374151] hover:bg-[#F8FAFC]'
                }`}
              >
                <span
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-white ${badgeClass}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-[#D6DEE8] bg-white/95 px-2.5 py-2 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.16)] backdrop-blur-md">
          {/* Quick Game Switcher */}
          <button
            type="button"
            disabled={disabled}
            onClick={() => setShowGameSwitcher((prev) => !prev)}
            aria-haspopup="true"
            aria-expanded={showGameSwitcher}
            aria-label="Switch game"
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-bold text-[#0F172A] transition-colors hover:border-[#159E0D] disabled:opacity-50 min-h-[40px] whitespace-nowrap shrink-0"
          >
            <span
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-white ${activeMeta.badgeClass}`}
            >
              <ActiveIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="hidden sm:inline">{activeMeta.label}</span>
            <span className="sm:hidden">{activeMeta.shortLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#64748B] transition-transform ${
                showGameSwitcher ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {/* Quick Stake Chips (for Crash & Wheel) or Mode Info */}
          {supportsStakeSync ? (
            <div
              className="flex flex-1 items-center justify-start sm:justify-center gap-1.5 overflow-x-auto px-1"
              role="group"
              aria-label="Quick stake presets"
            >
              {STAKE_CHIPS.map((chip) => {
                const isSelected = stake === chip;
                const unavailable = chip > balance || chip < MIN_DEMO_STAKE;
                return (
                  <button
                    key={chip}
                    type="button"
                    disabled={disabled || unavailable}
                    onClick={() => handleStakeChipClick(chip)}
                    aria-pressed={isSelected}
                    className={`rounded-lg px-2.5 py-1.5 font-mono-tabular text-xs font-bold transition-colors min-h-[38px] whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#159E0D] text-white shadow-xs'
                        : unavailable
                          ? 'bg-[#F1F5F9] text-[#94A3B8] cursor-not-allowed'
                          : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0] hover:text-[#0F172A]'
                    } disabled:opacity-55`}
                  >
                    {chip >= 1000 ? `${chip / 1000}K` : chip}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={disabled || balance < MIN_DEMO_STAKE || stake === balance}
                onClick={() => onStakeChange(balance)}
                className="rounded-lg bg-[#0F172A]/5 px-2.5 py-1.5 text-xs font-bold text-[#0F172A] transition-colors hover:bg-[#0F172A]/10 disabled:opacity-40 min-h-[38px] whitespace-nowrap shrink-0"
              >
                Max
              </button>
            </div>
          ) : (
            <div className="flex-1 text-center text-xs font-medium text-[#64748B] truncate px-2">
              {activeGame === 'lotto'
                ? 'Pick 5 numbers (1–30) · Q: Quick Pick · Space: Draw'
                : 'Live 60-second virtual football matches'}
            </div>
          )}

          {/* Live Balance + Quick Deposit */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1.5 min-h-[38px]">
              <span className="font-mono-tabular text-xs font-extrabold text-[#0F172A]">
                {balance.toLocaleString()}
              </span>
              <span className="text-[11px] font-bold text-[#159E0D]">Ksh</span>
            </div>
            {onOpenDeposit && (
              <button
                type="button"
                onClick={onOpenDeposit}
                className="inline-flex items-center gap-1 rounded-lg bg-[#159E0D] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#12850B] min-h-[38px] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Top Up</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
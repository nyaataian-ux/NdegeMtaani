import { useEffect, useRef, useState } from 'react';
import { Plane, RotateCw, Sparkles, CircleDot, Gamepad2, ChevronUp, ChevronDown, Maximize2, Minimize2 } from 'lucide-react';
import type { GameId, NavRoute } from '../types';
import { MIN_DEMO_STAKE } from '../wallet/demoWallet';
import { useReducedMotion } from '../utils/useReducedMotion';

interface GameActionBarProps {
  activeGame: GameId;
  balance: number;
  stake: number;
  onStakeChange: (stake: number) => void;
  onGameChange: (game: GameId) => void;
  onPrimaryAction: () => void;
  primaryActionLabel: string;
  primaryActionDisabled: boolean;
  primaryActionIcon?: React.ReactNode;
  isSpinning?: boolean;
  pausedForBreak?: boolean;
  reducedMotionOverride?: boolean;
  onNavigate?: (route: NavRoute) => void;
}

const STAKE_CHIPS = [10, 50, 100, 500, 1000, 5000];

const GAMES: { id: GameId; label: string; icon: React.ReactNode; color: string }[] = [
  { id: 'crash', label: 'Ndege Mtaani', icon: <Plane className="h-5 w-5" />, color: 'bg-[#E11D48]' },
  { id: 'wheel', label: 'Spin & Win', icon: <RotateCw className="h-5 w-5" />, color: 'bg-[#F59E0B]' },
  { id: 'lotto', label: 'Lucky Lotto', icon: <Sparkles className="h-5 w-5" />, color: 'bg-[#0284C7]' },
  { id: 'football', label: 'Virtual Football', icon: <CircleDot className="h-5 w-5" />, color: 'bg-[#166534]' },
];

export function GameActionBar({
  activeGame,
  balance,
  stake,
  onStakeChange,
  onGameChange,
  onPrimaryAction,
  primaryActionLabel,
  primaryActionDisabled,
  primaryActionIcon,
  isSpinning,
  pausedForBreak,
  reducedMotionOverride,
  onNavigate,
}: GameActionBarProps) {
  const reducedMotion = useReducedMotion(reducedMotionOverride);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showGameSwitcher, setShowGameSwitcher] = useState(false);
  const gameSwitcherRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (showGameSwitcher && gameSwitcherRef.current && !gameSwitcherRef.current.contains(e.target as Node)) {
        setShowGameSwitcher(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showGameSwitcher]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;

      switch (e.key) {
        case '1':
          onGameChange('crash');
          break;
        case '2':
          onGameChange('wheel');
          break;
        case '3':
          onGameChange('lotto');
          break;
        case '4':
          onGameChange('football');
          break;
        case 's':
        case 'S':
        case ' ':
          e.preventDefault();
          if (!primaryActionDisabled) onPrimaryAction();
          break;
        case 'ArrowUp':
          e.preventDefault();
          const nextStake = Math.min(balance, Math.round((stake || MIN_DEMO_STAKE) * 1.5));
          onStakeChange(nextStake || MIN_DEMO_STAKE);
          break;
        case 'ArrowDown':
          e.preventDefault();
          const prevStake = Math.max(MIN_DEMO_STAKE, Math.round((stake || MIN_DEMO_STAKE) / 1.5));
          onStakeChange(prevStake);
          break;
        case 'q':
        case 'Q':
          if (activeGame === 'lotto' && onNavigate) onNavigate('rules');
          break;
        case 'c':
        case 'C':
          if (activeGame === 'lotto' && onNavigate) onNavigate('rules');
          break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeGame, balance, stake, onGameChange, onPrimaryAction, primaryActionDisabled, onNavigate]);

  const handleStakeChipClick = (chipValue: number) => {
    const newStake = Math.min(chipValue, balance);
    if (newStake >= MIN_DEMO_STAKE) {
      onStakeChange(newStake);
    }
  };

  const handleMaxStake = () => {
    onStakeChange(balance);
  };

  return (
    <>
      {/* Game Switcher Popover */}
      {showGameSwitcher && (
        <div
          className="fixed bottom-20 left-4 right-4 sm:left-auto sm:right-4 sm:w-56 z-50 animate-in fade-in-0 zoom-in-95"
          role="menu"
          aria-label="Switch game"
          ref={gameSwitcherRef}
        >
          <div className="rounded-xl border border-[#E2E7EE] bg-white shadow-lg overflow-hidden">
            {GAMES.map((game) => (
              <button
                key={game.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onGameChange(game.id);
                  setShowGameSwitcher(false);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                  activeGame === game.id
                    ? 'bg-[#F0FDF4] text-[#159E0D]'
                    : 'text-[#374151] hover:bg-[#F1F3F6]'
                }`}
                aria-current={activeGame === game.id ? 'true' : 'false'}
              >
                <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg text-white ${game.color}`}>
                  {game.icon}
                </span>
                <span className="font-semibold">{game.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Action Bar */}
      <div
        ref={barRef}
        className={`fixed bottom-0 left-0 right-0 z-40 transition-all duration-300 ${
          reducedMotion ? 'transition-none' : ''
        } ${isExpanded ? 'pb-0' : 'pb-0'}`}
        role="region"
        aria-label="Game actions"
      >
        <div className="mx-auto max-w-[1220px] px-4 sm:px-6 lg:px-8 pb-safe">
          {/* Compact Bar (always visible) */}
          <div
            className={`flex items-center justify-between gap-3 rounded-t-xl border border-[#E2E7EE] bg-white/95 backdrop-blur-sm shadow-[0_-4px_20px_rgba(15,23,42,0.08)] p-3 sm:p-4 ${
              isExpanded ? 'border-b border-[#E2E7EE] rounded-t-xl' : 'rounded-xl'
            }`}
          >
            {/* Game Switcher Trigger */}
            <button
              type="button"
              onClick={() => setShowGameSwitcher(!showGameSwitcher)}
              className={`relative flex items-center gap-2.5 rounded-lg px-3 py-2 transition-colors min-h-[44px] ${
                activeGame === 'crash' ? 'bg-[#E11D48]/10 text-[#E11D48]' :
                activeGame === 'wheel' ? 'bg-[#F59E0B]/10 text-[#F59E0B]' :
                activeGame === 'lotto' ? 'bg-[#0284C7]/10 text-[#0284C7]' :
                'bg-[#166534]/10 text-[#166534]'
              } hover:bg-opacity-20`}
              aria-haspopup="true"
              aria-expanded={showGameSwitcher}
              aria-label="Switch game"
            >
              <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${activeGame === 'crash' ? 'bg-[#E11D48]' : activeGame === 'wheel' ? 'bg-[#F59E0B]' : activeGame === 'lotto' ? 'bg-[#0284C7]' : 'bg-[#166534]'} text-white`}>
                {GAMES.find(g => g.id === activeGame)?.icon}
              </span>
              <span className="hidden sm:block font-semibold text-sm">{GAMES.find(g => g.id === activeGame)?.label}</span>
              <ChevronDown className={`h-4 w-4 transition-transform ${showGameSwitcher ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {/* Stake Quick Chips */}
            <div className="flex-1 flex items-center justify-center gap-1.5 overflow-x-auto px-2 pb-1" role="group" aria-label="Quick stake amounts">
              {STAKE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleStakeChipClick(chip)}
                  disabled={chip > balance || chip < MIN_DEMO_STAKE}
                  className={`flex-shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold transition-all min-h-[40px] min-w-[40px] ${
                    stake === chip
                      ? 'bg-[#159E0D] text-white shadow-xs'
                      : chip > balance
                        ? 'bg-[#F1F3F6] text-[#9CA3AF] cursor-not-allowed'
                        : 'bg-[#F8FAFC] text-[#374151] hover:bg-[#EEF1F5] hover:text-[#111827]'
                  }`}
                  aria-pressed={stake === chip}
                  aria-label={`${chip.toLocaleString()} Ksh`}
                >
                  {chip >= 1000 ? `${chip / 1000}K` : chip.toLocaleString()}
                </button>
              ))}
              <button
                type="button"
                onClick={handleMaxStake}
                disabled={balance < MIN_DEMO_STAKE || stake === balance}
                className="flex-shrink-0 rounded-lg bg-[#111821]/5 text-[#111827] px-3 py-1.5 text-xs font-bold transition-colors min-h-[40px] hover:bg-[#111821]/10 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                aria-label="Max stake"
              >
                Max
              </button>
            </div>

            {/* Balance & Expand Toggle */}
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-1.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] px-3 py-1.5 min-h-[40px]">
                <span className="text-[11px] font-medium text-[#159E0D]">Balance</span>
                <span className="font-mono-tabular font-bold text-[#111827]">{balance.toLocaleString()}</span>
                <span className="text-[11px] font-bold text-[#159E0D]">Ksh</span>
              </div>
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#F1F3F6] text-[#374151] hover:bg-[#E2E7EE] transition-colors"
                aria-expanded={isExpanded}
                aria-label={isExpanded ? 'Collapse action bar' : 'Expand action bar'}
              >
                {isExpanded ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {/* Expanded Section */}
          {isExpanded && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-200 border border-t-0 border-[#E2E7EE] bg-white/95 backdrop-blur-sm shadow-[0_4px_20px_rgba(15,23,42,0.08)] rounded-b-xl p-4">
              {/* Stake Input with +/- */}
              <div className="mb-4">
                <label htmlFor="actionbar-stake" className="block text-xs font-semibold text-[#374151] mb-1.5">
                  Stake (Ksh)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(MIN_DEMO_STAKE, Math.round((stake || MIN_DEMO_STAKE) / 1.5));
                      onStakeChange(next);
                    }}
                    disabled={stake <= MIN_DEMO_STAKE}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2E7EE] bg-white text-[#374151] hover:bg-[#F1F3F6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    aria-label="Decrease stake"
                  >
                    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="5" y1="12" x2="19" y2="12" /></svg>
                  </button>
                  <input
                    id="actionbar-stake"
                    type="number"
                    min={MIN_DEMO_STAKE}
                    max={balance}
                    step={1}
                    value={stake}
                    onChange={(e) => {
                      const val = Math.max(MIN_DEMO_STAKE, Math.min(balance, parseInt(e.target.value) || MIN_DEMO_STAKE));
                      onStakeChange(val);
                    }}
                    className="flex-1 rounded-lg border border-[#D1D8E2] bg-white px-4 py-2.5 font-mono-tabular text-base font-bold text-[#111827] text-center focus:border-[#159E0D] focus:outline-none focus:ring-2 focus:ring-[#159E0D]/20 min-h-[48px]"
                    inputMode="numeric"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(balance, Math.round((stake || MIN_DEMO_STAKE) * 1.5));
                      onStakeChange(next || MIN_DEMO_STAKE);
                    }}
                    disabled={stake >= balance}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2E7EE] bg-white text-[#374151] hover:bg-[#F1F3F6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    aria-label="Increase stake"
                  >
                    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                  </button>
                </div>
              </div>

              {/* Primary Action Button - Full Width */}
              <button
                type="button"
                onClick={onPrimaryAction}
                disabled={primaryActionDisabled || pausedForBreak}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-6 py-3.5 text-base font-bold transition-all min-h-[52px] ${
                  primaryActionDisabled || pausedForBreak
                    ? 'bg-[#9CA3AF] text-white/70 cursor-not-allowed'
                    : 'bg-[#159E0D] text-white hover:bg-[#12850B] active:scale-[0.98] shadow-sm'
                } ${isSpinning ? 'cursor-wait' : ''}`}
              >
                {primaryActionIcon && !isSpinning && <span className="flex-shrink-0">{primaryActionIcon}</span>}
                {isSpinning && (
                  <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle className="text-white/30" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                    <path className="text-white" d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                )}
                <span>{pausedForBreak ? 'Paused for Break' : primaryActionLabel}</span>
              </button>

              {/* Keyboard Hints */}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-[10px] text-[#6B7280]">
                <kbd className="inline-flex items-center gap-1 rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono">
                  <span>Space</span> / <span>S</span>
                </kbd>
                <span>Primary Action</span>
                <kbd className="inline-flex items-center gap-1 rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono">1-4</kbd>
                <span>Switch Game</span>
                <kbd className="inline-flex items-center gap-1 rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono">↑/↓</kbd>
                <span>Adjust Stake</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
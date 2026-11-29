import { CircleDot, Plane, RotateCw, Sparkles } from 'lucide-react';
import type { GameId } from '../types';

interface GameTabsProps {
  activeGame: GameId;
  onSelectGame: (game: GameId) => void;
  disabled?: boolean;
}

const GAME_TABS: {
  id: GameId;
  label: string;
  subtitle: string;
  Icon: typeof Plane;
}[] = [
  { id: 'crash', label: 'Ndege Mtaani', subtitle: 'Flight Multiplier', Icon: Plane },
  { id: 'wheel', label: 'Spin & Win', subtitle: 'Prize Wheel', Icon: RotateCw },
  { id: 'lotto', label: 'Lucky Lotto', subtitle: '5-of-30 Draw', Icon: Sparkles },
  { id: 'football', label: 'Virtual Football', subtitle: '60s Matches', Icon: CircleDot },
];

export function GameTabs({
  activeGame,
  onSelectGame,
  disabled = false,
}: GameTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Select demo game"
      className="inline-flex w-full sm:w-auto items-center gap-1 sm:gap-1.5 rounded-xl border border-[#D6DEE8] bg-white p-1 sm:p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-x-auto"
    >
      {GAME_TABS.map(({ id, label, subtitle, Icon }) => {
        const isActive = activeGame === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={disabled && !isActive}
            onClick={() => onSelectGame(id)}
            className={`flex flex-1 sm:flex-initial items-center justify-center sm:justify-start gap-1.5 sm:gap-2.5 rounded-lg px-2.5 sm:px-3.5 py-2 text-left transition-colors duration-150 whitespace-nowrap shrink-0 min-h-[44px] ${
              isActive
                ? 'bg-[#159E0D] text-white shadow-xs'
                : 'text-[#4B5563] hover:bg-[#F1F5F9] hover:text-[#111827]'
            } disabled:opacity-50`}
          >
            <Icon
              className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-[#159E0D]'}`}
              aria-hidden="true"
            />
            <span>
              <span className="block font-display text-xs sm:text-sm font-bold leading-tight">
                {label}
              </span>
              <span
                className={`hidden sm:block text-[11px] leading-tight mt-0.5 ${
                  isActive ? 'text-white/90 font-medium' : 'text-[#6B7280]'
                }`}
              >
                {subtitle}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

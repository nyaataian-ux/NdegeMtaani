import type { GameId } from '../types';

interface GameTabsProps {
  activeGame: GameId;
  onSelectGame: (game: GameId) => void;
  disabled?: boolean;
}

const GAME_TABS: { id: GameId; label: string; subtitle: string }[] = [
  { id: 'crash', label: 'Ndege Mtaani', subtitle: 'Flight Multiplier' },
  { id: 'wheel', label: 'Spin & Win', subtitle: 'Prize Wheel' },
  { id: 'lotto', label: 'Lucky Lotto', subtitle: '5-of-30 Draw' },
  { id: 'football', label: 'Virtual Football', subtitle: '60-Second Matches' },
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
      className="inline-flex w-full sm:w-auto items-center gap-1.5 rounded-xl border border-[#E2E7EE] bg-white p-1.5 shadow-xs overflow-x-auto"
    >
      {GAME_TABS.map((tab) => {
        const isActive = activeGame === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={disabled && !isActive}
            onClick={() => onSelectGame(tab.id)}
            className={`flex-1 sm:flex-initial rounded-lg px-4 py-2 text-left transition-colors duration-150 whitespace-nowrap shrink-0 min-h-[44px] ${
              isActive
                ? 'bg-[#159E0D] text-white shadow-xs'
                : 'text-[#4B5563] hover:bg-[#F1F3F6] hover:text-[#111827]'
            } disabled:opacity-50`}
          >
            <span className="block font-display text-sm font-bold leading-tight">
              {tab.label}
            </span>
            <span
              className={`block text-[11px] leading-tight mt-0.5 ${
                isActive ? 'text-white/90 font-medium' : 'text-[#6B7280]'
              }`}
            >
              {tab.subtitle}
            </span>
          </button>
        );
      })}
    </div>
  );
}

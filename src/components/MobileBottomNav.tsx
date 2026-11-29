import { Gamepad2, History, Home, Lock, Trophy } from 'lucide-react';
import type { NavRoute } from '../types';

interface MobileBottomNavProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  missionsReadyCount?: number;
}

const ITEMS: { id: NavRoute; label: string; Icon: typeof Home }[] = [
  { id: 'lobby', label: 'Lobby', Icon: Home },
  { id: 'games', label: 'Games', Icon: Gamepad2 },
  { id: 'missions', label: 'Missions', Icon: Trophy },
  { id: 'activity', label: 'Activity', Icon: History },
  { id: 'admin', label: 'Admin', Icon: Lock },
];

export function MobileBottomNav({
  activeRoute,
  onNavigate,
  missionsReadyCount = 0,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="fixed inset-x-0 bottom-0 z-40 flex md:hidden h-[56px] items-center justify-around border-t border-[#D6DEE8] bg-white/98 backdrop-blur-md px-1 shadow-[0_-4px_14px_rgba(15,23,42,0.08)]"
    >
      {ITEMS.map(({ id, label, Icon }) => {
        const isActive = activeRoute === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold transition-colors min-h-[48px] ${
              isActive ? 'text-[#159E0D]' : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute inset-x-4 top-0 h-[2.5px] rounded-b bg-[#159E0D]"
              />
            )}
            <span className="relative inline-flex items-center">
              <Icon className="h-4 w-4" aria-hidden="true" />
              {id === 'missions' && missionsReadyCount > 0 && (
                <span className="ml-1 font-mono-tabular text-[10px] font-extrabold text-[#D97706]">
                  {missionsReadyCount}
                </span>
              )}
            </span>
            <span className="whitespace-nowrap">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

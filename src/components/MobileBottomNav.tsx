import { Gamepad2, History, Home, Lock, Trophy } from 'lucide-react';
import type { NavRoute } from '../types';

interface MobileBottomNavProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
}

const ITEMS: { id: NavRoute; label: string; Icon: typeof Home }[] = [
  { id: 'lobby', label: 'Lobby', Icon: Home },
  { id: 'games', label: 'Games', Icon: Gamepad2 },
  { id: 'missions', label: 'Missions', Icon: Trophy },
  { id: 'activity', label: 'Activity', Icon: History },
  { id: 'admin', label: 'Admin', Icon: Lock },
];

export function MobileBottomNav({ activeRoute, onNavigate }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="fixed inset-x-0 bottom-0 z-30 flex md:hidden items-center justify-around border-t border-[#E2E7EE] bg-white/98 backdrop-blur-md px-1 py-1 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]"
    >
      {ITEMS.map(({ id, label, Icon }) => {
        const isActive = activeRoute === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-current={isActive ? 'page' : undefined}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold transition-colors min-h-[44px] ${
              isActive ? 'text-[#159E0D]' : 'text-[#4B5563]'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span className="whitespace-nowrap">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

import type { NavRoute } from '../types';

interface FooterProps {
  onNavigate: (route: NavRoute) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="mt-16 border-t-2 border-[#159E0D] bg-[#0D131A] pb-24 pt-9 text-xs text-[#94A3B8] md:pb-10">
      <div className="mx-auto flex max-w-[1220px] flex-col gap-5 px-5 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
        <div className="flex items-center gap-4">
          <img
            src="/assets/aistudio/Bet_Mtaani_Crown_Kickoff_Logo_67fafed5.webp"
            alt="Bet Mtaani"
            className="h-10 w-auto object-contain mix-blend-lighten shrink-0"
          />
          <div className="space-y-0.5">
            <p className="font-display text-sm font-bold text-white">
              Bet Mtaani
            </p>
            <p className="text-[#94A3B8]">
              Nairobi Gaming Studio · Virtual Ksh prototype · No real-money
              wagering, live M-Pesa transfers, or cash prizes.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-5 text-[#CBD5E1]">
          <button
            type="button"
            onClick={() => onNavigate('missions')}
            className="font-medium hover:text-white transition-colors whitespace-nowrap"
          >
            Daily Missions
          </button>
          <button
            type="button"
            onClick={() => onNavigate('rules')}
            className="font-medium hover:text-white transition-colors whitespace-nowrap"
          >
            Game Rules
          </button>
          <button
            type="button"
            onClick={() => onNavigate('responsible')}
            className="font-medium hover:text-white transition-colors whitespace-nowrap"
          >
            Responsible Play
          </button>
          <button
            type="button"
            onClick={() => onNavigate('activity')}
            className="font-medium hover:text-white transition-colors whitespace-nowrap"
          >
            Activity & Ledger
          </button>
          <button
            type="button"
            onClick={() => onNavigate('config')}
            className="font-medium hover:text-white transition-colors whitespace-nowrap"
          >
            Demo Config
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className="font-semibold text-[#4ADE80] hover:text-white transition-colors whitespace-nowrap"
          >
            Admin Console
          </button>
        </div>
      </div>
    </footer>
  );
}

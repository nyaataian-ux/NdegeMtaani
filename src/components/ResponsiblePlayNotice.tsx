import { ShieldAlert } from 'lucide-react';
import type { NavRoute } from '../types';

interface ResponsiblePlayNoticeProps {
  compact?: boolean;
  onNavigate?: (route: NavRoute) => void;
}

export function ResponsiblePlayNotice({
  compact = false,
  onNavigate,
}: ResponsiblePlayNoticeProps) {
  return (
    <aside
      aria-label="Virtual-credit demonstration notice"
      className="rounded-lg border border-[#D6DEE8] bg-white/90 px-3.5 py-2 text-xs text-[#374151] shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start sm:items-center gap-2">
          <ShieldAlert
            className="mt-0.5 sm:mt-0 h-3.5 w-3.5 text-[#159E0D] shrink-0"
            aria-hidden="true"
          />
          <p className="leading-snug">
            <strong className="font-semibold text-[#111827]">
              Virtual Ksh mode.
            </strong>{' '}
            {compact
              ? 'Simulated credits only — no cash value or live payouts.'
              : 'All outcomes settle server-side using virtual Ksh with no cash value. Take regular breaks and reset anytime.'}
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('responsible')}
            className="text-left text-xs font-semibold text-[#159E0D] underline-offset-4 hover:underline whitespace-nowrap shrink-0 sm:text-right"
          >
            Session Controls &amp; Safety
          </button>
        )}
      </div>
    </aside>
  );
}

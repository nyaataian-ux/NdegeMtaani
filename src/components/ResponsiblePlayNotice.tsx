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
      className="rounded-xl border border-[#D6DEE8] bg-white px-4 py-2.5 text-xs sm:text-sm text-[#374151] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 text-[#159E0D] shrink-0"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            <strong className="font-semibold text-[#111827]">
              Virtual Ksh only — simulated mode.
            </strong>{' '}
            {compact
              ? 'Virtual Ksh has no cash value. No real-money wagering, live M-Pesa transfers, or cash payouts.'
              : 'All outcomes are settled server-side using virtual Ksh with no cash value. Take regular breaks and reset your wallet balance anytime.'}
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('responsible')}
            className="text-left text-xs font-semibold text-[#159E0D] underline-offset-4 hover:underline whitespace-nowrap shrink-0 sm:text-right"
          >
            Session Controls & Safety
          </button>
        )}
      </div>
    </aside>
  );
}

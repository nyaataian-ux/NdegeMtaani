import { CheckCircle2, Info, XCircle } from 'lucide-react';
import type { RoundOutcome } from '../types';

interface ResultMessageProps {
  outcome: RoundOutcome | null;
  headline: string;
  detail: string;
  netChange?: number;
  error?: string | null;
}

export function ResultMessage({
  outcome,
  headline,
  detail,
  netChange,
  error,
}: ResultMessageProps) {
  if (error) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#111827]"
      >
        <div className="flex items-start gap-2.5">
          <XCircle className="mt-0.5 h-4 w-4 text-[#DC2626] shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold text-[#DC2626]">Action blocked</p>
            <p className="mt-0.5 text-[#374151]">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!outcome) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] px-4 py-3 text-sm text-[#4B5563]"
      >
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 text-[#159E0D] shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold text-[#111827]">{headline}</p>
            <p className="mt-0.5">{detail}</p>
          </div>
        </div>
      </div>
    );
  }

  const isWin = outcome === 'WIN';
  const isLoss = outcome === 'LOSS';

  const borderClass = isWin
    ? 'border-[#BBF7D0] bg-[#F0FDF4]'
    : isLoss
      ? 'border-[#FECACA] bg-[#FEF2F2]'
      : 'border-[#FDE68A] bg-[#FFFBEB]';

  const labelText = isWin ? 'WIN' : isLoss ? 'LOSS' : 'BREAK EVEN';
  const labelColor = isWin
    ? 'text-[#159E0D]'
    : isLoss
      ? 'text-[#DC2626]'
      : 'text-[#B45309]';

  const formattedDelta =
    typeof netChange === 'number'
      ? netChange > 0
        ? `+${netChange.toLocaleString()} credits`
        : netChange < 0
          ? `−${Math.abs(netChange).toLocaleString()} credits`
          : '0 credits'
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-lg border px-4 py-3 text-sm ${borderClass}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {isLoss ? (
            <XCircle className="mt-0.5 h-4 w-4 text-[#DC2626] shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${labelColor}`} aria-hidden="true" />
          )}
          <div>
            <p className="font-semibold text-[#111827]">
              <span className={`mr-2 font-mono-tabular text-xs font-bold ${labelColor}`}>
                {labelText}
              </span>
              {headline}
            </p>
            <p className="mt-0.5 text-[#4B5563]">{detail}</p>
          </div>
        </div>
        {formattedDelta && (
          <span className={`font-mono-tabular text-sm font-bold whitespace-nowrap shrink-0 ${labelColor}`}>
            {formattedDelta}
          </span>
        )}
      </div>
    </div>
  );
}

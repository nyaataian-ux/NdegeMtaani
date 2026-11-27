import { useEffect } from 'react';
import { ArrowDownLeft, ArrowUpRight, RotateCcw, X } from 'lucide-react';
import type { CashierModalMode } from './CashierModal';
import { MpesaMark } from './MpesaMark';

interface ResetConfirmModalProps {
  isOpen: boolean;
  currentBalance: number;
  initialBalance: number;
  activityCount: number;
  onConfirm: () => void;
  onCancel: () => void;
  onOpenCashier: (mode: CashierModalMode) => void;
}

export function ResetConfirmModal({
  isOpen,
  currentBalance,
  initialBalance,
  activityCount,
  onConfirm,
  onCancel,
  onOpenCashier,
}: ResetConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090E14]/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-[#D6DEE8] bg-white shadow-2xl">
        <div aria-hidden="true" className="h-[3px] w-full bg-[#159E0D]" />
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id="reset-modal-title" className="font-display text-lg font-bold text-[#111827]">
              Demo Wallet & Reset
            </h2>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close dialog"
              className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F1F3F6] hover:text-[#111827]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-[#4B5563]">
            Your current balance is{' '}
            <span className="font-mono-tabular font-bold text-[#D97706]">
              {currentBalance.toLocaleString()} Ksh
            </span>{' '}
            across{' '}
            <span className="font-mono-tabular font-bold text-[#111827]">
              {activityCount}
            </span>{' '}
            recorded demo {activityCount === 1 ? 'round' : 'rounds'}.
          </p>

          <div className="mt-3 rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <MpesaMark tone="light" size="compact" showDemoTag />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onCancel();
                    onOpenCashier('deposit');
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#BBF7D0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#159E0D] hover:bg-[#F0FDF4]"
                >
                  <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
                  <span>Deposit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCancel();
                    onOpenCashier('withdraw');
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#334155] hover:bg-[#F1F5F9]"
                >
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  <span>Withdraw</span>
                </button>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[#4B5563]">
              Virtual Ksh only. Simulated balances are non-transferable, have no
              monetary value, and cannot be withdrawn as real cash via M-Pesa.
            </p>
          </div>

          <p className="mt-3 text-sm text-[#4B5563]">
            Resetting restores your balance to{' '}
            <span className="font-mono-tabular font-semibold text-[#111827]">
              {initialBalance.toLocaleString()} Ksh
            </span>{' '}
            and clears your session activity history.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-[#D1D8E2] bg-white px-4 py-2.5 text-sm font-semibold text-[#374151] transition-colors hover:bg-[#F1F3F6] min-h-[44px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="inline-flex items-center gap-2 rounded-lg bg-[#159E0D] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#12850B] min-h-[44px]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset Ksh</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

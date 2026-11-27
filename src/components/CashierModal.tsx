import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  MIN_SIMULATED_TOPUP,
  MIN_SIMULATED_WITHDRAWAL,
} from '../wallet/demoWallet';
import { MpesaMark } from './MpesaMark';

export type CashierModalMode = 'deposit' | 'withdraw';

interface CashierModalProps {
  isOpen: boolean;
  mode: CashierModalMode;
  balance: number;
  onChangeMode: (mode: CashierModalMode) => void;
  onSimulatedTopUp: (
    amount: number,
    phoneRef?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRequestWithdrawal: (
    amount: number,
    accountRef: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const DEPOSIT_PRESETS = [50, 100, 500, 1000];
const WITHDRAW_PRESETS = [100, 250, 500, 1000];

export function CashierModal({
  isOpen,
  mode,
  balance,
  onChangeMode,
  onSimulatedTopUp,
  onRequestWithdrawal,
  onClose,
}: CashierModalProps) {
  const [phoneRef, setPhoneRef] = useState('0712345678');
  const [depositAmount, setDepositAmount] = useState('500');
  const [withdrawAmount, setWithdrawAmount] = useState('200');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDepositSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      const amount = Number(depositAmount);
      const res = await onSimulatedTopUp(amount, phoneRef.trim() || undefined);
      if (!res.ok) {
        setNotice({ type: 'error', text: res.error ?? 'Simulated deposit failed.' });
      } else {
        setNotice({
          type: 'ok',
          text: `Credited +${amount.toLocaleString()} Ksh via simulated M-Pesa prompt.`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      const amount = Number(withdrawAmount);
      const res = await onRequestWithdrawal(amount, phoneRef);
      if (!res.ok) {
        setNotice({
          type: 'error',
          text: res.error ?? 'Simulated withdrawal request failed.',
        });
      } else {
        setNotice({
          type: 'ok',
          text: `Queued ${amount.toLocaleString()} Ksh payout to ${phoneRef.trim()} in Admin review.`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090E14]/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cashier-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-[#24303F] bg-white shadow-2xl">
        {/* Crisp Stadium-Obsidian Header with Unboxed M-Pesa Mark */}
        <div className="border-t-[3px] border-[#159E0D] bg-[#0D131A] px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <MpesaMark tone="dark" size="standard" showDemoTag />
              <h2
                id="cashier-modal-title"
                className="font-display text-lg font-extrabold tracking-tight text-white"
              >
                {mode === 'deposit'
                  ? 'Deposit Ksh'
                  : 'Withdraw Ksh'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cashier dialog"
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg bg-[#161F2B] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                onChangeMode('deposit');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 transition-colors ${
                mode === 'deposit'
                  ? 'bg-[#159E0D] text-white shadow-xs'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Deposit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                onChangeMode('withdraw');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 transition-colors ${
                mode === 'withdraw'
                  ? 'bg-[#159E0D] text-white shadow-xs'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Withdraw</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Subtle Transaction Route Strip */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[11px] font-semibold text-[#334155]">
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>{mode === 'deposit' ? 'Mobile Ref' : 'Demo Wallet'}</span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            <MpesaMark tone="light" size="compact" />
            <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            <span>{mode === 'deposit' ? 'Demo Wallet' : 'Payout Queue'}</span>
          </div>

          <div className="flex items-center justify-between border-b border-dashed border-[#CBD5E1] pb-3 text-xs">
            <span className="font-medium text-[#64748B]">Available Balance</span>
            <span className="font-mono-tabular text-base font-extrabold text-[#0F172A]">
              {balance.toLocaleString()}{' '}
              <span className="text-xs font-bold text-[#159E0D]">Ksh</span>
            </span>
          </div>

          {mode === 'deposit' ? (
            <form onSubmit={handleDepositSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="modal-deposit-phone"
                  className="block text-xs font-semibold text-[#1E293B]"
                >
                  Safaricom / Mobile Reference (Demo)
                </label>
                <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-white focus-within:border-[#159E0D]">
                  <span className="border-r border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 font-mono-tabular text-xs font-bold text-[#475569]">
                    +254
                  </span>
                  <input
                    id="modal-deposit-phone"
                    type="text"
                    value={phoneRef}
                    onChange={(e) => setPhoneRef(e.target.value)}
                    placeholder="0712345678"
                    className="w-full px-3 py-2.5 font-mono-tabular text-sm font-semibold text-[#0F172A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="modal-deposit-amount"
                    className="block text-xs font-semibold text-[#1E293B]"
                  >
                    Deposit Amount (Ksh)
                  </label>
                  <span className="font-mono-tabular text-[11px] text-[#64748B]">
                    Min {MIN_SIMULATED_TOPUP} Ksh
                  </span>
                </div>
                <input
                  id="modal-deposit-amount"
                  type="number"
                  min={MIN_SIMULATED_TOPUP}
                  max={100000}
                  step={1}
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 font-mono-tabular text-base font-extrabold text-[#0F172A] focus:border-[#159E0D] focus:outline-none"
                />
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {DEPOSIT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDepositAmount(String(preset))}
                      className={`rounded-md border py-1.5 font-mono-tabular text-xs font-bold transition-colors ${
                        Number(depositAmount) === preset
                          ? 'border-[#159E0D] bg-[#F0FDF4] text-[#159E0D]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:border-[#CBD5E1]'
                      }`}
                    >
                      +{preset}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#159E0D] px-4 py-3 text-sm font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors hover:bg-[#12850B] disabled:opacity-50 min-h-[44px]"
              >
                <span>
                  {busy
                    ? 'Processing Simulated Top-Up...'
                    : `Deposit ${Number(depositAmount || 0).toLocaleString()} Ksh`}
                </span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="modal-withdraw-phone"
                  className="block text-xs font-semibold text-[#1E293B]"
                >
                  Destination Mobile Reference (Demo)
                </label>
                <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-white focus-within:border-[#159E0D]">
                  <span className="border-r border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 font-mono-tabular text-xs font-bold text-[#475569]">
                    +254
                  </span>
                  <input
                    id="modal-withdraw-phone"
                    type="text"
                    value={phoneRef}
                    onChange={(e) => setPhoneRef(e.target.value)}
                    placeholder="0712345678"
                    className="w-full px-3 py-2.5 font-mono-tabular text-sm font-semibold text-[#0F172A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="modal-withdraw-amount"
                    className="block text-xs font-semibold text-[#1E293B]"
                  >
                    Withdrawal Amount (Ksh)
                  </label>
                  <span className="font-mono-tabular text-[11px] text-[#64748B]">
                    Min {MIN_SIMULATED_WITHDRAWAL} Ksh
                  </span>
                </div>
                <input
                  id="modal-withdraw-amount"
                  type="number"
                  min={MIN_SIMULATED_WITHDRAWAL}
                  step={1}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 font-mono-tabular text-base font-extrabold text-[#0F172A] focus:border-[#159E0D] focus:outline-none"
                />
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {WITHDRAW_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWithdrawAmount(String(preset))}
                      className={`rounded-md border py-1.5 font-mono-tabular text-xs font-bold transition-colors ${
                        Number(withdrawAmount) === preset
                          ? 'border-[#159E0D] bg-[#F0FDF4] text-[#159E0D]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:border-[#CBD5E1]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || balance < MIN_SIMULATED_WITHDRAWAL}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#111821] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#1E293B] disabled:opacity-50 min-h-[44px]"
              >
                <span>
                  {busy
                    ? 'Submitting Payout Request...'
                    : `Request ${Number(withdrawAmount || 0).toLocaleString()} Ksh`}
                </span>
              </button>
            </form>
          )}

          {notice && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold ${
                notice.type === 'ok'
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
              }`}
            >
              {notice.type === 'ok' && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[#64748B]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-[#159E0D] shrink-0" aria-hidden="true" />
            <span>
              Simulated Ksh transaction only — no live Safaricom M-Pesa
              charges or real cash payouts occur in this prototype.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

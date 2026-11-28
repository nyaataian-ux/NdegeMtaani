import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { MpesaDarajaStatus, MpesaDepositRecord } from '../types';
import {
  MAX_MPESA_DEPOSIT,
  MIN_MPESA_DEPOSIT,
  MIN_SIMULATED_TOPUP,
  MIN_SIMULATED_WITHDRAWAL,
} from '../wallet/demoWallet';
import { MpesaMark } from './MpesaMark';

export type CashierModalMode = 'deposit' | 'withdraw';

interface CashierModalProps {
  isOpen: boolean;
  mode: CashierModalMode;
  balance: number;
  mpesaStatus: MpesaDarajaStatus;
  mpesaDeposits: MpesaDepositRecord[];
  onChangeMode: (mode: CashierModalMode) => void;
  onMpesaStkDeposit: (
    amount: number,
    phone: string
  ) => Promise<{ ok: true; deposit: MpesaDepositRecord } | { ok: false; error: string }>;
  onPollMpesaDeposit: (
    checkoutRequestId: string
  ) => Promise<{ ok: true; deposit: MpesaDepositRecord } | { ok: false; error: string }>;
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

const DEPOSIT_PRESETS_SANDBOX = [1, 100, 500, 1000];
const DEPOSIT_PRESETS_PROD = [50, 100, 500, 1000];
const WITHDRAW_PRESETS = [100, 250, 500, 1000];

export function CashierModal({
  isOpen,
  mode,
  balance,
  mpesaStatus,
  mpesaDeposits,
  onChangeMode,
  onMpesaStkDeposit,
  onPollMpesaDeposit,
  onSimulatedTopUp,
  onRequestWithdrawal,
  onClose,
}: CashierModalProps) {
  const [phoneRef, setPhoneRef] = useState('');
  const [depositAmount, setDepositAmount] = useState('100');
  const [withdrawAmount, setWithdrawAmount] = useState('200');
  const [busy, setBusy] = useState(false);
  const [activeCheckoutId, setActiveCheckoutId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const depositPresets =
    mpesaStatus.environment === 'sandbox'
      ? DEPOSIT_PRESETS_SANDBOX
      : DEPOSIT_PRESETS_PROD;

  const validDeposits = mpesaDeposits.filter(
    (d): d is MpesaDepositRecord =>
      Boolean(d && typeof d.checkoutRequestId === 'string' && typeof d.status === 'string')
  );

  const pendingStk =
    (activeCheckoutId
      ? validDeposits.find((d) => d.checkoutRequestId === activeCheckoutId)
      : null) ??
    validDeposits.find((d) => d.status === 'PENDING') ??
    null;

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // Surface outcome notice whenever the tracked checkout request finishes
  useEffect(() => {
    if (!isOpen || !activeCheckoutId) return;
    const tracked = validDeposits.find((d) => d.checkoutRequestId === activeCheckoutId);
    if (!tracked || tracked.status === 'PENDING') return;

    if (tracked.status === 'COMPLETED') {
      setNotice({
        type: 'ok',
        text: `Confirmed +${tracked.amount.toLocaleString()} Ksh via M-Pesa${tracked.mpesaReceiptNumber ? ` (Receipt ${tracked.mpesaReceiptNumber})` : ''}.`,
      });
    } else {
      setNotice({
        type: 'error',
        text: tracked.resultDesc || 'M-Pesa STK prompt was cancelled or failed.',
      });
    }
  }, [isOpen, activeCheckoutId, validDeposits]);

  if (!isOpen) return null;

  const stkTag = mpesaStatus.stkConfigured
    ? mpesaStatus.environment === 'production'
      ? 'LIVE DARAJA'
      : 'DARAJA SANDBOX'
    : 'AWAITING KEYS';

  const handleLiveStkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      const amount = Number(depositAmount);
      const res = await onMpesaStkDeposit(amount, phoneRef.trim());
      if (!res.ok) {
        setNotice({ type: 'error', text: res.error });
      } else if (!res.deposit?.checkoutRequestId) {
        setNotice({
          type: 'error',
          text: 'M-Pesa STK Push response was missing transaction details. Please retry.',
        });
      } else {
        setActiveCheckoutId(res.deposit.checkoutRequestId);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleManualPoll = async (checkoutRequestId?: string) => {
    const targetId = checkoutRequestId ?? pendingStk?.checkoutRequestId;
    if (!targetId) return;
    setBusy(true);
    try {
      const res = await onPollMpesaDeposit(targetId);
      if (res.ok && res.deposit?.checkoutRequestId) {
        setActiveCheckoutId(res.deposit.checkoutRequestId);
        if (res.deposit.status === 'COMPLETED') {
          setNotice({
            type: 'ok',
            text: `Confirmed +${res.deposit.amount.toLocaleString()} Ksh via M-Pesa${res.deposit.mpesaReceiptNumber ? ` (Receipt ${res.deposit.mpesaReceiptNumber})` : ''}.`,
          });
        } else if (res.deposit.status !== 'PENDING') {
          setNotice({
            type: 'error',
            text: res.deposit.resultDesc || 'M-Pesa transaction was not completed.',
          });
        }
      } else if (!res.ok) {
        setNotice({ type: 'error', text: res.error });
      } else {
        setNotice({ type: 'error', text: 'Could not read M-Pesa transaction status.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOfflineTestTopUp = async () => {
    setNotice(null);
    setBusy(true);
    try {
      const amount = Number(depositAmount);
      const res = await onSimulatedTopUp(amount, phoneRef.trim() || undefined);
      if (!res.ok) {
        setNotice({ type: 'error', text: res.error ?? 'Simulated test deposit failed.' });
      } else {
        setNotice({
          type: 'ok',
          text: `Credited +${amount.toLocaleString()} Ksh (local test credit — Daraja keys not yet set).`,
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
          text: res.error ?? 'Withdrawal request failed.',
        });
      } else {
        setNotice({
          type: 'ok',
          text: mpesaStatus.b2cConfigured
            ? `Queued ${amount.toLocaleString()} Ksh payout to ${phoneRef.trim()} for Admin B2C M-Pesa approval.`
            : `Queued ${amount.toLocaleString()} Ksh withdrawal request for Admin review.`,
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
              <MpesaMark tone="dark" size="standard" tagLabel={stkTag} />
              <h2
                id="cashier-modal-title"
                className="font-display text-lg font-extrabold tracking-tight text-white"
              >
                {mode === 'deposit' ? 'M-Pesa Express Deposit' : 'M-Pesa Withdrawal'}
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
          {/* Transaction Route Strip */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[11px] font-semibold text-[#334155]">
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
              <span>{mode === 'deposit' ? 'Safaricom SIM' : 'Bet Mtaani'}</span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            <MpesaMark tone="light" size="compact" />
            <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            <span>
              {mode === 'deposit'
                ? 'Wallet'
                : mpesaStatus.b2cConfigured
                  ? 'M-Pesa B2C'
                  : 'Admin Queue'}
            </span>
          </div>

          <div className="flex items-center justify-between border-b border-dashed border-[#CBD5E1] pb-3 text-xs">
            <span className="font-medium text-[#64748B]">Available Balance</span>
            <span className="font-mono-tabular text-base font-extrabold text-[#0F172A]">
              {balance.toLocaleString()}{' '}
              <span className="text-xs font-bold text-[#159E0D]">Ksh</span>
            </span>
          </div>

          {mode === 'deposit' ? (
            pendingStk && pendingStk.status === 'PENDING' ? (
              <div className="space-y-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-xs">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="h-5 w-5 animate-spin text-[#159E0D] shrink-0" />
                  <div>
                    <p className="font-bold text-[#14532D]">
                      STK Prompt Sent to {pendingStk.maskedPhone}
                    </p>
                    <p className="text-[11px] text-[#166534]">
                      Enter your M-Pesa PIN on your phone to authorize{' '}
                      <strong>{pendingStk.amount.toLocaleString()} Ksh</strong>.
                    </p>
                  </div>
                </div>
                <p className="font-mono-tabular text-[11px] text-[#166534] break-all">
                  Ref: {pendingStk.checkoutRequestId}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleManualPoll()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#159E0D] px-3 py-2 font-bold text-white hover:bg-[#12850B] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Check Confirmation</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCheckoutId(null)}
                    className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                  >
                    New Request
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleLiveStkSubmit} className="space-y-3.5">
                {!mpesaStatus.stkConfigured && (
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-[11px] leading-relaxed text-[#92400E]">
                    <strong>Daraja Credentials Needed:</strong> Add{' '}
                    <code className="font-mono-tabular">MPESA_CONSUMER_KEY</code>,{' '}
                    <code className="font-mono-tabular">MPESA_CONSUMER_SECRET</code>,{' '}
                    <code className="font-mono-tabular">MPESA_SHORTCODE</code>,{' '}
                    <code className="font-mono-tabular">MPESA_PASSKEY</code> &amp;{' '}
                    <code className="font-mono-tabular">MPESA_CALLBACK_SECRET</code> in server
                    Secrets to trigger live Safaricom STK prompts.
                  </div>
                )}

                <div>
                  <label
                    htmlFor="modal-deposit-phone"
                    className="block text-xs font-semibold text-[#1E293B]"
                  >
                    Safaricom M-Pesa Phone Number
                  </label>
                  <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-white focus-within:border-[#159E0D]">
                    <span className="border-r border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 font-mono-tabular text-xs font-bold text-[#475569]">
                      +254
                    </span>
                    <input
                      id="modal-deposit-phone"
                      type="tel"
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
                      Min {mpesaStatus.stkConfigured ? MIN_MPESA_DEPOSIT : MIN_SIMULATED_TOPUP} · Max {MAX_MPESA_DEPOSIT.toLocaleString()} Ksh
                    </span>
                  </div>
                  <input
                    id="modal-deposit-amount"
                    type="number"
                    min={mpesaStatus.stkConfigured ? MIN_MPESA_DEPOSIT : MIN_SIMULATED_TOPUP}
                    max={MAX_MPESA_DEPOSIT}
                    step={1}
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 font-mono-tabular text-base font-extrabold text-[#0F172A] focus:border-[#159E0D] focus:outline-none"
                  />
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {depositPresets.map((preset) => (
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
                      ? 'Sending STK Push...'
                      : `Pay ${Number(depositAmount || 0).toLocaleString()} Ksh via M-Pesa`}
                  </span>
                </button>

                {!mpesaStatus.stkConfigured && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOfflineTestTopUp()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2 text-xs font-bold text-[#334155] hover:bg-[#EEF1F5] disabled:opacity-50 min-h-[38px]"
                  >
                    <span>Add {Number(depositAmount || 0).toLocaleString()} Ksh (Offline Test Credit)</span>
                  </button>
                )}
              </form>
            )
          ) : (
            <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="modal-withdraw-phone"
                  className="block text-xs font-semibold text-[#1E293B]"
                >
                  Safaricom M-Pesa Number
                </label>
                <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-white focus-within:border-[#159E0D]">
                  <span className="border-r border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 font-mono-tabular text-xs font-bold text-[#475569]">
                    +254
                  </span>
                  <input
                    id="modal-withdraw-phone"
                    type="tel"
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
                    : `Withdraw ${Number(withdrawAmount || 0).toLocaleString()} Ksh`}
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

          {validDeposits.length > 0 && mode === 'deposit' && (
            <div className="border-t border-[#E2E8F0] pt-3 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                Recent M-Pesa Transactions
              </p>
              <div className="max-h-36 overflow-y-auto divide-y divide-[#EDF0F4] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                {validDeposits.slice(0, 5).map((dep) => (
                  <div
                    key={dep.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="font-mono-tabular font-bold text-[#0F172A]">
                        {dep.amount.toLocaleString()} Ksh · {dep.maskedPhone}
                      </p>
                      <p className="font-mono-tabular text-[10px] text-[#64748B] truncate">
                        {dep.mpesaReceiptNumber
                          ? `Receipt: ${dep.mpesaReceiptNumber}`
                          : dep.checkoutRequestId}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-mono-tabular text-[10px] font-bold ${
                          dep.status === 'COMPLETED'
                            ? 'text-[#159E0D]'
                            : dep.status === 'PENDING'
                              ? 'text-[#B45309]'
                              : 'text-[#DC2626]'
                        }`}
                      >
                        {dep.status}
                      </span>
                      {dep.status === 'PENDING' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleManualPoll(dep.checkoutRequestId)}
                          className="rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#334155] hover:border-[#159E0D]"
                        >
                          Check
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[#64748B]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-[#159E0D] shrink-0" aria-hidden="true" />
            <span>
              {mpesaStatus.stkConfigured
                ? `Connected to Safaricom Daraja (${mpesaStatus.environment}). Wallet credits strictly after authenticated Daraja confirmation.`
                : 'Daraja STK Push awaits server MPESA_* secrets; withdrawals are held in the Admin payout queue until approved.'}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

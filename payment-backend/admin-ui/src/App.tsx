import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Users,
  Webhook,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  AdminRole,
  AdminUserProfile,
  AuditLogRow,
  CallbackEventRow,
  DashboardStats,
  DepositRow,
  FinancialReport,
  getStoredToken,
  JournalEntryRow,
  PlayerRow,
  PlayerStatement,
  ReconciliationRow,
  setStoredToken,
  StaffUserRow,
  TrialBalance,
  UnmatchedPaymentRow,
  WithdrawalRow,
} from "./api";

type NavSection =
  | "overview"
  | "players"
  | "deposits"
  | "withdrawals"
  | "accounting"
  | "reconciliation"
  | "reports"
  | "governance";

function formatKes(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "KES 0.00";
  return `KES ${num.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function statusTextClass(status: string): string {
  const s = status.toUpperCase();
  if (["COMPLETED", "VERIFIED", "MATCHED", "ALLOCATED", "RESOLVED", "TRUE"].includes(s)) {
    return "text-emerald-700 font-semibold";
  }
  if (
    [
      "PENDING",
      "PENDING_APPROVAL",
      "PARTIALLY_APPROVED",
      "PROCESSING",
      "PENDING_INVESTIGATION",
      "APPROVED",
    ].includes(s)
  ) {
    return "text-amber-700 font-semibold";
  }
  return "text-rose-700 font-semibold";
}

function Modal({
  title,
  onClose,
  children,
  maxWidth = "max-w-xl",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className={`w-full ${maxWidth} rounded-lg border border-slate-200 bg-white shadow-xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[82vh] overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<AdminUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginForm, setLoginForm] = useState({ username: "", password: "", mfaCode: "" });
  const [loginError, setLoginError] = useState<string | null>(null);

  const [section, setSection] = useState<NavSection>("overview");
  const [globalSearch, setGlobalSearch] = useState("");
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Overview state
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [trialBalance, setTrialBalance] = useState<TrialBalance | null>(null);

  // Players state
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [kycFilter, setKycFilter] = useState("");
  const [statementData, setStatementData] = useState<PlayerStatement | null>(null);
  const [statementDates, setStatementDates] = useState({ from: "", to: "" });

  // Deposits & Unallocated
  const [depositTab, setDepositTab] = useState<"deposits" | "unallocated">("deposits");
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [depositStatusFilter, setDepositStatusFilter] = useState("");
  const [unmatched, setUnmatched] = useState<UnmatchedPaymentRow[]>([]);
  const [unmatchedStatusFilter, setUnmatchedStatusFilter] = useState("PENDING_INVESTIGATION");
  const [allocatingItem, setAllocatingItem] = useState<UnmatchedPaymentRow | null>(null);
  const [allocPlayerQuery, setAllocPlayerQuery] = useState("");
  const [allocPlayers, setAllocPlayers] = useState<PlayerRow[]>([]);
  const [allocPlayerId, setAllocPlayerId] = useState("");
  const [allocNote, setAllocNote] = useState("");

  // Withdrawals
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [withdrawalFilter, setWithdrawalFilter] = useState("");
  const [approveTarget, setApproveTarget] = useState<WithdrawalRow | null>(null);
  const [approveForm, setApproveForm] = useState({ note: "", autoDispatch: false });
  const [rejectTarget, setRejectTarget] = useState<WithdrawalRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Accounting
  const [journalEntries, setJournalEntries] = useState<JournalEntryRow[]>([]);
  const [reverseTarget, setReverseTarget] = useState<JournalEntryRow | null>(null);
  const [reverseReason, setReverseReason] = useState("");

  // Reconciliation
  const [reconRows, setReconRows] = useState<ReconciliationRow[]>([]);
  const [reconFilter, setReconFilter] = useState("");
  const [resolveTarget, setResolveTarget] = useState<ReconciliationRow | null>(null);
  const [resolveNote, setResolveNote] = useState("");

  // Reports
  const [reportPeriod, setReportPeriod] = useState<"daily" | "weekly" | "monthly">("daily");
  const [reportData, setReportData] = useState<FinancialReport | null>(null);

  // Governance: Callbacks, Audit Logs, Users, MFA
  const [govTab, setGovTab] = useState<"callbacks" | "audit" | "users">("callbacks");
  const [callbacks, setCallbacks] = useState<CallbackEventRow[]>([]);
  const [callbackTypeFilter, setCallbackTypeFilter] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [staffUsers, setStaffUsers] = useState<StaffUserRow[]>([]);
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: "",
    email: "",
    full_name: "",
    password: "",
    role: "PAYMENT_OPERATOR" as AdminRole,
  });

  // MFA Modal
  const [mfaModal, setMfaModal] = useState<{ secret: string; uri: string } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState("");

  const notifyError = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      setUser(null);
      return;
    }
    const message = err instanceof Error ? err.message : "Operation failed";
    setBannerError(message);
    setBannerSuccess(null);
  }, []);

  const notifySuccess = useCallback((msg: string) => {
    setBannerSuccess(msg);
    setBannerError(null);
  }, []);

  const refreshSection = useCallback(
    async (targetSection: NavSection = section) => {
      if (!user) return;
      setBusy(true);
      setBannerError(null);
      try {
        if (targetSection === "overview") {
          const [s, tb, u] = await Promise.all([
            api.getStats(),
            api.getTrialBalance(),
            api.listUnmatched("PENDING_INVESTIGATION"),
          ]);
          setStats(s);
          setTrialBalance(tb);
          setUnmatched(u);
        } else if (targetSection === "players") {
          setPlayers(await api.listPlayers(globalSearch, kycFilter));
        } else if (targetSection === "deposits") {
          const [deps, unm] = await Promise.all([
            api.listDeposits(depositStatusFilter),
            api.listUnmatched(unmatchedStatusFilter),
          ]);
          setDeposits(deps);
          setUnmatched(unm);
        } else if (targetSection === "withdrawals") {
          setWithdrawals(await api.listWithdrawals(withdrawalFilter));
        } else if (targetSection === "accounting") {
          const [tb, je] = await Promise.all([api.getTrialBalance(), api.listJournalEntries()]);
          setTrialBalance(tb);
          setJournalEntries(je);
        } else if (targetSection === "reconciliation") {
          setReconRows(await api.listReconciliation(reconFilter));
        } else if (targetSection === "reports") {
          setReportData(await api.getFinancialReport(reportPeriod));
        } else if (targetSection === "governance") {
          const [cb, logs] = await Promise.all([
            api.listCallbacks(callbackTypeFilter),
            api.listAuditLogs(auditActionFilter),
          ]);
          setCallbacks(cb);
          setAuditLogs(logs);
          if (user.role === "SUPER_ADMIN" || user.role === "AUDITOR") {
            setStaffUsers(await api.listUsers());
          }
        }
      } catch (err) {
        notifyError(err);
      } finally {
        setBusy(false);
      }
    },
    [
      auditActionFilter,
      callbackTypeFilter,
      depositStatusFilter,
      globalSearch,
      kycFilter,
      notifyError,
      reconFilter,
      reportPeriod,
      section,
      unmatchedStatusFilter,
      user,
      withdrawalFilter,
    ]
  );

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }
    api
      .getMe()
      .then((profile) => setUser(profile))
      .catch(() => setStoredToken(null))
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    if (user) {
      refreshSection(section);
    }
  }, [user, section, refreshSection]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setBusy(true);
    try {
      const res = await api.login(loginForm.username, loginForm.password, loginForm.mfaCode || undefined);
      setStoredToken(res.access_token);
      setUser({
        id: res.admin_id,
        username: res.username,
        full_name: res.full_name,
        role: res.role,
        mfa_enabled: res.mfa_enabled,
      });
      setLoginForm({ username: "", password: "", mfaCode: "" });
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setBannerError(null);
    setBannerSuccess(null);
  }

  async function openStatement(player: PlayerRow) {
    setBusy(true);
    try {
      const stmt = await api.getPlayerStatement(player.id, statementDates.from, statementDates.to);
      setStatementData(stmt);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function reloadStatement() {
    if (!statementData) return;
    setBusy(true);
    try {
      const stmt = await api.getPlayerStatement(
        statementData.player_id,
        statementDates.from,
        statementDates.to
      );
      setStatementData(stmt);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleKycChange(playerId: string, nextStatus: string) {
    setBusy(true);
    try {
      await api.updatePlayerKyc(playerId, nextStatus);
      notifySuccess(`Player KYC status updated to ${nextStatus}`);
      await refreshSection("players");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function openAllocateModal(item: UnmatchedPaymentRow) {
    setAllocatingItem(item);
    setAllocPlayerQuery(item.account_reference || item.phone_number);
    setAllocPlayerId("");
    setAllocNote("");
    try {
      const matches = await api.listPlayers(item.account_reference || item.phone_number);
      setAllocPlayers(matches);
      if (matches.length === 1) {
        setAllocPlayerId(matches[0].id);
      }
    } catch {
      setAllocPlayers([]);
    }
  }

  async function handleSearchAllocPlayers() {
    try {
      setAllocPlayers(await api.listPlayers(allocPlayerQuery));
    } catch (err) {
      notifyError(err);
    }
  }

  async function submitAllocate(e: React.FormEvent) {
    e.preventDefault();
    if (!allocatingItem || !allocPlayerId) return;
    setBusy(true);
    try {
      await api.allocateUnmatched(allocatingItem.id, allocPlayerId, allocNote);
      setAllocatingItem(null);
      notifySuccess("Unallocated payment credited and ledger posted.");
      await refreshSection("deposits");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitApprove(e: React.FormEvent) {
    e.preventDefault();
    if (!approveTarget) return;
    setBusy(true);
    try {
      const res = await api.approveWithdrawal(approveTarget.id, approveForm.note, approveForm.autoDispatch);
      setApproveTarget(null);
      setApproveForm({ note: "", autoDispatch: false });
      notifySuccess(`Withdrawal status updated to ${res.status}`);
      await refreshSection("withdrawals");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDispatchB2c(withdrawalId: string) {
    setBusy(true);
    try {
      const res = await api.dispatchWithdrawalB2c(withdrawalId);
      notifySuccess(`B2C payout initiated (${res.conversation_id}).`);
      await refreshSection("withdrawals");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleQueryTimeout(withdrawalId: string) {
    setBusy(true);
    try {
      await api.queryTimeoutWithdrawal(withdrawalId);
      notifySuccess("Daraja TransactionStatus query submitted.");
      await refreshSection("withdrawals");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      await api.rejectWithdrawal(rejectTarget.id, rejectReason);
      setRejectTarget(null);
      setRejectReason("");
      notifySuccess("Withdrawal rejected and reserved funds released.");
      await refreshSection("withdrawals");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitReverseJournal(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    setBusy(true);
    try {
      const res = await api.reverseJournalEntry(reverseTarget.id, reverseReason);
      setReverseTarget(null);
      setReverseReason("");
      notifySuccess(`Posted reversing journal entry ${res.reference}.`);
      await refreshSection("accounting");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunReconciliation() {
    setBusy(true);
    try {
      await api.runReconciliation();
      notifySuccess("Reconciliation pass completed.");
      await refreshSection("reconciliation");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitResolveRecon(e: React.FormEvent) {
    e.preventDefault();
    if (!resolveTarget) return;
    setBusy(true);
    try {
      await api.resolveReconciliation(resolveTarget.id, resolveNote);
      setResolveTarget(null);
      setResolveNote("");
      notifySuccess("Reconciliation record marked RESOLVED.");
      await refreshSection("reconciliation");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleStartMfa() {
    setBusy(true);
    try {
      const setup = await api.setupMfa();
      setMfaModal({ secret: setup.secret, uri: setup.provisioning_uri });
      setMfaVerifyCode("");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitEnableMfa(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.enableMfa(mfaVerifyCode);
      setMfaModal(null);
      setUser((prev) => (prev ? { ...prev, mfa_enabled: true } : prev));
      notifySuccess("TOTP MFA enabled for your account.");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await api.createUser(newUserForm);
      setShowCreateUser(false);
      setNewUserForm({
        username: "",
        email: "",
        full_name: "",
        password: "",
        role: "PAYMENT_OPERATOR",
      });
      notifySuccess(`Created staff user ${created.username} (${created.role}).`);
      await refreshSection("governance");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Verifying financial session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-7">
          <div className="mb-6 flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">Kenya Casino Financial Ledger</h1>
              <p className="text-xs text-slate-500">M-Pesa PayBill, Double-Entry GL & Reconciliation</p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Username</label>
              <input
                type="text"
                required
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                placeholder="finance_admin"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
              <input
                type="password"
                required
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                placeholder="Enter password"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Authenticator TOTP Code (if MFA enabled)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={loginForm.mfaCode}
                onChange={(e) => setLoginForm({ ...loginForm, mfaCode: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
                placeholder="6-digit code"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busy ? "Signing in..." : "Sign In to Treasury Console"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "players", label: "Players & Statements", icon: Users },
    { id: "deposits", label: "Deposits & PayBill", icon: ArrowDownLeft },
    { id: "withdrawals", label: "Withdrawals & B2C", icon: ArrowUpRight },
    { id: "accounting", label: "Accounting & GL", icon: BookOpen },
    { id: "reconciliation", label: "Reconciliation", icon: Scale },
    { id: "reports", label: "Financial Reports", icon: FileSpreadsheet },
    { id: "governance", label: "Callbacks & Audit", icon: Webhook },
  ];

  const sectionTitle = navItems.find((n) => n.id === section)?.label || "Overview";

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Left Navigation Sidebar */}
      <aside className="flex w-62 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-slate-900 text-white">
            <Scale className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-tight text-slate-900">FINANCE & LEDGER</div>
            <div className="text-[11px] text-slate-500">KES / Africa/Nairobi (EAT)</div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center gap-2.5 rounded px-3 py-2 text-left text-sm transition-colors ${
                  active
                    ? "bg-slate-900 font-semibold text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 text-xs">
          <div className="mb-2">
            <div className="font-semibold text-slate-900">{user.full_name}</div>
            <div className="font-mono text-[11px] text-slate-500">{user.role}</div>
          </div>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={handleStartMfa}
              className="flex items-center gap-1.5 rounded border border-slate-200 px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{user.mfa_enabled ? "Rotate TOTP MFA" : "Enable TOTP MFA"}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 rounded border border-slate-200 px-2.5 py-1.5 text-rose-700 hover:bg-rose-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top 3-Zone Header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-6">
          <h1 className="text-base font-semibold text-slate-900">{sectionTitle}</h1>

          <div className="flex items-center gap-3">
            {section === "players" && (
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && refreshSection("players")}
                  placeholder="Search CAS ref, MSISDN, username..."
                  className="w-64 rounded border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => refreshSection(section)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        <main className="flex-1 space-y-5 p-6">
          {bannerError && (
            <div className="flex items-center justify-between rounded border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
              <span>{bannerError}</span>
              <button type="button" onClick={() => setBannerError(null)} className="font-semibold">
                Dismiss
              </button>
            </div>
          )}
          {bannerSuccess && (
            <div className="flex items-center justify-between rounded border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
              <span>{bannerSuccess}</span>
              <button type="button" onClick={() => setBannerSuccess(null)} className="font-semibold">
                Dismiss
              </button>
            </div>
          )}

          {/* OVERVIEW */}
          {section === "overview" && stats && (
            <div className="space-y-5">
              {trialBalance && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
                    trialBalance.is_balanced
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-rose-200 bg-rose-50 text-rose-900"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {trialBalance.is_balanced ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-rose-700" />
                    )}
                    <span>
                      General Ledger Trial Balance:{" "}
                      {trialBalance.is_balanced ? "BALANCED (Debits == Credits)" : "OUT OF BALANCE"}
                    </span>
                  </div>
                  <div className="flex gap-5 font-mono tabular-nums">
                    <span>Total Debits: {formatKes(trialBalance.total_debits)}</span>
                    <span>Total Credits: {formatKes(trialBalance.total_credits)}</span>
                    <span>Difference: {formatKes(trialBalance.difference)}</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Total Player Wallets", value: formatKes(stats.total_wallet_balance), sub: `${stats.total_players} registered players` },
                  { label: "Reserved for Payouts", value: formatKes(stats.total_reserved_balance), sub: `${stats.pending_withdrawals} withdrawals in queue` },
                  { label: "Deposits (24h)", value: formatKes(stats.total_deposits_24h), sub: `${stats.pending_deposits} pending STK deposits` },
                  { label: "Withdrawals Paid (24h)", value: formatKes(stats.total_withdrawals_24h), sub: `Gaming Vol 24h: ${formatKes(stats.total_gaming_volume_24h)}` },
                ].map((card) => (
                  <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="text-xs font-medium text-slate-500">{card.label}</div>
                    <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {card.value}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{card.sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">Action Queues</h2>
                  </div>
                  <div className="divide-y divide-slate-100 text-sm">
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Unallocated PayBill Receipts</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDepositTab("unallocated");
                          setSection("deposits");
                        }}
                        className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                      >
                        {stats.unmatched_payments} pending review
                      </button>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Pending / Timeout Withdrawals</span>
                      <button
                        type="button"
                        onClick={() => setSection("withdrawals")}
                        className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                      >
                        {stats.pending_withdrawals} awaiting action
                      </button>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Open Reconciliation Discrepancies</span>
                      <button
                        type="button"
                        onClick={() => setSection("reconciliation")}
                        className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                      >
                        {stats.reconciliation_discrepancies} items flagged
                      </button>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Unallocated C2B Queue</h2>
                  {unmatched.length === 0 ? (
                    <p className="text-xs text-slate-500">All PayBill C2B payments are matched or allocated.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {unmatched.slice(0, 4).map((u) => (
                        <div key={u.id} className="flex items-center justify-between py-2">
                          <div>
                            <div className="font-mono font-semibold text-slate-900">
                              {u.mpesa_receipt_number} • {formatKes(u.amount)}
                            </div>
                            <div className="text-slate-500">
                              Ref: {u.account_reference || "NONE"} • MSISDN: {u.phone_number}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDepositTab("unallocated");
                              setSection("deposits");
                            }}
                            className="rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Investigate
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PLAYERS & STATEMENTS */}
          {section === "players" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={kycFilter}
                    onChange={(e) => setKycFilter(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">All KYC Statuses</option>
                    <option value="VERIFIED">VERIFIED</option>
                    <option value="PENDING">PENDING</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => refreshSection("players")}
                    className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Apply Filter
                  </button>
                </div>
                <div className="text-xs text-slate-500">{players.length} players shown</div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">PayBill Ref</th>
                      <th className="px-4 py-2.5 font-semibold">Player</th>
                      <th className="px-4 py-2.5 font-semibold">MSISDN</th>
                      <th className="px-4 py-2.5 font-semibold">KYC</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Available</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Reserved</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Promo</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {players.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                          {p.account_reference}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{p.username}</div>
                          <div className="font-mono text-[11px] text-slate-500">{p.casino_user_id}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{p.phone_number}</td>
                        <td className="px-4 py-2.5">
                          <select
                            value={p.kyc_status}
                            onChange={(e) => handleKycChange(p.id, e.target.value)}
                            className={`rounded border border-slate-300 bg-white px-2 py-1 text-xs ${statusTextClass(p.kyc_status)}`}
                          >
                            <option value="PENDING">PENDING</option>
                            <option value="VERIFIED">VERIFIED</option>
                            <option value="REJECTED">REJECTED</option>
                            <option value="SUSPENDED">SUSPENDED</option>
                          </select>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatKes(p.available_balance)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">
                          {formatKes(p.reserved_balance)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatKes(p.promotional_balance)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openStatement(p)}
                            className="rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Statement
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* DEPOSITS & UNALLOCATED PAYBILL */}
          {section === "deposits" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDepositTab("deposits")}
                    className={`rounded px-3 py-1.5 text-xs font-semibold ${
                      depositTab === "deposits" ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"
                    }`}
                  >
                    Deposits Ledger ({deposits.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepositTab("unallocated")}
                    className={`rounded px-3 py-1.5 text-xs font-semibold ${
                      depositTab === "unallocated" ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"
                    }`}
                  >
                    Unallocated PayBill Queue ({unmatched.length})
                  </button>
                </div>

                {depositTab === "deposits" ? (
                  <select
                    value={depositStatusFilter}
                    onChange={(e) => setDepositStatusFilter(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">All Deposit Statuses</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="PENDING">PENDING</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                ) : (
                  <select
                    value={unmatchedStatusFilter}
                    onChange={(e) => setUnmatchedStatusFilter(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="PENDING_INVESTIGATION">PENDING_INVESTIGATION</option>
                    <option value="ALLOCATED">ALLOCATED</option>
                    <option value="">ALL</option>
                  </select>
                )}
              </div>

              {depositTab === "deposits" ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Created (EAT)</th>
                        <th className="px-4 py-2.5 font-semibold">Player / Ref</th>
                        <th className="px-4 py-2.5 font-semibold">Method</th>
                        <th className="px-4 py-2.5 font-semibold">MSISDN</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                        <th className="px-4 py-2.5 font-semibold">Receipt / Checkout ID</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {deposits.map((d) => (
                        <tr key={d.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                            {d.created_at_eat || "-"}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-mono font-semibold">{d.account_reference}</span>{" "}
                            <span className="text-slate-600">({d.player_username})</span>
                          </td>
                          <td className="px-4 py-2.5 font-mono">{d.payment_method}</td>
                          <td className="px-4 py-2.5 font-mono">{d.phone_number}</td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                            {formatKes(d.amount)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">
                            {d.mpesa_receipt_number || d.checkout_request_id || "-"}
                          </td>
                          <td className={`px-4 py-2.5 ${statusTextClass(d.status)}`}>{d.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Receipt No</th>
                        <th className="px-4 py-2.5 font-semibold">Ref Provided</th>
                        <th className="px-4 py-2.5 font-semibold">Sender MSISDN</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                        <th className="px-4 py-2.5 font-semibold">Reason</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {unmatched.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono font-semibold">{u.mpesa_receipt_number}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-700">{u.account_reference || "NONE"}</td>
                          <td className="px-4 py-2.5 font-mono">{u.phone_number}</td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                            {formatKes(u.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{u.reason}</td>
                          <td className={`px-4 py-2.5 ${statusTextClass(u.status)}`}>{u.status}</td>
                          <td className="px-4 py-2.5 text-right">
                            {u.status === "PENDING_INVESTIGATION" ? (
                              <button
                                type="button"
                                onClick={() => openAllocateModal(u)}
                                className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800"
                              >
                                Allocate
                              </button>
                            ) : (
                              <span className="text-slate-500">{u.resolution_note || "Allocated"}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* WITHDRAWALS & B2C */}
          {section === "withdrawals" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3.5">
                <select
                  value={withdrawalFilter}
                  onChange={(e) => setWithdrawalFilter(e.target.value)}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Withdrawal Statuses</option>
                  <option value="PENDING_APPROVAL">PENDING_APPROVAL</option>
                  <option value="PARTIALLY_APPROVED">PARTIALLY_APPROVED</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="PROCESSING">PROCESSING</option>
                  <option value="TIMEOUT">TIMEOUT</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="FAILED">FAILED</option>
                  <option value="REJECTED">REJECTED</option>
                </select>
                <div className="text-xs text-slate-500">
                  Withdrawals at/above threshold require two distinct approvers (dual control).
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Created (EAT)</th>
                      <th className="px-4 py-2.5 font-semibold">Player</th>
                      <th className="px-4 py-2.5 font-semibold">Destination</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                      <th className="px-4 py-2.5 font-semibold">Control</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {withdrawals.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {w.created_at_eat || "-"}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono font-semibold">{w.account_reference}</span>{" "}
                          <span className="text-slate-600">({w.player_username})</span>
                        </td>
                        <td className="px-4 py-2.5 font-mono">{w.destination_phone}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatKes(w.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {w.requires_dual_approval
                            ? w.first_approved_by && !w.approved_by
                              ? "Dual (1/2)"
                              : w.approved_by
                              ? "Dual (2/2)"
                              : "Dual (0/2)"
                            : "Single"}
                        </td>
                        <td className={`px-4 py-2.5 ${statusTextClass(w.status)}`}>{w.status}</td>
                        <td className="space-x-1.5 px-4 py-2.5 text-right">
                          {["PENDING", "PENDING_APPROVAL", "PARTIALLY_APPROVED"].includes(w.status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => setApproveTarget(w)}
                                className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectTarget(w)}
                                className="rounded border border-rose-300 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-50"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {w.status === "APPROVED" && (
                            <button
                              type="button"
                              onClick={() => handleDispatchB2c(w.id)}
                              className="rounded bg-blue-700 px-2.5 py-1 font-medium text-white hover:bg-blue-800"
                            >
                              Dispatch B2C
                            </button>
                          )}
                          {w.status === "TIMEOUT" && (
                            <button
                              type="button"
                              onClick={() => handleQueryTimeout(w.id)}
                              className="rounded border border-amber-400 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100"
                            >
                              Query Status
                            </button>
                          )}
                          {w.mpesa_receipt_number && (
                            <span className="font-mono text-[11px] text-slate-600">
                              {w.mpesa_receipt_number}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ACCOUNTING & GL */}
          {section === "accounting" && trialBalance && (
            <div className="space-y-5">
              <div className="rounded-lg border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Trial Balance & Chart of Accounts</h2>
                    <p className="text-xs text-slate-500">
                      Double-entry invariant:{" "}
                      <span className={trialBalance.is_balanced ? "font-semibold text-emerald-700" : "font-semibold text-rose-700"}>
                        {trialBalance.is_balanced ? "Balanced" : "Unbalanced"}
                      </span>
                    </p>
                  </div>
                  <div className="flex gap-4 font-mono text-xs tabular-nums">
                    <span>Debits: {formatKes(trialBalance.total_debits)}</span>
                    <span>Credits: {formatKes(trialBalance.total_credits)}</span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Code</th>
                        <th className="px-4 py-2 font-semibold">Account</th>
                        <th className="px-4 py-2 font-semibold">Type</th>
                        <th className="px-4 py-2 text-right font-semibold">Total Debit</th>
                        <th className="px-4 py-2 text-right font-semibold">Total Credit</th>
                        <th className="px-4 py-2 text-right font-semibold">Net Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {trialBalance.accounts.map((acc) => (
                        <tr key={acc.account_id} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-mono font-semibold">{acc.code}</td>
                          <td className="px-4 py-2 text-slate-900">{acc.name}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{acc.account_type}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{formatKes(acc.total_debit)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{formatKes(acc.total_credit)}</td>
                          <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">
                            {formatKes(acc.net_balance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-4 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">Posted Journal Entries (Append-Only)</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Date (EAT)</th>
                        <th className="px-4 py-2 font-semibold">Reference</th>
                        <th className="px-4 py-2 font-semibold">Source</th>
                        <th className="px-4 py-2 font-semibold">Description</th>
                        <th className="px-4 py-2 text-right font-semibold">Debit = Credit</th>
                        <th className="px-4 py-2 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {journalEntries.map((je) => (
                        <tr key={je.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-600">
                            {je.transaction_date_eat || "-"}
                          </td>
                          <td className="px-4 py-2 font-mono font-semibold">{je.reference}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{je.source_type || "-"}</td>
                          <td className="px-4 py-2 text-slate-700">{je.description}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {formatKes(je.total_debit)}
                          </td>
                          <td className="px-4 py-2 text-right">
                            {!je.is_reversing ? (
                              <button
                                type="button"
                                onClick={() => setReverseTarget(je)}
                                className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                              >
                                Reverse
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Reversing Entry</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* RECONCILIATION */}
          {section === "reconciliation" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                <select
                  value={reconFilter}
                  onChange={(e) => setReconFilter(e.target.value)}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Reconciliation Records</option>
                  <option value="DISCREPANCY">DISCREPANCY</option>
                  <option value="UNMATCHED">UNMATCHED</option>
                  <option value="MATCHED">MATCHED</option>
                  <option value="RESOLVED">RESOLVED</option>
                </select>
                <button
                  type="button"
                  onClick={handleRunReconciliation}
                  disabled={busy}
                  className="rounded bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Run Daily Reconciliation
                </button>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Date</th>
                      <th className="px-4 py-2.5 font-semibold">Control Source</th>
                      <th className="px-4 py-2.5 font-semibold">Reference</th>
                      <th className="px-4 py-2.5 text-right font-semibold">External</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Internal</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Variance</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reconRows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono">{r.reconciliation_date}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{r.source_type}</td>
                        <td className="px-4 py-2.5 font-mono">{r.source_reference}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatKes(r.amount_external)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatKes(r.amount_internal)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatKes(r.difference)}
                        </td>
                        <td className={`px-4 py-2.5 ${statusTextClass(r.status)}`}>{r.status}</td>
                        <td className="px-4 py-2.5 text-right">
                          {["DISCREPANCY", "UNMATCHED"].includes(r.status) ? (
                            <button
                              type="button"
                              onClick={() => setResolveTarget(r)}
                              className="rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Resolve
                            </button>
                          ) : (
                            <span className="text-slate-500">{r.resolution_note || r.discrepancy_reason || "-"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* FINANCIAL REPORTS */}
          {section === "reports" && reportData && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex items-center gap-2">
                  {(["daily", "weekly", "monthly"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setReportPeriod(p)}
                      className={`rounded px-3 py-1.5 text-xs font-semibold capitalize ${
                        reportPeriod === p ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                  <span className="ml-2 font-mono text-[11px] text-slate-500">
                    EAT Window: {reportData.start_eat} → {reportData.end_eat}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => api.downloadFinancialReport(reportPeriod, "csv").catch(notifyError)}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => api.downloadFinancialReport(reportPeriod, "xlsx").catch(notifyError)}
                    className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Export Excel (.xlsx)</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { label: "Total Verified Deposits", value: formatKes(reportData.total_deposits) },
                  { label: "Total Paid Withdrawals", value: formatKes(reportData.total_withdrawals) },
                  { label: "Net Cash Flow", value: formatKes(reportData.net_cash_flow) },
                  { label: "Valid Real-Money Wagers", value: formatKes(reportData.valid_real_money_wagers) },
                  { label: "Real-Money Player Winnings", value: formatKes(reportData.player_winnings) },
                  { label: "Gross Gaming Revenue (GGR)", value: formatKes(reportData.gross_gaming_revenue) },
                  { label: "Promotional Bonuses Issued", value: formatKes(reportData.promotional_bonuses) },
                  { label: "Unallocated PayBill Liability", value: formatKes(reportData.unallocated_payments_liability) },
                  { label: "Total Player Liabilities", value: formatKes(reportData.total_player_liabilities) },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="text-xs font-medium text-slate-500">{m.label}</div>
                    <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums">{m.value}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* GOVERNANCE: CALLBACKS, AUDIT LOGS & STAFF */}
          {section === "governance" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGovTab("callbacks")}
                    className={`rounded px-3 py-1.5 text-xs font-semibold ${
                      govTab === "callbacks" ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"
                    }`}
                  >
                    Daraja Callbacks
                  </button>
                  <button
                    type="button"
                    onClick={() => setGovTab("audit")}
                    className={`rounded px-3 py-1.5 text-xs font-semibold ${
                      govTab === "audit" ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"
                    }`}
                  >
                    Admin Audit Trail
                  </button>
                  {(user.role === "SUPER_ADMIN" || user.role === "AUDITOR") && (
                    <button
                      type="button"
                      onClick={() => setGovTab("users")}
                      className={`rounded px-3 py-1.5 text-xs font-semibold ${
                        govTab === "users" ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"
                      }`}
                    >
                      Staff Users & RBAC
                    </button>
                  )}
                </div>

                {govTab === "callbacks" && (
                  <select
                    value={callbackTypeFilter}
                    onChange={(e) => setCallbackTypeFilter(e.target.value)}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">All Callback Types</option>
                    <option value="STK_RESULT">STK_RESULT</option>
                    <option value="C2B_VALIDATION">C2B_VALIDATION</option>
                    <option value="C2B_CONFIRMATION">C2B_CONFIRMATION</option>
                    <option value="B2C_RESULT">B2C_RESULT</option>
                    <option value="B2C_TIMEOUT">B2C_TIMEOUT</option>
                  </select>
                )}

                {govTab === "audit" && (
                  <input
                    type="text"
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    placeholder="Filter action name..."
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                )}

                {govTab === "users" && user.role === "SUPER_ADMIN" && (
                  <button
                    type="button"
                    onClick={() => setShowCreateUser(true)}
                    className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Add Staff Admin</span>
                  </button>
                )}
              </div>

              {govTab === "callbacks" && (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Timestamp (EAT)</th>
                        <th className="px-4 py-2.5 font-semibold">Type</th>
                        <th className="px-4 py-2.5 font-semibold">Source IP</th>
                        <th className="px-4 py-2.5 font-semibold">Processed</th>
                        <th className="px-4 py-2.5 font-semibold">Payload Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {callbacks.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono text-[11px]">{c.created_at_eat || "-"}</td>
                          <td className="px-4 py-2.5 font-mono font-semibold">{c.callback_type}</td>
                          <td className="px-4 py-2.5 font-mono">{c.source_ip || "-"}</td>
                          <td className={`px-4 py-2.5 ${statusTextClass(String(c.processed))}`}>
                            {c.processed ? "PROCESSED" : c.processing_error || "PENDING"}
                          </td>
                          <td className="max-w-md truncate px-4 py-2.5 font-mono text-[11px] text-slate-600">
                            {JSON.stringify(c.payload)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {govTab === "audit" && (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Timestamp (EAT)</th>
                        <th className="px-4 py-2.5 font-semibold">Action</th>
                        <th className="px-4 py-2.5 font-semibold">Resource</th>
                        <th className="px-4 py-2.5 font-semibold">Outcome</th>
                        <th className="px-4 py-2.5 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono text-[11px]">{l.created_at_eat || "-"}</td>
                          <td className="px-4 py-2.5 font-mono font-semibold">{l.action}</td>
                          <td className="px-4 py-2.5 font-mono text-[11px]">
                            {l.resource_type} {l.resource_id ? `(${l.resource_id.slice(0, 8)})` : ""}
                          </td>
                          <td className={`px-4 py-2.5 ${statusTextClass(String(l.success))}`}>
                            {l.success ? "SUCCESS" : l.error_message || "FAILED"}
                          </td>
                          <td className="max-w-md truncate px-4 py-2.5 font-mono text-[11px] text-slate-600">
                            {JSON.stringify(l.new_values || l.old_values || {})}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {govTab === "users" && (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Username</th>
                        <th className="px-4 py-2.5 font-semibold">Full Name</th>
                        <th className="px-4 py-2.5 font-semibold">Email</th>
                        <th className="px-4 py-2.5 font-semibold">Role</th>
                        <th className="px-4 py-2.5 font-semibold">MFA</th>
                        <th className="px-4 py-2.5 font-semibold">Last Login (EAT)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {staffUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono font-semibold">{u.username}</td>
                          <td className="px-4 py-2.5">{u.full_name}</td>
                          <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                          <td className="px-4 py-2.5 font-mono">{u.role}</td>
                          <td className={`px-4 py-2.5 ${statusTextClass(String(u.mfa_enabled))}`}>
                            {u.mfa_enabled ? "ENABLED" : "DISABLED"}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                            {u.last_login_at_eat || "Never"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* PLAYER STATEMENT MODAL */}
      {statementData && (
        <Modal
          title={`Financial Statement — ${statementData.account_reference} (${statementData.username})`}
          onClose={() => setStatementData(null)}
          maxWidth="max-w-4xl"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3 rounded border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">From (UTC Date)</label>
                  <input
                    type="date"
                    value={statementDates.from}
                    onChange={(e) => setStatementDates({ ...statementDates, from: e.target.value })}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">To (UTC Date)</label>
                  <input
                    type="date"
                    value={statementDates.to}
                    onChange={(e) => setStatementDates({ ...statementDates, to: e.target.value })}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={reloadStatement}
                  className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                >
                  Apply Dates
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadPlayerStatement(
                        statementData.player_id,
                        "csv",
                        statementDates.from,
                        statementDates.to
                      )
                      .catch(notifyError)
                  }
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadPlayerStatement(
                        statementData.player_id,
                        "xlsx",
                        statementDates.from,
                        statementDates.to
                      )
                      .catch(notifyError)
                  }
                  className="rounded bg-slate-900 px-2.5 py-1.5 font-medium text-white hover:bg-slate-800"
                >
                  Download XLSX
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded border border-slate-200 p-2.5">
                <div className="text-slate-500">Opening Available</div>
                <div className="mt-0.5 font-mono font-semibold">{formatKes(statementData.opening_available_balance)}</div>
              </div>
              <div className="rounded border border-slate-200 p-2.5">
                <div className="text-slate-500">Closing Available</div>
                <div className="mt-0.5 font-mono font-semibold">{formatKes(statementData.closing_available_balance)}</div>
              </div>
              <div className="rounded border border-slate-200 p-2.5">
                <div className="text-slate-500">Current Reserved</div>
                <div className="mt-0.5 font-mono font-semibold">{formatKes(statementData.current_reserved_balance)}</div>
              </div>
              <div className="rounded border border-slate-200 p-2.5">
                <div className="text-slate-500">Current Promo</div>
                <div className="mt-0.5 font-mono font-semibold">{formatKes(statementData.current_promotional_balance)}</div>
              </div>
            </div>

            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Timestamp (EAT)</th>
                    <th className="px-3 py-2 font-semibold">Type</th>
                    <th className="px-3 py-2 font-semibold">Description</th>
                    <th className="px-3 py-2 text-right font-semibold">Available Δ</th>
                    <th className="px-3 py-2 text-right font-semibold">Reserved Δ</th>
                    <th className="px-3 py-2 text-right font-semibold">Promo Δ</th>
                    <th className="px-3 py-2 text-right font-semibold">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statementData.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-3 py-2 font-mono text-[11px]">{entry.timestamp_eat}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{entry.entry_type}</td>
                      <td className="px-3 py-2 text-slate-700">{entry.description}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{entry.available_delta}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{entry.reserved_delta}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{entry.promotional_delta}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {formatKes(entry.balance_after)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}

      {/* ALLOCATE UNMATCHED PAYBILL MODAL */}
      {allocatingItem && (
        <Modal
          title={`Allocate PayBill Receipt ${allocatingItem.mpesa_receipt_number}`}
          onClose={() => setAllocatingItem(null)}
        >
          <form onSubmit={submitAllocate} className="space-y-4 text-xs">
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div>Amount: <strong className="font-mono">{formatKes(allocatingItem.amount)}</strong></div>
              <div>Sender MSISDN: <span className="font-mono">{allocatingItem.phone_number}</span></div>
              <div>BillRefNumber Provided: <span className="font-mono">{allocatingItem.account_reference || "NONE"}</span></div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">Find Target Player</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={allocPlayerQuery}
                  onChange={(e) => setAllocPlayerQuery(e.target.value)}
                  className="flex-1 rounded border border-slate-300 px-2.5 py-1.5"
                  placeholder="CAS000001 / phone / username"
                />
                <button
                  type="button"
                  onClick={handleSearchAllocPlayers}
                  className="rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50"
                >
                  Search
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">Select Player Account</label>
              <select
                required
                value={allocPlayerId}
                onChange={(e) => setAllocPlayerId(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-2"
              >
                <option value="">-- Select verified player --</option>
                {allocPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.account_reference} — {p.username} ({p.phone_number})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">Investigation & Audit Note</label>
              <textarea
                required
                minLength={3}
                value={allocNote}
                onChange={(e) => setAllocNote(e.target.value)}
                rows={3}
                className="w-full rounded border border-slate-300 p-2.5"
                placeholder="Reason why payer reference mismatched and verification evidence..."
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAllocatingItem(null)}
                className="rounded border border-slate-300 px-3 py-1.5 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !allocPlayerId}
                className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                Allocate & Credit Wallet
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* APPROVE WITHDRAWAL MODAL */}
      {approveTarget && (
        <Modal
          title={`Approve Withdrawal — ${approveTarget.account_reference}`}
          onClose={() => setApproveTarget(null)}
        >
          <form onSubmit={submitApprove} className="space-y-4 text-xs">
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div>Amount: <strong className="font-mono">{formatKes(approveTarget.amount)}</strong></div>
              <div>Destination Phone: <span className="font-mono">{approveTarget.destination_phone}</span></div>
              <div>Approval Policy: {approveTarget.requires_dual_approval ? "Dual Control (2 distinct admins)" : "Single Admin"}</div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Approval Note</label>
              <input
                type="text"
                value={approveForm.note}
                onChange={(e) => setApproveForm({ ...approveForm, note: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                placeholder="Compliance & payout verification note"
              />
            </div>
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={approveForm.autoDispatch}
                onChange={(e) => setApproveForm({ ...approveForm, autoDispatch: e.target.checked })}
              />
              <span>Immediately dispatch Safaricom B2C request once fully approved</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="rounded border border-slate-300 px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white"
              >
                Confirm Approval
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* REJECT WITHDRAWAL MODAL */}
      {rejectTarget && (
        <Modal
          title={`Reject Withdrawal — ${rejectTarget.account_reference}`}
          onClose={() => setRejectTarget(null)}
        >
          <form onSubmit={submitReject} className="space-y-4 text-xs">
            <p className="text-slate-600">
              Rejecting releases <strong className="font-mono">{formatKes(rejectTarget.amount)}</strong> back to the player&apos;s available balance.
            </p>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Rejection Reason</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full rounded border border-slate-300 p-2.5"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded border border-slate-300 px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-rose-700 px-4 py-1.5 font-semibold text-white"
              >
                Reject & Release Funds
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* REVERSE JOURNAL ENTRY MODAL */}
      {reverseTarget && (
        <Modal
          title={`Post Reversing Entry for ${reverseTarget.reference}`}
          onClose={() => setReverseTarget(null)}
        >
          <form onSubmit={submitReverseJournal} className="space-y-4 text-xs">
            <p className="text-slate-600">
              Posted ledger entries are immutable. Submitting posts a compensating equal-and-opposite journal entry for{" "}
              <strong className="font-mono">{formatKes(reverseTarget.total_debit)}</strong>.
            </p>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Audit Reason</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                className="w-full rounded border border-slate-300 p-2.5"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="rounded border border-slate-300 px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white"
              >
                Post Reversal
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* RESOLVE RECONCILIATION MODAL */}
      {resolveTarget && (
        <Modal
          title={`Resolve Discrepancy — ${resolveTarget.source_reference}`}
          onClose={() => setResolveTarget(null)}
        >
          <form onSubmit={submitResolveRecon} className="space-y-4 text-xs">
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div>Control Source: <span className="font-mono">{resolveTarget.source_type}</span></div>
              <div>Variance: <strong className="font-mono text-rose-700">{formatKes(resolveTarget.difference)}</strong></div>
              <div>Reason: {resolveTarget.discrepancy_reason || "Flagged mismatch"}</div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Resolution Evidence Note</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                className="w-full rounded border border-slate-300 p-2.5"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                className="rounded border border-slate-300 px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white"
              >
                Mark Resolved
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* CREATE STAFF ADMIN MODAL */}
      {showCreateUser && (
        <Modal title="Create Finance Staff Account" onClose={() => setShowCreateUser(false)}>
          <form onSubmit={submitCreateUser} className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium">Username</label>
              <input
                type="text"
                required
                minLength={3}
                value={newUserForm.username}
                onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Full Name</label>
              <input
                type="text"
                required
                value={newUserForm.full_name}
                onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Email</label>
              <input
                type="email"
                required
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Role</label>
              <select
                value={newUserForm.role}
                onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as AdminRole })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              >
                <option value="FINANCE_ADMIN">FINANCE_ADMIN</option>
                <option value="PAYMENT_OPERATOR">PAYMENT_OPERATOR</option>
                <option value="COMPLIANCE_OFFICER">COMPLIANCE_OFFICER</option>
                <option value="AUDITOR">AUDITOR</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium">Initial Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="rounded border border-slate-300 px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white"
              >
                Create User
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* TOTP MFA MODAL */}
      {mfaModal && (
        <Modal title="Configure Authenticator TOTP MFA" onClose={() => setMfaModal(null)}>
          <form onSubmit={submitEnableMfa} className="space-y-4 text-xs">
            <p className="text-slate-600">
              Add this Base32 key or otpauth URI to Google Authenticator / Authy, then enter the 6-digit code to activate MFA.
            </p>
            <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] break-all">
              <div><strong>Secret:</strong> {mfaModal.secret}</div>
              <div><strong>URI:</strong> {mfaModal.uri}</div>
            </div>
            <div>
              <label className="mb-1 block font-medium">6-Digit Verification Code</label>
              <input
                type="text"
                required
                inputMode="numeric"
                minLength={6}
                maxLength={8}
                value={mfaVerifyCode}
                onChange={(e) => setMfaVerifyCode(e.target.value)}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMfaModal(null)}
                className="rounded border border-slate-300 px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-1.5 font-semibold text-white"
              >
                Verify & Enable MFA
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

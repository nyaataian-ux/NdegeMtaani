const TOKEN_KEY = "betmtaani_finance_jwt";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body && typeof options.body === "string") {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (res.status === 401) {
    setStoredToken(null);
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || detail;
    } catch {
      // ignore non-json error bodies
    }
    throw new ApiError(res.status, detail);
  }
  return (await res.json()) as T;
}

export async function downloadFile(path: string, fallbackFilename: string): Promise<void> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    let detail = `Download failed (${res.status})`;
    try {
      const data = await res.json();
      detail = data.detail || detail;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, detail);
  }
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition") || "";
  const match = cd.match(/filename=([^;]+)/i);
  const filename = match ? match[1].replace(/["']/g, "").trim() : fallbackFilename;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export type AdminRole =
  | "SUPER_ADMIN"
  | "FINANCE_ADMIN"
  | "PAYMENT_OPERATOR"
  | "COMPLIANCE_OFFICER"
  | "AUDITOR";

export interface AdminUserProfile {
  id: string;
  username: string;
  email?: string;
  full_name: string;
  role: AdminRole;
  mfa_enabled: boolean;
  last_login_at?: string | null;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  admin_id: string;
  username: string;
  full_name: string;
  role: AdminRole;
  mfa_enabled: boolean;
}

export interface DashboardStats {
  total_players: number;
  active_players_24h: number;
  total_wallet_balance: string;
  total_reserved_balance: string;
  pending_deposits: number;
  pending_withdrawals: number;
  total_deposits_24h: string;
  total_withdrawals_24h: string;
  total_gaming_volume_24h: string;
  unmatched_payments: number;
  reconciliation_discrepancies: number;
}

export interface PlayerRow {
  id: string;
  casino_user_id: string;
  username: string;
  full_name: string | null;
  phone_number: string;
  account_reference: string;
  kyc_status: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  is_active: boolean;
  available_balance: string;
  reserved_balance: string;
  promotional_balance: string;
  total_balance: string;
  total_deposits: string;
  total_withdrawals: string;
  registered_at: string | null;
}

export interface PlayerStatement {
  player_id: string;
  casino_user_id: string;
  account_reference: string;
  username: string;
  phone_number: string;
  currency: string;
  opening_available_balance: string;
  closing_available_balance: string;
  current_available_balance: string;
  current_reserved_balance: string;
  current_promotional_balance: string;
  entries: Array<{
    id: string;
    timestamp_utc: string;
    timestamp_eat: string;
    entry_type: string;
    available_delta: string;
    reserved_delta: string;
    promotional_delta: string;
    balance_after: string;
    description: string;
    reference_type: string | null;
    reference_id: string | null;
  }>;
}

export interface DepositRow {
  id: string;
  player_id: string;
  account_reference: string;
  player_username: string;
  payment_method: string;
  phone_number: string;
  amount: string;
  status: string;
  checkout_request_id: string | null;
  mpesa_receipt_number: string | null;
  created_at_eat: string | null;
  completed_at_eat: string | null;
  failed_reason: string | null;
}

export interface UnmatchedPaymentRow {
  id: string;
  amount: string;
  phone_number: string;
  account_reference: string | null;
  mpesa_receipt_number: string;
  reason: string;
  status: string;
  transaction_date_eat: string | null;
  resolved_player_id: string | null;
  resolution_note: string | null;
}

export interface WithdrawalRow {
  id: string;
  player_id: string;
  account_reference: string;
  player_username: string;
  amount: string;
  destination_phone: string;
  status: string;
  requires_dual_approval: boolean;
  first_approved_by: string | null;
  approved_by: string | null;
  mpesa_receipt_number: string | null;
  conversation_id: string | null;
  created_at_eat: string | null;
  completed_at_eat: string | null;
  rejection_reason: string | null;
}

export interface TrialBalance {
  as_of: string;
  total_debits: string;
  total_credits: string;
  is_balanced: boolean;
  difference: string;
  accounts: Array<{
    account_id: string;
    code: string;
    name: string;
    account_type: string;
    total_debit: string;
    total_credit: string;
    net_balance: string;
  }>;
}

export interface JournalEntryRow {
  id: string;
  reference: string;
  description: string;
  source_type: string | null;
  is_posted: boolean;
  is_reversing: boolean;
  reversed_entry_id: string | null;
  transaction_date_eat: string | null;
  total_debit: string;
  total_credit: string;
}

export interface ReconciliationRow {
  id: string;
  reconciliation_date: string;
  source_type: string;
  source_reference: string;
  amount_external: string;
  amount_internal: string;
  difference: string;
  status: "MATCHED" | "UNMATCHED" | "DISCREPANCY" | "RESOLVED";
  discrepancy_reason: string | null;
  resolution_note: string | null;
}

export interface FinancialReport {
  period: "daily" | "weekly" | "monthly";
  start_utc: string;
  end_utc: string;
  start_eat: string;
  end_eat: string;
  currency: string;
  total_deposits: string;
  total_withdrawals: string;
  net_cash_flow: string;
  payment_fees: string;
  valid_real_money_wagers: string;
  player_winnings: string;
  gross_gaming_revenue: string;
  promotional_bonuses: string;
  unallocated_payments_liability: string;
  player_available_liabilities: string;
  player_reserved_liabilities: string;
  player_promo_liabilities: string;
  total_player_liabilities: string;
}

export interface CallbackEventRow {
  id: string;
  callback_type: string;
  source_ip: string | null;
  is_valid: boolean;
  processed: boolean;
  processing_error: string | null;
  payload: Record<string, unknown>;
  created_at_eat: string | null;
}

export interface AuditLogRow {
  id: string;
  admin_user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  success: boolean;
  error_message: string | null;
  created_at_eat: string | null;
}

export interface StaffUserRow {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: AdminRole;
  is_active: boolean;
  mfa_enabled: boolean;
  last_login_at_eat: string | null;
}

export const api = {
  login: (username: string, password: string, mfa_code?: string) =>
    request<LoginResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password, mfa_code: mfa_code || null }),
    }),
  getMe: () => request<AdminUserProfile>("/api/v1/auth/me"),
  setupMfa: () =>
    request<{ secret: string; provisioning_uri: string }>("/api/v1/auth/mfa/setup", {
      method: "POST",
    }),
  enableMfa: (code: string) =>
    request<{ mfa_enabled: boolean }>("/api/v1/auth/mfa/enable", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),

  getStats: () => request<DashboardStats>("/api/v1/admin/dashboard/stats"),

  listPlayers: (search = "", kycStatus = "") => {
    const p = new URLSearchParams({ limit: "100" });
    if (search.trim()) p.set("search", search.trim());
    if (kycStatus) p.set("kyc_status", kycStatus);
    return request<PlayerRow[]>(`/api/v1/admin/players?${p.toString()}`);
  },
  updatePlayerKyc: (playerId: string, kycStatus: string) =>
    request<{ player_id: string; kyc_status: string }>(`/api/v1/admin/players/${playerId}/kyc`, {
      method: "PATCH",
      body: JSON.stringify({ kyc_status: kycStatus }),
    }),
  getPlayerStatement: (playerId: string, dateFrom = "", dateTo = "") => {
    const p = new URLSearchParams({ format: "json" });
    if (dateFrom) p.set("date_from", `${dateFrom}T00:00:00Z`);
    if (dateTo) p.set("date_to", `${dateTo}T23:59:59Z`);
    return request<PlayerStatement>(`/api/v1/admin/players/${playerId}/statement?${p.toString()}`);
  },
  downloadPlayerStatement: (playerId: string, format: "csv" | "xlsx", dateFrom = "", dateTo = "") => {
    const p = new URLSearchParams({ format });
    if (dateFrom) p.set("date_from", `${dateFrom}T00:00:00Z`);
    if (dateTo) p.set("date_to", `${dateTo}T23:59:59Z`);
    return downloadFile(`/api/v1/admin/players/${playerId}/statement?${p.toString()}`, `statement.${format}`);
  },

  listDeposits: (status = "") => {
    const p = new URLSearchParams({ limit: "100" });
    if (status) p.set("status", status);
    return request<DepositRow[]>(`/api/v1/admin/deposits?${p.toString()}`);
  },
  listUnmatched: (status = "PENDING_INVESTIGATION") => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    return request<UnmatchedPaymentRow[]>(`/api/v1/admin/unmatched-payments?${p.toString()}`);
  },
  allocateUnmatched: (unmatchedId: string, playerId: string, resolutionNote: string) =>
    request<{ id: string; status: string }>(`/api/v1/admin/unmatched-payments/${unmatchedId}/allocate`, {
      method: "POST",
      body: JSON.stringify({ player_id: playerId, resolution_note: resolutionNote }),
    }),

  listWithdrawals: (status = "") => {
    const p = new URLSearchParams({ limit: "100" });
    if (status) p.set("status", status);
    return request<WithdrawalRow[]>(`/api/v1/admin/withdrawals?${p.toString()}`);
  },
  approveWithdrawal: (withdrawalId: string, adminNote: string, autoDispatchB2c: boolean) =>
    request<{ withdrawal_id: string; status: string }>(`/api/v1/admin/withdrawals/${withdrawalId}/approve`, {
      method: "POST",
      body: JSON.stringify({ admin_note: adminNote || null, auto_dispatch_b2c: autoDispatchB2c }),
    }),
  dispatchWithdrawalB2c: (withdrawalId: string) =>
    request<{ withdrawal_id: string; conversation_id: string }>(`/api/v1/admin/withdrawals/${withdrawalId}/dispatch-b2c`, {
      method: "POST",
    }),
  rejectWithdrawal: (withdrawalId: string, reason: string) =>
    request<{ withdrawal_id: string; status: string }>(`/api/v1/admin/withdrawals/${withdrawalId}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  queryTimeoutWithdrawal: (withdrawalId: string) =>
    request<Record<string, unknown>>(`/api/v1/admin/withdrawals/${withdrawalId}/query-timeout`, {
      method: "POST",
    }),

  getTrialBalance: () => request<TrialBalance>("/api/v1/admin/trial-balance"),
  listJournalEntries: () => request<JournalEntryRow[]>("/api/v1/admin/journal-entries?limit=100"),
  reverseJournalEntry: (entryId: string, reason: string) =>
    request<{ reversing_entry_id: string; reference: string }>(`/api/v1/admin/journal-entries/${entryId}/reverse`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  listReconciliation: (status = "") => {
    const p = new URLSearchParams({ limit: "200" });
    if (status) p.set("status", status);
    return request<ReconciliationRow[]>(`/api/v1/admin/reconciliation?${p.toString()}`);
  },
  runReconciliation: () =>
    request<Record<string, unknown>>("/api/v1/admin/reconciliation/run", {
      method: "POST",
    }),
  resolveReconciliation: (recordId: string, resolutionNote: string) =>
    request<{ id: string; status: string }>(`/api/v1/admin/reconciliation/${recordId}/resolve`, {
      method: "POST",
      body: JSON.stringify({ resolution_note: resolutionNote }),
    }),

  getFinancialReport: (period: "daily" | "weekly" | "monthly") =>
    request<FinancialReport>(`/api/v1/admin/reports/summary?period=${period}&format=json`),
  downloadFinancialReport: (period: "daily" | "weekly" | "monthly", format: "csv" | "xlsx") =>
    downloadFile(`/api/v1/admin/reports/summary?period=${period}&format=${format}`, `financial_report_${period}.${format}`),

  listCallbacks: (callbackType = "") => {
    const p = new URLSearchParams({ limit: "100" });
    if (callbackType) p.set("callback_type", callbackType);
    return request<CallbackEventRow[]>(`/api/v1/admin/callbacks?${p.toString()}`);
  },
  listAuditLogs: (action = "") => {
    const p = new URLSearchParams({ limit: "100" });
    if (action.trim()) p.set("action", action.trim());
    return request<AuditLogRow[]>(`/api/v1/admin/audit-logs?${p.toString()}`);
  },
  listUsers: () => request<StaffUserRow[]>("/api/v1/admin/users"),
  createUser: (payload: {
    username: string;
    email: string;
    full_name: string;
    password: string;
    role: AdminRole;
  }) =>
    request<{ id: string; username: string; role: AdminRole }>("/api/v1/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

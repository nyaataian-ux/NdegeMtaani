import { useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import type { ActivityRecord, GameId, LedgerEntry } from '../types';
import { verifyLedgerIntegrity } from '../wallet/demoLedger';

interface ActivityTableProps {
  activity: ActivityRecord[];
  ledger: LedgerEntry[];
  balance: number;
  onOpenResetModal: () => void;
}

type FilterGame = 'all' | GameId;

export function ActivityTable({
  activity,
  ledger,
  balance,
  onOpenResetModal,
}: ActivityTableProps) {
  const [viewMode, setViewMode] = useState<'activity' | 'ledger'>('activity');
  const [gameFilter, setGameFilter] = useState<FilterGame>('all');

  const filteredActivity =
    gameFilter === 'all'
      ? activity
      : activity.filter((item) => item.game === gameFilter);

  const reconciliation = verifyLedgerIntegrity(ledger);

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#111827] sm:text-3xl">
            Session Activity & Demo Ledger
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Every completed round writes one activity entry and reconciles
            against the append-only virtual Ksh ledger.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenResetModal}
          className="inline-flex items-center gap-2 rounded-lg border border-[#D1D8E2] bg-white px-4 py-2.5 text-xs font-bold text-[#374151] shadow-xs hover:border-[#159E0D] hover:text-[#159E0D] min-h-[42px] whitespace-nowrap self-start sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
          <span>Reset Demo History</span>
        </button>
      </div>

      {/* Reconciliation Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E7EE] bg-white px-4 py-3 text-xs shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-[#111827]">
          <CheckCircle2 className="h-4 w-4 text-[#159E0D] shrink-0" aria-hidden="true" />
          <span>
            Ledger Reconciliation:{' '}
            <strong className="font-mono-tabular text-[#159E0D]">
              {reconciliation.valid && reconciliation.computedBalance === balance
                ? 'VERIFIED'
                : 'MISMATCH'}
            </strong>
          </span>
          <span className="text-[#9CA3AF]" aria-hidden="true">·</span>
          <span className="font-mono-tabular text-[#4B5563]">
            Displayed: {balance.toLocaleString()} Ksh · Ledger sum:{' '}
            {reconciliation.computedBalance.toLocaleString()} Ksh
          </span>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[#E2E7EE] bg-[#F1F3F6] p-1">
          <button
            type="button"
            onClick={() => setViewMode('activity')}
            className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
              viewMode === 'activity'
                ? 'bg-[#159E0D] text-white'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            Rounds ({activity.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('ledger')}
            className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
              viewMode === 'ledger'
                ? 'bg-[#159E0D] text-white'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            Ledger ({ledger.length})
          </button>
        </div>
      </div>

      {viewMode === 'activity' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'All Games' },
                { id: 'wheel', label: 'Spin & Win' },
                { id: 'crash', label: 'Ndege Mtaani' },
                { id: 'lotto', label: 'Lucky Lotto' },
                { id: 'football', label: 'Virtual Football' },
              ] as { id: FilterGame; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setGameFilter(f.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors min-h-[38px] whitespace-nowrap ${
                  gameFilter === f.id
                    ? 'bg-[#159E0D] text-white'
                    : 'border border-[#E2E7EE] bg-white text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredActivity.length === 0 ? (
            <div className="rounded-xl border border-[#E2E7EE] bg-white px-6 py-12 text-center shadow-xs">
              <p className="font-display text-base font-bold text-[#111827]">
                No demo rounds recorded yet
              </p>
              <p className="mt-1 text-sm text-[#4B5563]">
                Play Spin & Win, Ndege Mtaani, Lucky Lotto, or Virtual Football to
                populate your session activity.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-[#E2E7EE] bg-[#373D47] text-xs text-white">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Game</th>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-4 py-3 text-right font-semibold">Demo Stake</th>
                    <th className="px-4 py-3 font-semibold">Result</th>
                    <th className="px-4 py-3 font-semibold">Outcome</th>
                    <th className="px-4 py-3 text-right font-semibold">Net Change</th>
                    <th className="px-4 py-3 text-right font-semibold">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF0F4]">
                  {filteredActivity.map((row) => {
                    const outcomeColor =
                      row.outcome === 'WIN'
                        ? 'text-[#159E0D]'
                        : row.outcome === 'LOSS'
                          ? 'text-[#DC2626]'
                          : 'text-[#B45309]';
                    const outcomeText =
                      row.outcome === 'WIN'
                        ? 'WIN'
                        : row.outcome === 'LOSS'
                          ? 'LOSS'
                          : 'BREAK EVEN';
                    const deltaPrefix =
                      row.netChange > 0 ? '+' : row.netChange < 0 ? '−' : '';

                    return (
                      <tr key={row.roundId} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-semibold text-[#111827] whitespace-nowrap">
                          {row.gameName}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-xs text-[#6B7280] whitespace-nowrap">
                          {formatTime(row.timestamp)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular text-[#111827] whitespace-nowrap">
                          {row.stake.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-[#4B5563]">{row.resultSummary}</td>
                        <td className={`px-4 py-3 font-mono-tabular text-xs font-bold whitespace-nowrap ${outcomeColor}`}>
                          {outcomeText}
                        </td>
                        <td className={`px-4 py-3 text-right font-mono-tabular font-bold whitespace-nowrap ${outcomeColor}`}>
                          {deltaPrefix}
                          {Math.abs(row.netChange).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-[#111827] whitespace-nowrap">
                          {row.balanceAfter.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E7EE] bg-white shadow-xs">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b border-[#E2E7EE] bg-[#373D47] text-xs text-white">
              <tr>
                <th className="px-4 py-3 font-semibold">Time</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Description</th>
                <th className="px-4 py-3 text-right font-semibold">Amount</th>
                <th className="px-4 py-3 text-right font-semibold">Balance After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF0F4]">
              {[...ledger].reverse().map((entry) => {
                const isCredit = entry.amount > 0;
                const isDebit = entry.amount < 0;
                return (
                  <tr key={entry.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 font-mono-tabular text-xs text-[#6B7280] whitespace-nowrap">
                      {formatTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-xs font-semibold text-[#0284C7] whitespace-nowrap">
                      {entry.type}
                    </td>
                    <td className="px-4 py-3 text-[#111827]">{entry.description}</td>
                    <td
                      className={`px-4 py-3 text-right font-mono-tabular font-bold whitespace-nowrap ${
                        isCredit
                          ? 'text-[#159E0D]'
                          : isDebit
                            ? 'text-[#DC2626]'
                            : 'text-[#6B7280]'
                      }`}
                    >
                      {isCredit ? '+' : isDebit ? '−' : ''}
                      {Math.abs(entry.amount).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-[#111827] whitespace-nowrap">
                      {entry.balanceAfter.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

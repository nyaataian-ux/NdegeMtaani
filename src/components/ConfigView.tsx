import { useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { validateWheelSegments } from '../games/wheel/wheelEngine';
import { getDefaultDemoConfig } from '../storage/demoStorage';
import type { ConfigChangeLog, DemoConfig, WheelSegment } from '../types';

interface ConfigViewProps {
  config: DemoConfig;
  logs: ConfigChangeLog[];
  onSaveConfig: (nextConfig: DemoConfig, summary: string) => void;
  onOpenResetModal: () => void;
}

export function ConfigView({
  config,
  logs,
  onSaveConfig,
  onOpenResetModal,
}: ConfigViewProps) {
  const [initialBalanceInput, setInitialBalanceInput] = useState(
    String(config.initialBalance)
  );
  const [lottoCostInput, setLottoCostInput] = useState(
    String(config.lottoEntryCost)
  );
  const [lottoRewards, setLottoRewards] = useState<Record<number, string>>({
    0: String(config.lottoRewardTable[0] ?? 0),
    1: String(config.lottoRewardTable[1] ?? 0),
    2: String(config.lottoRewardTable[2] ?? 100),
    3: String(config.lottoRewardTable[3] ?? 500),
    4: String(config.lottoRewardTable[4] ?? 2500),
    5: String(config.lottoRewardTable[5] ?? 10000),
  });
  const [segments, setSegments] = useState<WheelSegment[]>(config.wheelSegments);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  const handleSave = () => {
    setFeedback(null);
    const parsedInitial = Number(initialBalanceInput);
    if (
      !Number.isInteger(parsedInitial) ||
      parsedInitial < 100 ||
      parsedInitial > 1_000_000
    ) {
      setFeedback({
        type: 'error',
        message: 'Initial demo balance must be an integer between 100 and 1,000,000.',
      });
      return;
    }

    const parsedCost = Number(lottoCostInput);
    if (!Number.isInteger(parsedCost) || parsedCost < 0 || parsedCost > 5000) {
      setFeedback({
        type: 'error',
        message: 'Lotto demo entry cost must be an integer between 0 and 5,000.',
      });
      return;
    }

    const parsedRewards: Record<number, number> = {};
    for (let m = 0; m <= 5; m++) {
      const val = Number(lottoRewards[m]);
      if (!Number.isInteger(val) || val < 0 || val > 1_000_000) {
        setFeedback({
          type: 'error',
          message: `Lotto reward for ${m} matches must be a non-negative integer.`,
        });
        return;
      }
      parsedRewards[m] = val;
    }

    const segValidation = validateWheelSegments(segments);
    if (!segValidation.valid) {
      setFeedback({
        type: 'error',
        message: segValidation.error ?? 'Invalid wheel segment configuration.',
      });
      return;
    }

    onSaveConfig(
      {
        ...config,
        initialBalance: parsedInitial,
        lottoEntryCost: parsedCost,
        lottoRewardTable: parsedRewards,
        wheelSegments: segments,
      },
      `Updated local demo config (initial balance: ${parsedInitial.toLocaleString()}, lotto cost: ${parsedCost})`
    );
    setFeedback({
      type: 'ok',
      message: 'Local demo configuration saved.',
    });
  };

  const handleRestoreDefaults = () => {
    const defaults = getDefaultDemoConfig();
    setInitialBalanceInput(String(defaults.initialBalance));
    setLottoCostInput(String(defaults.lottoEntryCost));
    setLottoRewards({
      0: String(defaults.lottoRewardTable[0]),
      1: String(defaults.lottoRewardTable[1]),
      2: String(defaults.lottoRewardTable[2]),
      3: String(defaults.lottoRewardTable[3]),
      4: String(defaults.lottoRewardTable[4]),
      5: String(defaults.lottoRewardTable[5]),
    });
    setSegments(defaults.wheelSegments);
    onSaveConfig(defaults, 'Restored default demo configuration parameters');
    setFeedback({ type: 'ok', message: 'Default demo settings restored.' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#111827] sm:text-3xl">
            Local Demo Configuration
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[#4B5563]">
            Adjust illustrative Ksh parameters locally. For server-wide
            changes, update settings inside the Admin Console.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenResetModal}
          className="inline-flex items-center gap-2 rounded-lg border border-[#D1D8E2] bg-white px-4 py-2.5 text-xs font-bold text-[#374151] shadow-xs hover:border-[#159E0D] hover:text-[#159E0D] min-h-[42px] whitespace-nowrap self-start sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5 text-[#159E0D]" aria-hidden="true" />
          <span>Reset Ksh</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#159E0D]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6 rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cfg-initial-balance"
                className="block text-xs font-semibold text-[#111827]"
              >
                Initial Ksh Balance (on reset)
              </label>
              <input
                id="cfg-initial-balance"
                type="number"
                value={initialBalanceInput}
                onChange={(e) => setInitialBalanceInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-semibold text-[#111827] min-h-[42px]"
              />
            </div>
            <div>
              <label
                htmlFor="cfg-lotto-cost"
                className="block text-xs font-semibold text-[#111827]"
              >
                Lotto Ksh Entry Cost (0 = free)
              </label>
              <input
                id="cfg-lotto-cost"
                type="number"
                value={lottoCostInput}
                onChange={(e) => setLottoCostInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-sm font-semibold text-[#111827] min-h-[42px]"
              />
            </div>
          </div>

          <div className="border-t border-[#EDF0F4] pt-5">
            <h2 className="font-display text-sm font-bold text-[#111827]">
              Wheel Segment Multipliers
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {segments.map((seg, idx) => (
                <div
                  key={seg.id}
                  className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3 space-y-2"
                >
                  <label className="block text-[11px] font-medium text-[#4B5563]">
                    Segment {idx + 1}
                  </label>
                  <input
                    type="text"
                    aria-label={`Segment ${idx + 1} label`}
                    value={seg.label}
                    onChange={(e) => {
                      const next = [...segments];
                      next[idx] = { ...seg, label: e.target.value };
                      setSegments(next);
                    }}
                    className="w-full rounded border border-[#D1D8E2] bg-white px-2 py-1 text-xs font-semibold text-[#111827]"
                  />
                  <input
                    type="number"
                    step="0.5"
                    aria-label={`Segment ${idx + 1} multiplier`}
                    value={seg.multiplier}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const next = [...segments];
                      next[idx] = {
                        ...seg,
                        multiplier: Number.isFinite(val) ? val : 0,
                      };
                      setSegments(next);
                    }}
                    className="w-full rounded border border-[#D1D8E2] bg-white px-2 py-1 font-mono-tabular text-xs font-bold text-[#D97706]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-[#EDF0F4] pt-5">
            <h2 className="font-display text-sm font-bold text-[#111827]">
              Lucky Lotto Rewards (Ksh)
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((m) => (
                <div key={m}>
                  <label
                    htmlFor={`lotto-reward-${m}`}
                    className="block text-xs font-medium text-[#4B5563]"
                  >
                    {m} {m === 1 ? 'Match' : 'Matches'}
                  </label>
                  <input
                    id={`lotto-reward-${m}`}
                    type="number"
                    value={lottoRewards[m]}
                    onChange={(e) =>
                      setLottoRewards((prev) => ({ ...prev, [m]: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3 py-2 font-mono-tabular text-xs font-semibold text-[#111827]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#EDF0F4] pt-5">
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-lg bg-[#159E0D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#12850B] min-h-[44px]"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>Save Demo Settings</span>
            </button>
            <button
              type="button"
              onClick={handleRestoreDefaults}
              className="rounded-lg border border-[#D1D8E2] bg-white px-4 py-2.5 text-sm font-semibold text-[#4B5563] hover:text-[#111827] min-h-[44px]"
            >
              Restore Defaults
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#E2E7EE] bg-white p-6 space-y-4 shadow-xs">
          <h2 className="font-display text-base font-bold text-[#111827]">
            Configuration Change Log
          </h2>
          {logs.length === 0 ? (
            <p className="text-sm text-[#4B5563]">
              No local configuration edits recorded yet.
            </p>
          ) : (
            <ul className="space-y-3 text-xs">
              {logs.map((log) => (
                <li
                  key={log.id}
                  className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3"
                >
                  <p className="font-mono-tabular text-[#6B7280]">
                    {new Date(log.timestamp).toLocaleString()}
                  </p>
                  <p className="mt-1 font-medium text-[#111827]">{log.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

import { MIN_DEMO_STAKE } from '../wallet/demoWallet';

interface StakeSelectorProps {
  stakeInput: string;
  onStakeInputChange: (value: string) => void;
  balance: number;
  disabled?: boolean;
  presets?: number[];
}

export function StakeSelector({
  stakeInput,
  onStakeInputChange,
  balance,
  disabled = false,
  presets = [10, 50, 100, 250, 500],
}: StakeSelectorProps) {
  const parsed = Number(stakeInput);
  const currentNum =
    Number.isInteger(parsed) && parsed >= MIN_DEMO_STAKE ? parsed : 100;

  const setNumeric = (val: number) => {
    const floorVal = Math.floor(val);
    const maxAllowed = Math.max(MIN_DEMO_STAKE, balance);
    const clamped = Math.max(MIN_DEMO_STAKE, Math.min(maxAllowed, floorVal));
    onStakeInputChange(String(clamped));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor="demo-stake-input" className="font-semibold text-[#111827]">
          Stake (Min {MIN_DEMO_STAKE} Ksh)
        </label>
        <span className="font-mono-tabular text-[#4B5563]">
          Balance: {balance.toLocaleString()} Ksh
        </span>
      </div>

      <div className="flex items-center gap-2">
        <input
          id="demo-stake-input"
          type="number"
          min={MIN_DEMO_STAKE}
          max={Math.max(MIN_DEMO_STAKE, balance)}
          step={1}
          disabled={disabled}
          value={stakeInput}
          onChange={(e) => onStakeInputChange(e.target.value)}
          className="w-full rounded-lg border border-[#D1D8E2] bg-[#F8FAFC] px-3.5 py-2.5 font-mono-tabular text-base font-bold text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#159E0D] focus:bg-white focus:outline-none disabled:opacity-50 min-h-[44px]"
          placeholder="100"
        />
        <button
          type="button"
          disabled={disabled || balance < MIN_DEMO_STAKE}
          onClick={() => setNumeric(Math.max(MIN_DEMO_STAKE, Math.floor(currentNum / 2)))}
          className="rounded-lg border border-[#E2E7EE] bg-[#F1F3F6] px-3 py-2.5 text-xs font-bold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] disabled:opacity-40 whitespace-nowrap shrink-0 min-h-[44px]"
        >
          1/2
        </button>
        <button
          type="button"
          disabled={disabled || balance < MIN_DEMO_STAKE}
          onClick={() => setNumeric(currentNum * 2)}
          className="rounded-lg border border-[#E2E7EE] bg-[#F1F3F6] px-3 py-2.5 text-xs font-bold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] disabled:opacity-40 whitespace-nowrap shrink-0 min-h-[44px]"
        >
          2×
        </button>
        <button
          type="button"
          disabled={disabled || balance < MIN_DEMO_STAKE}
          onClick={() => setNumeric(balance)}
          className="rounded-lg border border-[#E2E7EE] bg-[#F1F3F6] px-3 py-2.5 text-xs font-bold text-[#374151] hover:border-[#159E0D] hover:text-[#159E0D] disabled:opacity-40 whitespace-nowrap shrink-0 min-h-[44px]"
        >
          Max
        </button>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {presets.map((preset) => {
          const isSelected = parsed === preset;
          const exceeds = preset > balance;
          return (
            <button
              key={preset}
              type="button"
              disabled={disabled || exceeds}
              onClick={() => onStakeInputChange(String(preset))}
              className={`rounded-lg border py-2 font-mono-tabular text-xs font-bold transition-colors min-h-[40px] whitespace-nowrap ${
                isSelected
                  ? 'border-[#159E0D] bg-[#159E0D] text-white'
                  : 'border-[#E2E7EE] bg-[#F8FAFC] text-[#374151] hover:border-[#159E0D]/60 hover:text-[#159E0D]'
              } disabled:opacity-40`}
            >
              {preset.toLocaleString()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

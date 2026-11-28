import type { DemoConfig, GameId } from '../types';

interface RulesViewProps {
  config: DemoConfig;
  onPlayGame: (game: GameId) => void;
}

export function RulesView({ config, onPlayGame }: RulesViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#111827] sm:text-3xl">
          How to Play & Demo Rules
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#4B5563]">
          All games in Bet Mtaani operate exclusively with virtual Ksh.
          Random outcomes and wallet accounting execute on the server and
          are not independently certified for real-money play.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Spin & Win */}
        <section className="flex flex-col justify-between rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111827]">
              Spin & Win
            </h2>
            <p className="text-sm leading-relaxed text-[#4B5563]">
              Select a whole-number Ksh stake (minimum 10 Ksh) within
              your available balance and spin the wheel. The segment outcome is
              locked server-side before the animation starts.
            </p>
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <p className="font-bold text-[#111827]">Formula</p>
              <p className="font-mono-tabular font-semibold text-[#159E0D]">
                demo_return = floor(stake × multiplier)
              </p>
              <p className="font-mono-tabular text-[#4B5563]">
                net_change = demo_return − stake
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-[#111827]">
                Configured Segments ({config.wheelSegments.length})
              </p>
              <p className="mt-1.5 font-mono-tabular text-xs leading-relaxed text-[#4B5563]">
                {config.wheelSegments.map((s) => s.label).join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onPlayGame('wheel')}
            className="mt-6 rounded-lg bg-[#159E0D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#12850B] min-h-[44px]"
          >
            Open Spin & Win
          </button>
        </section>

        {/* Ndege Mtaani */}
        <section className="flex flex-col justify-between rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111827]">
              Ndege Mtaani
            </h2>
            <p className="text-sm leading-relaxed text-[#4B5563]">
              Choose a Ksh stake (minimum 10 Ksh) and optional auto
              cash-out threshold (minimum 1.01×). A crash point is generated and
              kept server-side before takeoff. Cash out before it flies away.
            </p>
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <p className="font-bold text-[#111827]">Formula & Integrity</p>
              <p className="font-mono-tabular font-semibold text-[#159E0D]">
                demo_return = floor(stake × cashout_multiplier)
              </p>
              <p className="text-[#4B5563]">
                Cash-out and flight settlement are mutually exclusive. Each round
                can only settle once.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onPlayGame('crash')}
            className="mt-6 rounded-lg bg-[#159E0D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#12850B] min-h-[44px]"
          >
            Open Ndege Mtaani
          </button>
        </section>

        {/* Lucky Lotto */}
        <section className="flex flex-col justify-between rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111827]">
              Lucky Lotto
            </h2>
            <p className="text-sm leading-relaxed text-[#4B5563]">
              Select 5 unique integers between 1 and 30 (or use Quick Pick). The
              draw generates 5 unique numbers in the same range and awards Ksh
              rewards based on matches.
            </p>
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3.5 text-xs space-y-1">
              <p className="font-bold text-[#111827]">
                Reward Table (Entry:{' '}
                {config.lottoEntryCost === 0
                  ? 'Free'
                  : `${config.lottoEntryCost} Ksh`}
                )
              </p>
              {[0, 1, 2, 3, 4, 5].map((m) => (
                <div
                  key={m}
                  className="flex justify-between font-mono-tabular text-[#4B5563]"
                >
                  <span>{m} matches</span>
                  <span className="font-semibold text-[#111827]">
                    {(config.lottoRewardTable[m] ?? 0).toLocaleString()} Ksh
                  </span>
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onPlayGame('lotto')}
            className="mt-6 rounded-lg bg-[#159E0D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#12850B] min-h-[44px]"
          >
            Open Lucky Lotto
          </button>
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-[#E2E7EE] bg-white p-6 shadow-xs">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111827]">
              Virtual Football
            </h2>
            <p className="text-sm leading-relaxed text-[#4B5563]">
              Server-scheduled matches run for {config.football.durationSeconds} seconds.
              Pick home win, draw, or away win before kickoff. In-play picks are{' '}
              {config.football.inPlayEnabled ? 'enabled' : 'disabled'}; when enabled,
              markets close {config.football.marketCutoffSeconds} seconds before full-time.
            </p>
            <div className="rounded-lg border border-[#E2E7EE] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
              <p className="font-bold text-[#111827]">Server settlement</p>
              <p className="text-[#4B5563]">
                The result and goal timeline are generated and saved by the server before
                kickoff. Events reveal on the synchronized match clock; accepted virtual
                bets settle once the final score is locked.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onPlayGame('football')}
            className="mt-6 rounded-lg bg-[#159E0D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#12850B] min-h-[44px]"
          >
            Open Virtual Football
          </button>
        </section>
      </div>
    </div>
  );
}

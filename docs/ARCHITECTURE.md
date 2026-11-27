# SpinX Games — Technical Architecture

## 1. Overview
SpinX Games is structured as a local-first React + TypeScript + Vite single-page application. All game rules, random generation, stake validation, and ledger accounting live in pure, isolated TypeScript modules separate from React UI components.

---

## 2. Folder Layout

```text
spinx-games/
  index.html
  package.json
  README.md
  docs/
    GAME_RULES.md
    ARCHITECTURE.md
  src/
    App.tsx                   # Top-level routing, state orchestration, modals, banners
    main.tsx                  # React DOM entry point
    index.css                 # Tailwind CSS v4 + design token imports + reduced motion
    styles/
      tokens.css              # Palette & font CSS custom properties
    types/
      index.ts                # Shared domain types
    utils/
      random.ts               # Web Crypto uniform float & unique ID generation
      soundFx.ts              # Optional Web Audio API synthesized chimes
      useReducedMotion.ts     # System + user reduced-motion hook
    wallet/
      demoLedger.ts           # Ledger entry builder & balance integrity verifier
      demoWallet.ts           # Stake validation, atomic instant & multi-step settlement
      wallet.test.ts          # Unit tests for wallet & ledger invariants
    games/
      wheel/
        WheelGame.tsx         # SVG prize wheel UI
        wheelEngine.ts        # Spin outcome & segment validation
        wheelEngine.test.ts
      crash/
        CrashGame.tsx         # SVG flight stage & frame loop
        crashEngine.ts        # Crash state machine & monotonic growth curve
        crashEngine.test.ts
      lotto/
        LottoGame.tsx         # 1-30 grid & draw comparison UI
        lottoEngine.ts        # Selection validation, Fisher-Yates draw & reward table
        lottoEngine.test.ts
    storage/
      demoStorage.ts          # Safe localStorage persistence & Crash recovery
    components/
      Header.tsx              # 3-zone sticky top navigation bar
      Footer.tsx              # Quiet footer links
      GameTabs.tsx            # Game mode switcher
      LobbyView.tsx           # Landing screen & game cards
      StakeSelector.tsx       # Reusable stake input & quick presets
      ResultMessage.tsx       # Accessible live-region outcome banner
      ActivityTable.tsx       # Filterable round history & append-only ledger inspector
      RulesView.tsx           # In-app rules documentation
      ResponsiblePlayNotice.tsx
      ResponsiblePlayView.tsx # Session timer, break reminders, pause lock, sound/motion
      ConfigView.tsx          # Local demo configuration & change audit log
      ResetConfirmModal.tsx   # Accessible confirmation dialog
```

---

## 3. State & Data Flow

1. **Isolated Engines:**
   - `wheelEngine.ts`, `crashEngine.ts`, and `lottoEngine.ts` have zero React dependencies and accept an injectable `randomFn` for deterministic unit testing.
   - Animations (`WheelGame` CSS rotation, `CrashGame` `requestAnimationFrame` trajectory) are purely visual; outcomes are computed by the engines before animation completes.
2. **Wallet & Ledger Integrity:**
   - Displayed wallet balance is always reconciled against `computeBalanceFromLedger(ledger)` (`sum(ledger.amount)`).
   - `recordInstantRound` (Wheel, Lotto) and `reserveRoundStake` + `settleReservedRound` (Crash) enforce `roundId` idempotency so rapid clicks or duplicate calls cannot double-deduct or double-credit.
3. **Crash Refresh Recovery:**
   - Active Crash rounds are stored in `spinx_active_crash_round_v1` (`localStorage`) with their `startedAtMs` timestamp and pre-generated `crashPoint`.
   - On page reload, `CrashGame` evaluates `Date.now() - startedAtMs` via `evaluateCrashTick`. If the crash point or auto cash-out passed while away, it settles the round immediately; otherwise it resumes the flight seamlessly.

---

## 4. Phase 3 Backend Readiness

When transitioning from a local browser demo to a multi-user local backend (Node.js + Express + SQLite):
- Move `wheelEngine`, `crashEngine`, `lottoEngine`, and `demoWallet` behind server API endpoints (`/api/games/*`).
- Replace `localStorage` persistence in `demoStorage.ts` with database transactions and an append-only SQL ledger table.
- Keep server timestamps authoritative for Crash round evaluation and require idempotency keys on every stake/cash-out request.

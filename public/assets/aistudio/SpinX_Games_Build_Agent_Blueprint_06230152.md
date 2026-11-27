# SPINX GAMES

## Product Blueprint & Build-Agent Implementation Specification

**Version:** 1.0\
**Date:** 27 November 2026\
**Project type:** Local-first, browser-based, multi-game entertainment
platform\
**Initial operating mode:** Virtual credits only; no real-money gambling

------------------------------------------------------------------------

## 0. Instructions for the Building Agent / LLM

You are the senior product engineer, software architect, UI/UX designer
and implementation agent for **SpinX Games**.

Your task is to turn this blueprint into a reliable, maintainable,
locally runnable web application. Treat this document as the source of
truth.

### Non-negotiable constraints

1.  Build and test a **virtual-credit demonstration product only**.
2.  Do not implement real-money wagering, deposits, withdrawals, cash
    prizes, payment gateways, M-Pesa, crypto payments, or conversion of
    virtual credits into money or goods.
3.  Do not present the product as a licensed gambling operator.
4.  Do not add real-money functionality behind a hidden switch, feature
    flag, admin toggle or unfinished endpoint.
5.  Keep game outcomes on the server when a backend is introduced. The
    browser must never be trusted to determine balances, payouts or
    authoritative game results.
6.  Make the project runnable on a Windows laptop with free tools and
    clear setup instructions.
7.  Use free/open-source dependencies where practical. Do not require a
    paid API, hosted database or paid account for local development.
8.  Do not claim that a game is mathematically fair or independently
    certified unless that has actually been verified and documented.
9.  Include responsible-play messaging and session controls even in the
    demo.
10. If a requirement is ambiguous, document the assumption and ask
    before implementing anything that changes the legal, financial or
    product scope.

### Expected working style

-   Inspect the existing project before replacing files.
-   Implement in small, testable phases.
-   Keep code readable and modular.
-   Explain each setup command for a beginner.
-   Add tests for game rules, balance changes and edge cases.
-   Never silently discard existing work.
-   At each milestone, report: files changed, features completed, tests
    run, known limitations and exact run instructions.

------------------------------------------------------------------------

# 1. Product Overview

## 1.1 Working name

**SpinX Games** (provisional; branding can be changed later).

## 1.2 Product vision

A polished, mobile-friendly gaming website that brings three casual
chance-based game experiences into one simple interface:

-   Spin & Win --- animated prize wheel.
-   Crash --- rising multiplier / airplane-style game.
-   Lucky Lotto --- pick-number draw game.

The first release is a **local demonstration platform** using
non-transferable virtual credits. Its purpose is to validate the user
experience, game rules, interface and software architecture.

## 1.3 Target users

-   Primary: people testing the local demo on a laptop or mobile
    browser.
-   Secondary: product owner / administrator configuring demo settings
    and reviewing demo activity.
-   No public real-money player audience is in scope for this version.

## 1.4 Product principles

-   Mobile-first, responsive and quick to understand.
-   Premium dark visual identity with restrained gold and cyan accents.
-   Clear rules before play.
-   Visible demo-credit balance and transaction history.
-   Accessible controls and readable contrast.
-   No misleading promises, guaranteed winnings or income claims.
-   Transparent demo status and responsible-play reminders.

------------------------------------------------------------------------

# 2. Scope

## 2.1 Included in the demo MVP

-   Responsive landing page and game lobby.
-   Three playable games.
-   Virtual-credit balance.
-   Demo credit reset.
-   Game result and session history.
-   Basic local persistence for the demo.
-   Game instructions and visible rules.
-   Responsible-play notice and session controls.
-   Local run instructions and basic tests.

## 2.2 Explicitly excluded

-   Real-money bets or stakes.
-   Deposits, withdrawals, cash-outs to payment services or M-Pesa.
-   Payment processing or payment provider integrations.
-   Cash or goods prizes.
-   Real-money wallet or stored-value account.
-   Public registration, identity verification or production player
    accounts.
-   Affiliate/referral commissions.
-   Jackpot funding or pooled player funds.
-   Any operational functionality that would facilitate unlicensed
    gambling.

## 2.3 Future research only --- not implementation authorization

A later, separately approved project may research whether a regulated
product is legally possible. Before any such implementation, obtain
specialist Kenyan legal advice, confirm current licensing and regulatory
requirements with the relevant authorities, and obtain payment-provider
approval. This blueprint does not grant legal permission to operate
gambling or lottery products.

------------------------------------------------------------------------

# 3. User Experience and Navigation

## 3.1 Main navigation

-   Brand/logo: SpinX Games.
-   Games.
-   Activity / History.
-   How to Play / Rules.
-   Responsible Play.
-   Demo wallet indicator.

## 3.2 Main screens

1.  **Landing / Lobby**
    -   Brand statement.
    -   Demo-only disclosure.
    -   Three game cards.
    -   Link to rules and responsible-play information.
2.  **Game screen**
    -   Game title and instructions.
    -   Virtual credit balance.
    -   Stake selector using demo credits.
    -   Main game interaction.
    -   Result feedback.
    -   Link to game rules.
3.  **Activity**
    -   Game name.
    -   Timestamp.
    -   Demo stake.
    -   Result.
    -   Virtual-credit change.
    -   Updated demo balance.
4.  **Responsible Play**
    -   Explain that credits have no cash value.
    -   Encourage breaks.
    -   Optional demo session timer and play reminders.
    -   Reset/stop controls.
5.  **Admin / Local Configuration (later MVP phase)**
    -   Local-only configuration of demo parameters.
    -   View recent demo rounds and errors.
    -   Reset demo data.
    -   No ability to create cash value or enable payments.

## 3.3 Primary user journey

1.  User opens the local website.
2.  User sees clear "Virtual credits only --- demo" notice.
3.  User enters the game lobby.
4.  User selects one of the three games.
5.  User reads the rules and selects a demo stake or numbers.
6.  User plays the round.
7.  The game displays the outcome and virtual-credit change.
8.  The activity history records the round.
9.  User can switch games, view history or reset demo credits.

------------------------------------------------------------------------

# 4. Game Specifications

## 4.1 Spin & Win

### Purpose

A simulated wheel game in which a user selects a virtual-credit stake,
spins an animated wheel and receives a result based on a configured
segment.

### Interface

-   Wheel with clearly separated, labelled segments.
-   Pointer fixed at the top.
-   Spin button.
-   Stake selector.
-   Result message.
-   Game rules and demo disclosure.
-   Optional recent-results strip.

### Configurable demo segments

Initial illustrative multiplier set: - 0× - 0.5× - 1× - 1.5× - 2× - 3× -
5× - 10×

These are prototype defaults only. The product owner must be able to
review and change the demo configuration. Do not imply that these
multipliers are a recommended commercial payout model.

### Round flow

1.  Validate that no round is already running.
2.  Validate selected stake is a permitted positive integer and does not
    exceed demo balance.
3.  Reserve/deduct the demo stake.
4.  Generate one result using the game engine.
5.  Animate the wheel to the corresponding segment.
6.  Display the result and calculated demo return.
7.  Update the demo ledger and activity history.
8.  Re-enable the spin control.

### Calculation

`demo_return = floor(demo_stake × selected_multiplier)`

`net_change = demo_return − demo_stake`

### Edge cases

-   Insufficient demo credits.
-   Double-click / repeated spin attempts.
-   User refreshes during animation.
-   Animation ends but result was already recorded.
-   Invalid or missing stake.
-   Reduced motion preference.
-   No negative balance.

The authoritative outcome and ledger update must be atomic once a
backend exists.

------------------------------------------------------------------------

## 4.2 Crash / Aviator-style demo

### Purpose

A simulated multiplier increases during a round. A player can cash out
using virtual credits before a pre-generated crash point.

### Interface

-   Dark flight-stage display.
-   Plane/flight animation.
-   Large multiplier.
-   Demo stake selector.
-   Optional auto cash-out selector.
-   Start round button.
-   Cash-out button.
-   Round status and result message.
-   Rules and demo notice.

### Round flow

1.  User chooses a demo stake.
2.  Validate stake and balance.
3.  Generate and store the round's crash point before the animation
    begins.
4.  Deduct the demo stake.
5.  Start the multiplier animation.
6.  Allow manual cash-out while the round is active.
7.  If auto cash-out is enabled, trigger at the configured threshold
    only if the threshold is reached before the crash point.
8.  If the crash point is reached first, end the round and record the
    lost demo stake.
9.  Record the result exactly once.

### Demo calculation

`demo_return = floor(demo_stake × cashout_multiplier)`

`net_change = demo_return − demo_stake`

### Integrity requirements

-   A round has a unique ID.
-   A round can only be settled once.
-   Cash-out and crash settlement must be mutually exclusive.
-   Server time is authoritative when backend is introduced.
-   Client animation is presentation only; it must not determine the
    result.
-   Prevent double cash-out, replay and stale requests.
-   Record generated crash point and settlement in an audit record for
    demo debugging.

### Edge cases

-   Cash-out and crash happen at nearly the same time.
-   Browser tab is backgrounded.
-   User refreshes during an active round.
-   Connection interruption.
-   Duplicate request.
-   Auto cash-out threshold is invalid or below the minimum.
-   User has insufficient demo credits.

------------------------------------------------------------------------

## 4.3 Lucky Lotto

### Purpose

A number-selection draw game for demonstration and entertainment using
virtual credits only.

### Initial demo rules

-   Choose exactly 5 unique numbers from 1--30.
-   A draw selects 5 unique numbers from the same range.
-   Display selected numbers, draw numbers and number of matches.
-   Award demo credits according to a clearly visible demo reward table.

### Illustrative demo reward table

    Matches      Demo return
  --------- ----------------
          0        0 credits
          1        0 credits
          2      100 credits
          3      500 credits
          4    2,500 credits
          5   10,000 credits

These are sample values for testing only and must be labelled as demo
rewards.

### Round flow

1.  User selects five unique numbers or uses Quick Pick.
2.  Validate exactly five unique integers from 1--30.
3.  If the demo has an entry cost configured, validate and deduct the
    demo cost. For the simplest first build, the product owner may
    choose a zero-cost demo draw.
4.  Generate five unique draw numbers.
5.  Compare selections to draw.
6.  Display matching numbers and match count.
7.  Apply the demo reward table.
8.  Record round and ledger entries.

### Edge cases

-   Fewer or more than five selections.
-   Duplicate selection.
-   Out-of-range number.
-   Repeated draw request.
-   Refresh or network interruption.
-   No prize.
-   Ensure each draw contains unique numbers.

------------------------------------------------------------------------

# 5. Demo Wallet and Ledger

## 5.1 Wallet rules

-   Initial demo balance: 10,000 credits.
-   Credits are fictional, non-transferable and have no monetary value.
-   No deposit, withdrawal, conversion or cash redemption.
-   Demo balance cannot be negative.
-   Reset action restores the initial demo balance and clears demo
    history after confirmation.

## 5.2 Ledger

Do not treat a displayed balance as the source of truth. Maintain a
transaction history with: - Transaction ID. - Game round ID. -
Timestamp. - Transaction type (demo stake, demo return, reset). - Amount
(positive or negative). - Balance after transaction. - Description.

For the browser-only prototype, local browser storage is acceptable as
temporary demo persistence. For a backend build, use database
transactions and an append-only ledger. Never rely on browser
localStorage for authoritative balances.

## 5.3 Reconciliation

After each settled round:
`current_balance = previous_balance + sum(ledger_entries_for_round)`

Test that the displayed balance always matches the ledger-derived
balance.

------------------------------------------------------------------------

# 6. Visual Design System

## 6.1 Art direction

Premium, modern gaming interface. Dark navy/near-black background,
refined gold highlights, cyan secondary accents, subtle gradients and
restrained glow effects. Avoid cluttered, low-quality casino templates.

## 6.2 Initial design tokens

-   Background: `#0B0E16`
-   Primary panel: `#131827`
-   Secondary panel: `#1A2133`
-   Main text: `#F5F6FB`
-   Muted text: `#9CA7BD`
-   Gold accent: `#F5C76A`
-   Cyan accent: `#72E2DC`
-   Border: `#293249`

## 6.3 Typography

-   Headings: Space Grotesk or a locally bundled equivalent.
-   Body: DM Sans or a locally bundled equivalent.
-   Use system fallbacks so the application remains usable without
    internet access.

## 6.4 Components

-   Header and navigation.
-   Brand mark.
-   Demo wallet display.
-   Game tabs/cards.
-   Primary and secondary buttons.
-   Stake selectors.
-   Wheel component.
-   Crash-stage component.
-   Lotto number selector and draw balls.
-   Result banners.
-   Activity table.
-   Responsible-play notice.
-   Confirmation dialog for reset.

## 6.5 Responsive requirements

-   Desktop: wide lobby and two-column game panels.
-   Tablet: reduce spacing and maintain readable controls.
-   Mobile: single-column game layout, large touch targets and no
    horizontal overflow.
-   Test at 360px, 390px, 768px, 1024px and 1440px widths.

## 6.6 Accessibility

-   Keyboard-accessible buttons and number selection.
-   Visible focus indicators.
-   Sufficient text/background contrast.
-   Do not communicate results by colour alone.
-   Respect `prefers-reduced-motion`.
-   Provide text result announcements for screen readers.
-   Avoid flashing effects.

------------------------------------------------------------------------

# 7. Technical Architecture

## 7.1 Preferred implementation strategy

Start with a simple local-first frontend. Add a backend only after the
game rules and UI are stable.

### Suggested stack

-   Frontend: React + Vite + TypeScript.
-   Styling: CSS modules or plain CSS with design tokens.
-   Backend (Phase 2): Node.js + Express or Fastify + TypeScript.
-   Database (Phase 2): SQLite for local development; PostgreSQL only
    if/when a hosted multi-user deployment is justified.
-   Testing: Vitest for unit tests; Playwright for browser end-to-end
    tests.
-   Version control: Git and GitHub.
-   Editor: Visual Studio Code.

Use stable, actively maintained releases at build time. Verify current
compatibility rather than hardcoding outdated versions.

## 7.2 Local-first architecture

For the initial MVP: - Run in a modern browser. - No external API
dependency. - Store demo-only balance and history locally. - Keep game
logic in isolated modules, not embedded in UI components. - Provide a
reset-demo-data action. - Make the project work offline after
dependencies are installed, where practical.

## 7.3 Backend architecture for a later demo phase

If multiple local users or cross-device persistence are required: - REST
API or typed RPC layer. - Authentication with secure password hashing. -
Server-side game engine. - Database-backed demo ledger. - Round state
machine. - Rate limiting and input validation. - Structured logs and
audit trail. - Role-based access for local admin tools.

Even in a multi-user demo, do not add payment or cash-prize features.

## 7.4 Suggested folder structure

``` text
spinx-games/
  README.md
  package.json
  index.html
  src/
    app/
      App.tsx
      routes.tsx
    components/
      Header.tsx
      DemoWallet.tsx
      GameTabs.tsx
      ResultMessage.tsx
      ActivityTable.tsx
      ResponsiblePlayNotice.tsx
    games/
      wheel/
        WheelGame.tsx
        wheelEngine.ts
        wheelEngine.test.ts
      crash/
        CrashGame.tsx
        crashEngine.ts
        crashEngine.test.ts
      lotto/
        LottoGame.tsx
        lottoEngine.ts
        lottoEngine.test.ts
    wallet/
      demoLedger.ts
      demoWallet.ts
      wallet.test.ts
    styles/
      tokens.css
      global.css
    storage/
      demoStorage.ts
    types/
      index.ts
  tests/
    e2e/
  docs/
    GAME_RULES.md
    ARCHITECTURE.md
```

------------------------------------------------------------------------

# 8. Security, Reliability and Fairness

Although the first build is a local demo, design with good engineering
practice.

-   Validate all input.
-   Avoid unsafe HTML injection.
-   Do not store secrets in frontend code.
-   Never trust client-supplied balance, stake, multiplier or result.
-   Use cryptographically secure server-side randomness if a backend
    game engine is added.
-   Use atomic round settlement.
-   Prevent replay and duplicate requests with idempotency keys.
-   Log important state transitions.
-   Handle errors without corrupting the demo balance.
-   Add tests for boundary cases.
-   Clearly label random demo outcomes as simulations; do not claim
    independent fairness certification.

For any future regulated product, commission independent security and
game fairness audits. Do not use this document as a compliance
certification.

------------------------------------------------------------------------

# 9. Admin and Configuration

## 9.1 Local admin tools --- optional after MVP

-   View recent demo rounds.
-   View recent ledger entries.
-   Reset demo data.
-   Change demo wheel segment labels/multipliers.
-   Change demo lotto reward table.
-   Change initial demo credit balance.
-   View application health and errors.

## 9.2 Guardrails

-   Admin changes affect demo configuration only.
-   Log each configuration change.
-   Do not create an admin control to enable real-money play.
-   Do not add payment credentials, payment endpoints or cash prize
    configuration.

------------------------------------------------------------------------

# 10. Testing and Acceptance Criteria

## 10.1 General

-   App launches locally using documented steps.
-   No paid account or API key is required.
-   No browser console errors during normal gameplay.
-   Mobile layout has no horizontal overflow.
-   Game buttons disable during active rounds where appropriate.
-   Demo wallet persists on refresh.
-   Reset returns wallet to 10,000 credits and clears history after
    confirmation.
-   Every completed game creates one activity record.
-   Invalid inputs show helpful messages.

## 10.2 Spin & Win

-   Stake cannot exceed current balance.
-   Wheel animates to the result selected by game logic.
-   Correct demo return is calculated.
-   Rapid repeated clicks cannot create multiple rounds.
-   Result is recorded once.

## 10.3 Crash

-   Round crash point is established before the animation.
-   Multiplier increases monotonically during the round.
-   Cash-out is disabled outside an active round.
-   Crash and cash-out cannot both settle the same round.
-   Auto cash-out is respected.
-   No duplicate payout.
-   Balance cannot become negative.

## 10.4 Lotto

-   Exactly five unique numbers required.
-   All selected numbers are between 1 and 30.
-   Draw contains five unique numbers.
-   Match count is correct.
-   Reward matches the configured demo table.
-   Repeated clicks cannot settle the same draw twice.

## 10.5 Delivery checklist

-   Source code included.
-   README with Windows setup instructions.
-   `.env.example` only if environment variables are needed; no secrets.
-   Tests included and passing.
-   Clear demo-only notice.
-   Known limitations documented.
-   No real-money or payment code.

------------------------------------------------------------------------

# 11. Development Roadmap

## Phase 1 --- Runnable frontend demo

Deliver: - Lobby and responsive design. - Three games. - Virtual
wallet. - Session history. - Local persistence. - Responsible-play
notice. - README and launch instructions.

**Definition of done:** A beginner can extract the project and launch it
locally by following the README.

## Phase 2 --- Code quality and test coverage

Deliver: - Modular game engines. - Unit tests. - End-to-end tests. -
Accessibility and responsive checks. - Error handling. - Reduced-motion
support.

**Definition of done:** Core game and wallet tests pass; known edge
cases are handled.

## Phase 3 --- Local backend demo (optional)

Deliver: - Local Node backend. - SQLite database. - Demo user accounts
if genuinely needed. - Server-side demo outcomes. - Transactional demo
ledger. - Local admin tools.

**Definition of done:** Multiple local demo users can use isolated
virtual-credit balances, with no payment or cash-prize capability.

## Phase 4 --- Deployment of demo

Deliver: - Static hosting or suitable free-tier hosting. - Environment
and build documentation. - HTTPS where provided by host. - Backup and
recovery instructions. - Privacy notice appropriate to the demo.

**Definition of done:** Demo can be accessed online without enabling
real-money gambling.

## Phase 5 --- Separate legal and commercial feasibility review

This is a research gate, not a coding phase. Obtain professional advice
on applicable Kenyan laws, licences, consumer protection, data
protection, tax, age restrictions, advertising, payment-provider rules
and any lottery-specific requirements. Do not proceed to real-money
functionality without documented approvals.

------------------------------------------------------------------------

# 12. Laptop Setup Instructions

## Simplest first version

If using the existing static starter: 1. Download and extract the
project ZIP. 2. Open the folder. 3. Double-click `index.html`. 4. Use
Chrome, Edge or Firefox. 5. The app uses local browser storage for the
demo wallet and activity.

## React/Vite version

1.  Install Node.js LTS from the official Node.js website.
2.  Install Visual Studio Code.
3.  Open the project folder in VS Code.
4.  Open Terminal → New Terminal.
5.  Run `npm install`.
6.  Run `npm run dev`.
7.  Open the local URL printed by Vite (usually
    `http://localhost:5173`).

The agent must provide exact commands and troubleshoot Windows
PowerShell execution policy or PATH issues if encountered. Do not
require the user to buy hosting or a domain for local development.

------------------------------------------------------------------------

# 13. Required Deliverables from the Building Agent

Produce these deliverables in order:

1.  **Working source project** with the folder structure described
    above.
2.  **README.md** with beginner-friendly Windows setup and
    troubleshooting.
3.  **GAME_RULES.md** explaining all three demo games and calculations.
4.  **ARCHITECTURE.md** describing components, data flow and state
    handling.
5.  **Automated tests** for game engines and demo wallet.
6.  **Responsive UI** matching the design direction.
7.  **Demo-only safety disclosures** visible in the application.
8.  **A short handover report** listing what works, what is incomplete
    and how to run it.

Do not return only mockups, screenshots, a Figma design or pseudo-code.
The primary deliverable is a working, runnable application with source
code.

------------------------------------------------------------------------

# 14. Master Build Prompt

Copy the following prompt into the building agent after attaching this
blueprint:

> Read the attached **SpinX Games Product Blueprint & Build-Agent
> Implementation Specification** completely before coding.
>
> Act as a senior full-stack engineer and product designer. First
> inspect the existing project files, if provided. Then produce a
> concise implementation plan and identify any blockers. Build the
> product in milestones, starting with the local-first virtual-credit
> MVP.
>
> The product must include Spin & Win, Crash/Aviator-style demo and
> Lucky Lotto, a virtual-credit wallet, session history, responsive
> premium dark UI, visible game rules and responsible-play messaging.
>
> Keep all functionality virtual-credit only. Do not implement deposits,
> withdrawals, M-Pesa, payment processing, real-money wagering, cash
> prizes or conversion of credits into value. Do not create hidden or
> unfinished payment functionality.
>
> Make the application runnable on a Windows laptop using free tools.
> Include source code, setup instructions, tests and documentation.
> Prefer React, Vite and TypeScript for a maintainable build; use a
> simpler stack only if there is a clear reason and document it.
>
> Implement game logic as separate tested modules. Prevent duplicate
> round settlement, invalid stakes, negative balances and inconsistent
> ledger updates. Keep UI animation separate from authoritative game
> outcomes. If a backend is added, game outcomes and wallet changes must
> be server-authoritative.
>
> Work incrementally. After each milestone, run the relevant tests and
> report the exact files changed, test results, limitations and how I
> can run the latest version. Do not stop at a visual mockup: deliver a
> working application.
>
> Follow the blueprint as the source of truth. Ask before making changes
> to scope, game rules or any legal/financial functionality.

------------------------------------------------------------------------

# 15. Project Status and Assumptions

At the time this blueprint was prepared: - A simple static starter
prototype has been generated separately. - The working product name is
provisional. - Initial virtual wallet balance is 10,000 credits. - Lotto
selection is five numbers from 1--30. - Initial wheel multipliers and
lotto demo rewards are illustrative defaults. - No final brand identity,
logo or domain has been approved. - No backend, public user accounts,
payment integration or production deployment is included in the initial
starter.

**End of specification.**

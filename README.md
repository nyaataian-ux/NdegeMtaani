# SpinX Games (Virtual-Credit Demonstration Platform)

**Important Notice:** SpinX Games is a **local-first, virtual-credit entertainment demonstration**. Virtual credits have **no monetary value**, cannot be transferred, and cannot be deposited, withdrawn, or redeemed for cash or prizes. No payment gateways, M-Pesa, or real-money wagering features exist in this project.

---

## Features Implemented

- **Lobby & Navigation:** Responsive dark-mode UI with clear demo disclosures, game cards, and direct navigation to rules and responsible-play tools.
- **Spin & Win:** Animated SVG prize wheel with 8 configurable multiplier segments (`0×` through `10×`), pre-determined round outcomes, floored virtual-credit returns, and reduced-motion support.
- **Crash:** Simulated rising flight multiplier with pre-generated crash point, live trajectory stage, manual cash-out, optional auto cash-out threshold, mutually exclusive settlement, and mid-round refresh recovery.
- **Lucky Lotto:** Interactive 1–30 number board (pick 5 unique numbers or Quick Pick), simulated 5-number draw, match highlighting, and configurable demo reward table.
- **Virtual Football:** Multiple server-scheduled leagues with 60-second default matches, synchronized countdowns, a moving tactical pitch and 4-3-3 line-ups, server-timed commentary and live match statistics, results-based league standings, configurable 1X2 pre-match/in-play markets, time-revealed events, a configurable post-match break, persistent results, and automatic virtual-credit bet settlement/recovery.
- **Demo Wallet & Append-Only Ledger:** Starts at `10,000` virtual credits, prevents negative balances and duplicate round settlements, persists locally in `localStorage`, and reconciles displayed balance against ledger entries.
- **Responsible Play & Local Config:** Session timer, configurable break reminders, pause-for-break lock, synthesized sound/reduced-motion toggles, and local demo parameter editor.
- **Admin-Managed Lobby Ads:** Configure, enable, and disable eight lobby campaign slots with headline, description, image, and safe HTTPS/site-relative click-through URLs. Ad slots are display-only; there is no ad network, scheduling, tracking, or payment integration.

---

## Windows Laptop Setup Instructions (Step-by-Step)

You only need free tools to run SpinX Games locally:

1. **Install Node.js LTS:**
   - Download and install the **LTS** version of Node.js from [https://nodejs.org](https://nodejs.org).
   - Keep the default option selected to add Node.js and `npm` to your Windows `PATH`.
2. **Install Visual Studio Code (recommended editor):**
   - Download from [https://code.visualstudio.com](https://code.visualstudio.com).
3. **Open the project folder in VS Code:**
   - Extract or clone this repository, then choose **File → Open Folder...** in VS Code and select the project root folder.
4. **Open a Terminal in VS Code:**
   - Click **Terminal → New Terminal** in the top menu.
5. **Install project dependencies:**
   ```powershell
   npm install
   ```
   *(Downloads React, Vite, TypeScript, Tailwind CSS, and Vitest into `node_modules`.)*
6. **Start the local development server:**
   ```powershell
   npm run dev
   ```
7. **Open in your browser:**
   - Hold `Ctrl` and click the local URL printed in the terminal (e.g. `http://localhost:3000`) in Chrome, Edge, or Firefox.

---

## Running Automated Tests & Checks

- **Run unit tests (Vitest):**
  ```powershell
  npm test
  ```
- **Type-check the TypeScript codebase:**
  ```powershell
  npm run lint
  ```
- **Create a production static build:**
  ```powershell
  npm run build
  ```

---

## Windows Troubleshooting

- **PowerShell says `"npm.ps1 cannot be loaded because running scripts is disabled"`:**
  - Either switch the VS Code terminal profile to **Command Prompt (`cmd`)** using the `+` dropdown in the terminal panel, **or** run:
    ```powershell
    Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
    ```
- **`node` or `npm` is not recognized:**
  - Close and reopen VS Code after installing Node.js so it picks up the updated Windows `PATH`.
- **Port 3000 is already in use:**
  - Run Vite on another port temporarily:
    ```powershell
    npx vite --port 5173
    ```

---

## Known Limitations (Phase 1 & 2 Local Demo)

- **Browser-local state:** Demo wallet balances, activity records, and configuration changes are stored in your browser's `localStorage` (`spinx_demo_wallet_v1`, `spinx_demo_config_v1`). Clearing browser site data resets the demo.
- **No backend / multi-user accounts:** Because this is a local-first MVP without a server, outcomes are simulated in the browser using `crypto.getRandomValues` and isolated engine modules. A future Phase 3 backend would move game engines and ledger persistence to a server with SQLite/PostgreSQL.
- **No fairness certification:** Random demo outcomes are software simulations only and are not independently certified.

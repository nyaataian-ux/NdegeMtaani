# SpinX Games — Demo Game Rules & Calculations

> **Disclaimer:** All games in SpinX Games operate exclusively with non-transferable virtual credits for demonstration and UX testing. Random outcomes are simulated locally and are not independently certified. No real money or cash prizes are involved.

---

## 1. Demo Wallet Rules

- **Starting Balance:** `10,000` virtual credits (configurable locally in **Demo Config**).
- **Non-Negative Balance:** No game can deduct more credits than the current reconciled ledger balance.
- **Ledger Reconciliation:** Every stake, return, and reset appends an entry to the demo ledger. At all times:
  `current_balance = sum(all_ledger_entries)`
- **Reset:** Confirming a reset restores the configured initial balance and clears session activity history.

---

## 2. Spin & Win

### Rules
1. Select a positive whole-number demo stake (`>= 1` and `<= balance`).
2. Press **Spin Wheel**.
3. The wheel engine selects one segment before the animation begins.
4. The wheel animates smoothly to land on the selected segment under the top pointer.

### Illustrative Default Segments
`0×`, `0.5×`, `1×`, `1.5×`, `2×`, `3×`, `5×`, `10×`

### Calculation
- `demo_return = floor(demo_stake × selected_multiplier)`
- `net_change = demo_return - demo_stake`

---

## 3. Crash

### Rules
1. Choose a positive whole-number demo stake (`>= 1` and `<= balance`).
2. Optionally enable **Auto Cash-Out** and set a target multiplier (`>= 1.01×`).
3. Press **Start Round**. A simulated crash point (`>= 1.00×`) is generated and locked before the flight animation begins, and the demo stake is reserved.
4. While the round is **IN FLIGHT**, press **Cash Out** before the crash point is reached—or let Auto Cash-Out settle automatically if your threshold is strictly lower than the crash point.
5. If the crash point is reached first, the round settles as **CRASHED** and the reserved demo stake is lost.
6. Cash-out and crash settlement are **mutually exclusive**; a round can settle only once.

### Calculation
- If cashed out:
  - `demo_return = floor(demo_stake × cashout_multiplier)`
  - `net_change = demo_return - demo_stake`
- If crashed:
  - `demo_return = 0`
  - `net_change = -demo_stake`

---

## 4. Lucky Lotto

### Rules
1. Select **5 unique whole numbers** between `1` and `30` (or click **Quick Pick**).
2. Confirm the configured demo entry cost (default: `0 credits`, free demo draw).
3. Press **Run Demo Draw** to generate 5 unique draw numbers from `1` to `30`.
4. Your selection is compared against the drawn numbers and rewarded using the demo reward table.

### Illustrative Demo Reward Table
| Matches | Demo Return |
| :--- | :--- |
| 0 | 0 credits |
| 1 | 0 credits |
| 2 | 100 credits |
| 3 | 500 credits |
| 4 | 2,500 credits |
| 5 | 10,000 credits |

- `net_change = demo_return - entry_cost`

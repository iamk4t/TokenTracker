# Token Tracker — Full Feature Guide

Detailed documentation for every view, quota source, token estimate calculation, and setting in Token Tracker (OpenCode Rune Desktop plugin, GUI contract `1.22`).

[← Back to README](../README.md)

---

## Inline UI Slots

### Header pill (`session.header`)
Shows the live cumulative session total (and cost when reported). Click to open or close the Token Tracker side panel.

<p>
  <img src="screenshots/header-pill.png" alt="Token Tracker header pill showing session total and cost" width="360">
</p>

### Per-message footer (`session.message.footer`)
Shows a compact live token count, prompt cache hit rate, and cost when reported directly below each model reply. Hover over **Details** for a short summary, or open it with the mouse or keyboard for the full breakdown: uncached input, output, thinking, cache read/write, total, cost, and step count.

During an active reply, live output and thinking counts are character-based estimates (`~`, ~4 chars/token) until the step finishes. The cache hit rate uses only reported prompt usage. It divides cache-read tokens by all prompt tokens (uncached input, cache reads, and cache writes). It shows `0% cached` when there are prompt tokens but no cache hits, and is omitted until prompt usage is available.

<p>
  <img src="screenshots/message-footer.png" alt="Token Tracker per-message footer below a model reply" width="360">
</p>

---

## Side Panel (4 Tabs)

The top bar switches between **Limits**, **Session**, **Stats**, and **Options**. The refresh icon spins in place while updates run, and the panel keeps its last readings visible until new data arrives. In wider panels, a badge shows the time since the last provider check. Individual Limits sections show whether their own readings are current.

All text follows your configured OpenCode UI font (with tabular figures for aligned numbers), and provider colors follow T3 Code's palette alongside your active OpenCode theme.

### 1. Limits
Displays live quota windows and wallet balances across every active source, ordered with **Session / 5h** windows above **Weekly** windows:

<p>
  <img src="screenshots/limits.png" alt="Full Limits tab showing quotas, pace forecasts, wallet balance, freshness badges and reset timers" width="340">
</p>

- **OpenCode Go & Console budgets** *(built-in, `/api/experimental/usage/limits`)*
- **ChatGPT · Codex** *(reads live account rate limits via `codex app-server`, with local session snapshots labeled **Snapshot** as a fallback)*
- **Antigravity** *(runs local `agy usage --json` if installed)*
- **DeepSeek wallet balance** *(optional API key stored in your OS keychain; calls `https://api.deepseek.com/user/balance`)*
- **Custom HTTP quota source** *(optional T3 Code `v1` quota JSON endpoint with origin-bound bearer token; supports optional `plan` / `badge` fields per account)*

Each quota bar includes:
- Percentage (or balance) remaining, colored with OpenCode's `status-warning` (`<= 15%`) and `status-danger` (`<= 5%` or exhausted) tokens.
- A vertical **pace marker** cut out with a subtle track gap showing how much window time remains.
- A compact reset countdown, shown beside the value in narrow panels.
- A forecast when at least three fresh readings show that the current pace would hit the limit before reset. It is an estimate based on usage during the current window.

Each configured provider section shows its freshness. **Live** means a recent successful reading, **Snapshot** means Codex history, **Stale** means an older reading or a failed refresh, and **Unavailable** means there is no usable reading. Hover over the badge to see when the last reading succeeded. If a refresh fails, the last successful values stay visible. A passed reset is marked as awaiting an update.

#### How token estimates work
- Hover over the estimate line to see the live local token counts for the window, with and without cache reads.
- **Estimated uncached tokens left** shows **Calculating tokens...** until matched provider readings and local token counts in the same reset window show at least five percentage points of quota use. Estimated capacity is `local token change × 100 ÷ change in percentage points`; remaining tokens are that capacity times the provider's remaining fraction. The plugin saves the last calibrated capacity locally across reloads and resets, applies it to the latest reported percentage, and updates it when a new set of readings supports recalibration. A provider can weight usage differently, and usage elsewhere can affect its percentage, so this is not a provider-reported token limit.
- **Estimated total tokens left** is shown as a second line on every quota card whenever cache reads exist, scaled by your current cache ratio.
- **DeepSeek wallet estimate** divides the USD balance by historical cost per token from priced local usage. It assumes the same model and cache mix.
- **Console budgets** show their reported dollar balance.

### 2. Session

<p>
  <img src="screenshots/session.png" alt="Full Session tab showing totals, token breakdown, context window, context breakdown and recent prompt sizes" width="340">
</p>

- **Hero tiles:** cumulative session total with the prompt cache hit rate, and reported USD cost. The session rate uses summed token counts across the session.
- **Token breakdown:** segmented bar and legend across **Cache read** (`status-success`), **Input** (`status-info`), **Output** (`accent`), **Thinking** (`status-warning`), and **Cache write** (`text-muted`).
- **Context window:** OpenCode's current context estimate (`~`) divided by the model window limit, with the exact last measured prompt shown separately. It refreshes as messages, tool results, and compactions arrive; in-flight generation is displayed separately so it is not counted twice. The expandable buckets are estimates, and the meter shows a compaction marker when available.
- **Recent prompt sizes:** prompt tokens sent to the model and the change from the prior request, newest first. Rows group by turn (one user message and its reply) when the host can reliably group them, otherwise each model request is listed as `Request N`. The first reading for a model or context epoch is labeled `first reading`. A compaction shows saved tokens only when the plugin observed comparable readings on both sides.

### 3. Stats

<p>
  <img src="screenshots/stats.png" alt="Full Stats tab showing range filters, CSV export, daily usage chart, cache hit rate, providers, models and inactive providers" width="340">
</p>

- **Today**, **7 days**, **30 days**, and **All time** filter totals and provider/model breakdowns. Days start at midnight UTC.
- The daily chart switches between tokens and reported USD cost, with compact axis labels such as `1mil` and `1k$`. **Daily values** shows exact figures for each day. The **All time** totals cover the full history, with its chart limited to the last 30 days.
- **Export CSV** saves the selected range to Token Tracker’s local plugin data folder. **Show last export** reveals the file in your file manager. The CSV contains a total row and per-model usage, cache counts, and reported USD cost, with no prompts or credentials.
- Shows the prompt cache hit rate overall and for each provider and model, calculated from summed token counts.
- Groups active connected providers with share percentage, cost, tokens, share bar, and expandable per-model rows.
- Collapses disconnected/inactive providers into a single summary card at the bottom.

### 4. Options

<p>
  <img src="screenshots/options.png" alt="Full Options tab showing keys and sources, display toggles, data and refresh, provider labels and About" width="340">
</p>

- **Keys & sources:** add/update/remove your DeepSeek API key or custom HTTP quota source (with destructive delete confirmation).
- **Display toggles:**
  - **Header pill** — show live session total in top bar.
  - **Message footer** — show token count under replies.
  - **Hide $0.00** — suppress zero cost outside tooltips.
  - **Token estimates** — show `~tokens left` lines on Limits cards, with local token counts in the tooltip.
  - **Thousands separator** — switch between `1.000` and `1,000`.
- **Data & refresh:** choose `1m`, `5m`, or `Off` for scheduled provider checks. When enabled, a burst of recorded usage also triggers a coalesced check on the visible Limits tab. Local usage and context update from session events even with auto-refresh off.
- **Provider labels:** compact single-line rows to customize display names and plan/API badges for Antigravity, ChatGPT · Codex, DeepSeek, OpenCode Go, and any active custom HTTP accounts.
- **About:** installed version and privacy note.

---

## Custom HTTP Quota JSON Schema (T3 Code `v1`)

```json
{
  "accounts": [
    {
      "id": "my-provider",
      "label": "My Provider",
      "plan": "API",
      "windows": [
        {
          "id": "5h",
          "label": "Session",
          "kind": "5h",
          "usedPercent": 24,
          "resetsAt": "2026-12-19T18:00:00Z"
        }
      ]
    }
  ]
}
```

- `plan` (or `badge`) is optional; if omitted, you can set a custom badge under **Options → Provider labels**.
- Bearer tokens require **HTTPS** and are bound to the endpoint's origin. Plain HTTP is allowed only for `localhost`, `127.0.0.1`, or `[::1]` without a token.
- Redirects are refused — enter the final URL and keep credentials out of the URL.

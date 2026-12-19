# Token Tracker

An OpenCode Rune Desktop plugin (GUI contract `1.22`) for session tokens, context window usage, provider rate limits, wallet balances, and local OpenCode stats.

## Screenshots

| Limits | Session |
| --- | --- |
| <img src="docs/screenshots/limits.png" alt="Limits tab with provider quota cards and wallet balance" width="360"> | <img src="docs/screenshots/session.png" alt="Session tab with token breakdown and context window" width="360"> |

| Stats | Options |
| --- | --- |
| <img src="docs/screenshots/stats.png" alt="Stats tab with provider usage totals" width="360"> | <img src="docs/screenshots/options.png" alt="Options tab with keys, display settings, and provider labels" width="360"> |

| Message footer | Header pill |
| --- | --- |
| <img src="docs/screenshots/message-footer.png" alt="Per-message token usage and price below a model message" width="360"> | <img src="docs/screenshots/header-pill.png" alt="Token Tracker header pill as a separate button next to Rune's built-in usage indicator" width="360"> |

## Features

- **Header pill (`session.header`)** — live session total (and cost when reported); click to toggle the side panel.
- **Per-message footer (`session.message.footer`)** — compact live token count under each reply with full breakdown tooltip.
- **Side panel (4 tabs):**
  - **Limits** — live quota windows and wallet balances across supported sources. Quota cards show remaining uncached tokens (`~remaining / ~estimated max uncached left`) calculated from locally recorded uncached token usage (excluding cache reads) and the provider percentage, with a second subtle `~remaining / ~max total left` line scaled by the current cache ratio when cache reads exist. Applies to Session, 5h, Weekly, Monthly, custom HTTP quota, and OpenCode budget cards; Session/5h cards are shown above Weekly cards. Readings at 5% used or higher calibrate a rolling per-window estimate (median across up to 6 recent windows, scoped by plan and model group), and uncalibrated cards show `Calculating tokens...`. Low-percentage windows reuse the calibrated estimate instead of replacing it with noisy extrapolations, and tooltips show uncached vs total usage (including cache reads) and the unrounded percentage used. DeepSeek wallet cards estimate remaining uncached (and total including cache) tokens from the wallet balance using your priced local DeepSeek usage (`cost > 0` rows only). Provider APIs expose percentages rather than exact token caps, so estimates are local-only (`~`) and exclude ChatGPT web and other devices.
    - **OpenCode Go & Console budgets** *(built-in, `/api/experimental/usage/limits`)*
    - **ChatGPT · Codex** *(reads live account limits through the Codex CLI, with local session snapshots as a fallback)*
    - **Antigravity** *(runs local `agy usage --json` if installed)*
    - **DeepSeek wallet balance** *(optional API key stored in OS keychain, calls `api.deepseek.com/user/balance`)*
    - **Custom HTTP quota source** *(optional T3 Code `v1` quota JSON endpoint with origin-bound bearer token)*
  - **Session** — cumulative session total, cost, segmented token proportion bar, context window meter with compaction marker, and expandable bucket breakdown.
  - **Stats** — local OpenCode history since your earliest recorded message, grouped by active providers (with expandable per-model rows) and collapsed inactive providers.
  - **Options** — key/source management (with destructive delete confirmation), display toggles, locale-aware thousands separator, auto-refresh timer (`1m` / `5m` / `Off`), and editable provider display names & plan badges.

## Compatibility

Windows Rune Desktop is the primary target. The macOS and Linux code paths are included but haven't been tested end to end in Rune Desktop. Web and the OpenCode terminal UI aren't supported.

| Optional source | Requirements |
| --- | --- |
| DeepSeek balance and custom HTTP quotas | curl 8.4 or newer (`curl.exe` on Windows, `curl` on macOS/Linux) on the desktop app's `PATH`, plus secure credential storage |
| Antigravity | `agy` on the desktop app's `PATH` |
| ChatGPT · Codex | Windows: `powershell.exe` and the native `codex.exe` on Rune's `PATH` (a script shim alone won't work). macOS/Linux: Python 3.8+ and `codex` on Rune's `PATH`. Live limits require ChatGPT sign-in. |

> **Codex setup:** Install the Codex CLI and sign in once with ChatGPT (`codex login`). Token Tracker reads account rate limits on its normal refresh schedule; it does not start a Codex session or send a prompt. If live limits are unavailable, it labels local session data **Snapshot** and keeps expired percentages in the tooltip. Live streaming counts during a reply are character-based estimates (`~`) until the step ends.

## Installation

### OpenCode plugin install (recommended)

Requires OpenCode `2.6.4` or newer. Install from GitHub with the OpenCode CLI:

```sh
opencode plugin add "github:iamk4t/opencode-token-tracker#v1.2.7"
```

Or add this entry to `plugins` in your global `opencode.jsonc`:

```jsonc
{
  "plugins": ["github:iamk4t/opencode-token-tracker#v1.2.7"]
}
```

Reload the plugin or reopen OpenCode Desktop and approve the requested capabilities.

### Manual install (drag-and-drop folder)

1. Download `token-tracker-v1.2.7.zip` from [GitHub Releases](https://github.com/iamk4t/opencode-token-tracker/releases/latest).
2. Extract it. The ZIP contains a `token-tracker/` folder.
3. Drag that folder into the Rune Desktop Stable plugins folder:
   - **Windows:** `%APPDATA%\rune-opencode.stable\plugins\`
   - **macOS:** `~/Library/Application Support/rune-opencode.stable/plugins/`
   - **Linux:** `$XDG_DATA_HOME/rune-opencode.stable/plugins/` (defaults to `~/.local/share/rune-opencode.stable/plugins/`)

After dragging, the manifest should be at `...\plugins\token-tracker\plugin.toml`. When upgrading, replace the entire `token-tracker` folder so old icons aren't left behind. Reload the plugin or reopen Rune Desktop and approve the requested capabilities.

## Capabilities & Privacy

Token Tracker does not send telemetry or upload your prompts or session transcripts. It requests two optional host capabilities:

- **`process`** — runs `agy usage --json` and `codex app-server` if installed. Codex contacts OpenAI to read account rate limits using its own sign-in. Token Tracker does not read Codex credentials. If the live query fails, it reads local Codex session logs for quota metadata. It also uses `curl` to read `https://api.deepseek.com/user/balance` if you save a DeepSeek key, and the custom quota endpoint if you configure one.
- **`secrets`** — stores the optional DeepSeek API key and custom endpoint (with its optional bearer token) in the host's secure credential store. Rune's app process handles changes so closing the editor window doesn't interrupt a save.

DeepSeek and custom requests refuse redirects. Enter the final URL and keep credentials out of the URL. A custom bearer token requires HTTPS; plain HTTP is allowed only for `localhost`, `127.0.0.1`, or `[::1]` without a token. The URL and token are saved together, and changing the origin without entering a new token clears the previous one. If you had a custom source in an older version, open **Options**, review and save its URL again, and re-enter its token if it used one.

## Custom HTTP Quota JSON Schema (T3 Code `v1`)

```json
{
  "accounts": [
    {
      "id": "my-provider",
      "label": "My Provider",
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

## How it was made

**100% vibe-coded.** Token Tracker was built entirely with AI in OpenCode and is maintained by [@iamk4t](https://github.com/iamk4t).

## License

The plugin and its generic icons are licensed under the [MIT License](LICENSE). Provider names identify integrations and do not imply endorsement.

# Token Tracker

An OpenCode Rune Desktop plugin (GUI contract `1.22`) for session tokens, context window usage, provider rate limits, wallet balances, and local OpenCode stats.

## Screenshots

| Limits | Session |
| --- | --- |
| ![Limits tab with provider quota cards and wallet balance](docs/screenshots/limits.png) | ![Session tab with token breakdown and context window](docs/screenshots/session.png) |

| Stats | Options |
| --- | --- |
| ![Stats tab with provider usage totals](docs/screenshots/stats.png) | ![Options tab with keys, display settings, and provider labels](docs/screenshots/options.png) |

## Features

- **Header pill (`session.header`)** — live session total (and cost when reported); click to toggle the side panel.
- **Per-message footer (`session.message.footer`)** — compact live token count under each reply with full breakdown tooltip.
- **Side panel (4 tabs):**
  - **Limits** — live quota windows and wallet balances across supported sources:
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

Download the `token-tracker-v*.zip` asset from [GitHub Releases](https://github.com/iamk4t/opencode-token-tracker/releases/latest). Extract the ZIP into the Rune Desktop Stable plugin folder so `plugin.toml` is directly inside it:

- **Windows:** `%APPDATA%\rune-opencode.stable\plugins\token-tracker\`
- **macOS:** `~/Library/Application Support/rune-opencode.stable/plugins/token-tracker/`
- **Linux:** `$XDG_DATA_HOME/rune-opencode.stable/plugins/token-tracker/` (defaults to `~/.local/share/rune-opencode.stable/plugins/token-tracker/`)

When upgrading, replace the entire `icons/` directory so old logos aren't left in the installation. Reload the plugin or reopen Rune Desktop and approve the requested capabilities.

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

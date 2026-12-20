<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/logo-light.png">
    <img src="docs/screenshots/logo-dark.png" alt="Token Tracker — Live session usage, provider limits &amp; wallet balances for OpenCode" width="100%">
  </picture>
</p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="Token Tracker showing Limits, Session, Stats, and Options across four OpenCode themes" width="100%">
</p>

<p align="center">
  An OpenCode Rune Desktop plugin (GUI contract <code>1.22</code>) for session tokens, context window usage, provider rate limits, wallet balances, and local OpenCode stats.
</p>

<p align="center">
  <a href="#features"><strong>Features</strong></a> &nbsp;·&nbsp;
  <a href="#installation"><strong>Install</strong></a> &nbsp;·&nbsp;
  <a href="#compatibility"><strong>Compatibility</strong></a> &nbsp;·&nbsp;
  <a href="#capabilities--privacy"><strong>Privacy</strong></a> &nbsp;·&nbsp;
  <a href="#custom-http-quota-json-schema-t3-code-v1"><strong>Custom Schema</strong></a> &nbsp;·&nbsp;
  <a href="docs/FEATURES.md"><strong>Full Guide →</strong></a>
</p>

---

## Features

- **Header pill & message footer** — live session total in the top bar and compact per-reply token counts with breakdown tooltips.
- **Limits** — quota bars (with pace markers & reset timers), wallet balances, and optional local `~tokens left` estimates across OpenCode Go/Console, ChatGPT · Codex, Antigravity, DeepSeek, and custom HTTP quota sources.
- **Session** — cumulative totals, cost, segmented token breakdown bar, context window meter with compaction marker, and bucket details.
- **Stats** — local OpenCode history grouped by active providers (expandable per-model rows) and collapsed inactive providers.
- **Options** — secure key/source management, display toggles (including **Token estimates**), locale-aware separator, auto-refresh (`1m` / `5m` / `Off`), and editable single-line provider labels & badges.
- **Native look** — uses your OpenCode UI font, active theme colors, and T3 Code provider colors.

<p>
  <a href="docs/FEATURES.md"><strong>📖 Read the full feature &amp; token estimation guide →</strong></a>
</p>

## Compatibility

Windows Rune Desktop is the primary target. The macOS and Linux code paths are included but haven't been tested end to end in Rune Desktop. Web and the OpenCode terminal UI aren't supported.

| Optional source | Requirements |
| --- | --- |
| DeepSeek balance and custom HTTP quotas | curl 8.4 or newer (`curl.exe` on Windows, `curl` on macOS/Linux) on the desktop app's `PATH`, plus secure credential storage |
| Antigravity | `agy` on the desktop app's `PATH` |
| ChatGPT · Codex | Windows: `powershell.exe` and the native `codex.exe` on Rune's `PATH` (a script shim alone won't work). macOS/Linux: Python 3.8+ and `codex` on Rune's `PATH`. Live limits require ChatGPT sign-in. |

> **Codex setup:** Install the Codex CLI and sign in once with ChatGPT (`codex login`). Token Tracker reads account rate limits on its normal refresh schedule; it does not start a Codex session or send a prompt. If live limits are unavailable, it labels local session data **Snapshot**.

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

- **`process`** — runs `agy usage --json` and `codex app-server` if installed (falling back to local Codex session logs if live limits fail), and calls `curl` for DeepSeek balance or your configured custom quota endpoint.
- **`secrets`** — stores the optional DeepSeek API key and custom endpoint (with its optional bearer token) in the host's secure credential store.

DeepSeek and custom requests refuse redirects, require HTTPS for bearer tokens (plain HTTP allowed only on `localhost`, `127.0.0.1`, or `[::1]` without a token), and clear the previous token if you change the origin without entering a new one.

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

## How it was made

**100% vibe-coded.** Token Tracker was built entirely with AI in OpenCode and is maintained by [@iamk4t](https://github.com/iamk4t).

## License

The plugin and its generic icons are licensed under the [MIT License](LICENSE). Provider names identify integrations and do not imply endorsement.

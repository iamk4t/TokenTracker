<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/logo-light.png">
    <img src="docs/screenshots/logo-dark.png" alt="Token Tracker — Live session usage, provider limits &amp; wallet balances for OpenCode" width="100%">
  </picture>
</p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="Token Tracker preview showing quota forecasts, context changes, daily usage charts, and options across four OpenCode themes" width="100%">
</p>

<p align="center">
  An OpenCode Rune Desktop plugin (GUI contract <code>1.22</code>) for session usage, context changes, provider limits and balances, and daily token and cost charts with CSV export.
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

- **Header pill & message footer** — live session and per-reply usage, compact hover cards, and a keyboard-accessible reply breakdown.
- **Limits** — quota bars, provider freshness, reset timers, pace forecasts, wallet balances, and optional local `~tokens left` estimates across OpenCode Go/Console, ChatGPT · Codex, Antigravity, DeepSeek, and custom HTTP quota sources.
- **Session** — cumulative totals, prompt cache hit rate, cost, and context window usage with recent prompt sizes, observed compaction savings, and bucket details.
- **Stats** — UTC date ranges, daily token and cost charts, provider and model breakdowns, and local CSV export.
- **Options** — secure key/source management, display toggles (including **Token estimates**), locale-aware separator, auto-refresh (`1m` / `5m` / `Off`), and editable single-line provider labels & badges.
- **Native look** — uses your OpenCode UI font, active theme colors, and T3 Code provider colors.

<p>
  <a href="docs/FEATURES.md"><strong>📖 Read the full feature &amp; token estimation guide →</strong></a>
</p>

## Screenshots

<p align="center">
  <img src="docs/screenshots/limits.png" alt="Limits tab with provider quotas, pace forecasts, wallet balances, freshness badges and reset timers" width="270">
  <img src="docs/screenshots/session.png" alt="Session tab with token breakdown, context window, full context breakdown and recent prompt sizes" width="270">
</p>
<p align="center">
  <img src="docs/screenshots/stats.png" alt="Stats tab with date ranges, daily usage chart, exact daily values, providers and model breakdowns" width="270">
  <img src="docs/screenshots/options.png" alt="Options tab with keys and sources, display toggles, refresh interval and provider labels" width="270">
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

Requires OpenCode `2.6.4` or newer. Install a tagged release from [GitHub Releases](https://github.com/iamk4t/opencode-token-tracker/releases) with the OpenCode CLI:

```sh
opencode plugin add "github:iamk4t/opencode-token-tracker#v2.0.0"
```

Or add this entry to `plugins` in your global `opencode.jsonc`:

```jsonc
{
  "plugins": ["github:iamk4t/opencode-token-tracker#v2.0.0"]
}
```

In **Settings → Extensions → Plugins**, enable Token Tracker and approve the requested capabilities.

### Install with an AI agent

Paste this prompt into OpenCode or another coding agent that has terminal access to the computer running Rune Desktop:

```text
Install Token Tracker for OpenCode Rune Desktop on this computer.

1. Check that OpenCode is version 2.6.4 or newer with `opencode --version`. If it is older or missing, stop and tell me what needs to be updated.
2. Install the v2.0.0 release with:
   opencode plugin add "github:iamk4t/opencode-token-tracker#v2.0.0"
   If that command is unavailable, add "github:iamk4t/opencode-token-tracker#v2.0.0" to the `plugins` array in my global `~/.config/opencode/opencode.jsonc`. Create the file only if needed, preserve all existing settings, and don't duplicate the entry.
3. Don't change unrelated settings or ask me for API keys. Token Tracker requests the `process` and `secrets` capabilities for local provider quota checks and secure credential storage.
4. In Rune Desktop, open Settings → Extensions → Plugins, enable Token Tracker, approve its capabilities, and reload it if it was already installed. If you can't access the desktop UI, tell me to do those steps and wait for my confirmation before saying the plugin is active.
5. Report the installed version, what changed, and any remaining approval or reload step.
```

### Manual install (drag-and-drop folder)

1. Download the `token-tracker-<version>.zip` asset for your release from [GitHub Releases](https://github.com/iamk4t/opencode-token-tracker/releases/latest).
2. Extract it. The ZIP contains a `token-tracker/` folder.
3. Drag that folder into the Rune Desktop Stable plugins folder:
   - **Windows:** `%APPDATA%\rune-opencode.stable\plugins\`
   - **macOS:** `~/Library/Application Support/rune-opencode.stable/plugins/`
   - **Linux:** `$XDG_DATA_HOME/rune-opencode.stable/plugins/` (defaults to `~/.local/share/rune-opencode.stable/plugins/`)

The installed folder should contain `plugin.toml`, `init.js`, and the other plugin files. When upgrading, replace the entire `token-tracker` folder so the new modules and icons are installed together. In **Settings → Extensions → Plugins → Token Tracker**, click **Reload** and approve the update if prompted.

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

#!/usr/bin/env node
/**
 * Reusable screenshot generator for Token Tracker's GitHub README hero banner.
 *
 * Zero npm dependencies: uses Node built-ins + locally installed Chrome, Edge, or Chromium
 * in headless mode to render crisp 2x DPI PNGs with a transparent background.
 *
 * Usage:
 *   node scripts/generate-hero.mjs
 *   node scripts/generate-hero.mjs --out docs/screenshots/hero.png
 *   node scripts/generate-hero.mjs --tabs
 *   node scripts/generate-hero.mjs --themes tokyo-night,solarized-light,everforest-dark,rose-pine
 *   node scripts/generate-hero.mjs --bg transparent|dark|light
 *   node scripts/generate-hero.mjs --html preview.html
 *
 * Live auto-sync from repo:
 *   - icons/*.svg      (inlined directly into the rendered HTML)
 *   - plugin.toml      (reads current version for the Options > About card)
 *   - init.js          (extracts provider hex colors from providerTone())
 *
 * Note for future updates:
 *   If you change Token Tracker's UI layout, card structure, or labels in init.js,
 *   update the corresponding tab template functions below and re-run this script.
 */

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import usageHistory from "../usage-history.js"

const { chartTicks, chartTickLabel } = usageHistory

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, "..")

// ── CLI flags ───────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = {
    out: path.join(ROOT, "docs", "screenshots", "hero.png"),
    tabs: false,
    bg: "transparent",
    themes: ["tokyo-night", "solarized-light", "everforest-dark", "rose-pine"],
    html: null,
    scale: 2,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i])
    else if (a === "--tabs") opts.tabs = true
    else if (a === "--bg" && argv[i + 1]) opts.bg = argv[++i]
    else if (a === "--themes" && argv[i + 1]) opts.themes = argv[++i].split(",").map((s) => s.trim()).filter(Boolean)
    else if (a === "--html" && argv[i + 1]) opts.html = path.resolve(argv[++i])
    else if (a === "--scale" && argv[i + 1]) opts.scale = Math.max(1, Math.min(3, Number(argv[++i]) || 2))
  }
  return opts
}

// ── OpenCode theme palettes (distinct hues & luminances) ────────────────────
const THEMES = {
  "tokyo-night": {
    name: "Tokyo Night",
    scheme: "dark",
    bgBase: "#16161e",
    bgPanel: "#1a1b26",
    surface1: "#222436",
    surface2: "#292e42",
    borderWeak: "#33384d",
    borderStrong: "#414868",
    textStrong: "#c0caf5",
    textBase: "#a9b1d6",
    textWeak: "#8b93b8",
    textMuted: "#737aa2",
    textFaint: "#565f89",
    accent: "#7aa2f7",
    statusSuccess: "#9ece6a",
    statusInfo: "#7dcfff",
    statusWarning: "#e0af68",
    statusDanger: "#f7768e",
    statusDangerSoft: "rgba(247, 118, 142, 0.16)",
  },
  "solarized-light": {
    name: "Solarized Light",
    scheme: "light",
    bgBase: "#eee8d5",
    bgPanel: "#fdf6e3",
    surface1: "#f6efe0",
    surface2: "#eae2cf",
    borderWeak: "#dfd6be",
    borderStrong: "#cbbfa1",
    textStrong: "#073642",
    textBase: "#3c545b",
    textWeak: "#586e75",
    textMuted: "#657b83",
    textFaint: "#839496",
    accent: "#268bd2",
    statusSuccess: "#859900",
    statusInfo: "#2aa198",
    statusWarning: "#b58900",
    statusDanger: "#dc322f",
    statusDangerSoft: "rgba(220, 50, 47, 0.12)",
  },
  "everforest-dark": {
    name: "Everforest Dark",
    scheme: "dark",
    bgBase: "#1e2326",
    bgPanel: "#272e33",
    surface1: "#2e383c",
    surface2: "#374145",
    borderWeak: "#3c4841",
    borderStrong: "#4f5b58",
    textStrong: "#d3c6aa",
    textBase: "#c5b99e",
    textWeak: "#9da9a0",
    textMuted: "#859289",
    textFaint: "#7a8478",
    accent: "#a7c080",
    statusSuccess: "#a7c080",
    statusInfo: "#7fbbb3",
    statusWarning: "#dbbc7f",
    statusDanger: "#e67e80",
    statusDangerSoft: "rgba(230, 126, 128, 0.16)",
  },
  "rose-pine": {
    name: "Rose Pine",
    scheme: "dark",
    bgBase: "#13111c",
    bgPanel: "#191724",
    surface1: "#1f1d2e",
    surface2: "#26233a",
    borderWeak: "#312d47",
    borderStrong: "#403d52",
    textStrong: "#e0def4",
    textBase: "#c4c1dc",
    textWeak: "#908caa",
    textMuted: "#837fa0",
    textFaint: "#6e6a86",
    accent: "#eb6f92",
    statusSuccess: "#31748f",
    statusInfo: "#9ccfd8",
    statusWarning: "#f6c177",
    statusDanger: "#eb6f92",
    statusDangerSoft: "rgba(235, 111, 146, 0.16)",
  },
  "gruvbox-dark": {
    name: "Gruvbox Dark",
    scheme: "dark",
    bgBase: "#1d2021",
    bgPanel: "#282828",
    surface1: "#32302f",
    surface2: "#3c3836",
    borderWeak: "#46413e",
    borderStrong: "#5a524c",
    textStrong: "#fbf1c7",
    textBase: "#ebdbb2",
    textWeak: "#bdae93",
    textMuted: "#a89984",
    textFaint: "#928374",
    accent: "#fe8019",
    statusSuccess: "#b8bb26",
    statusInfo: "#83a598",
    statusWarning: "#fabd2f",
    statusDanger: "#fb4934",
    statusDangerSoft: "rgba(251, 73, 52, 0.16)",
  },
  "catppuccin-mocha": {
    name: "Catppuccin Mocha",
    scheme: "dark",
    bgBase: "#11111b",
    bgPanel: "#1e1e2e",
    surface1: "#252538",
    surface2: "#313244",
    borderWeak: "#3a3c52",
    borderStrong: "#45475a",
    textStrong: "#cdd6f4",
    textBase: "#bac2de",
    textWeak: "#9399b2",
    textMuted: "#7f849c",
    textFaint: "#6c7086",
    accent: "#cba6f7",
    statusSuccess: "#a6e3a1",
    statusInfo: "#89dceb",
    statusWarning: "#f9e2af",
    statusDanger: "#f38ba8",
    statusDangerSoft: "rgba(243, 139, 168, 0.16)",
  },
}

// ── Layout config for the 4-window fanned arc ───────────────────────────────
const HERO_LAYOUT = {
  width: 1812,
  height: 1240,
  panelWidth: 368,
  panelHeight: 1010,
  // Slight overlap + gentle fan arc matching the README sketch
  windows: [
    { tab: "limits",  x: 146,  y: 128, rotate: -6.0, z: 1 },
    { tab: "session", x: 514,  y: 82,  rotate: -2.0, z: 2 },
    { tab: "stats",   x: 890,  y: 82,  rotate:  2.0, z: 3 },
    { tab: "options", x: 1266, y: 128, rotate:  6.0, z: 4 },
  ],
}

// Full-length standalone tab captures. Keep enough room for every section,
// including the last provider card and the About panel.
const FULL_TAB_HEIGHTS = {
  limits: 930,
  session: 900,
  stats: 1010,
  options: 790,
}

// ── Deterministic mock showcase data (all 5 providers & UI states) ──────────
const MOCK_DATA = {
  refreshAgeByTab: {
    limits: "Checked",
    session: "14s",
    stats: "42s",
    options: "28s",
  },
  limits: [
    {
      provider: "claude",
      name: "Claude",
      badge: "Pro",
      status: "Live",
      cards: [
        {
          label: "Session",
          pct: 78,
          pace: 45,
          reset: "2h 14m",
          tokenLine1: "1,356,700 local tokens used",
          tokenLine2: "~413,000 uncached tokens left",
        },
        {
          label: "Weekly",
          pct: 42,
          pace: 49,
          reset: "3d 11h",
          tokenLine1: "34,455,000 local tokens used",
          tokenLine2: "~2,140,000 uncached tokens left",
        },
      ],
    },
    {
      provider: "codex",
      name: "ChatGPT",
      badge: "Plus",
      status: "Live",
      cards: [
        {
          label: "Session",
          pct: 82,
          pace: 75,
          reset: "3h 45m",
          tokenLine1: "936,000 local tokens used",
          tokenLine2: "~394,000 uncached tokens left",
        },
        {
          label: "Weekly",
          pct: 64,
          pace: 68,
          reset: "4d 18h",
          tokenLine1: "11,268,000 local tokens used",
          tokenLine2: "Token estimate unavailable",
        },
      ],
    },
    {
      provider: "agy",
      name: "Gemini",
      badge: "Pro",
      cards: [
        {
          label: "Session",
          pct: 4,
          pace: 23,
          reset: "1h 08m",
          state: "danger",
          forecast: "At this pace: limit in ~34m, before reset",
          tokenLine1: "39,360,000 local tokens used",
          tokenLine2: "~118,000 uncached tokens left",
        },
        {
          label: "Weekly",
          pct: 59,
          pace: 78,
          reset: "5d 11h",
          tokenLine1: "107,047,500 local tokens used",
          tokenLine2: "~8,290,000 uncached tokens left",
        },
      ],
    },
    {
      provider: "deepseek",
      name: "DeepSeek",
      badge: "API",
      status: "Live",
      wallet: {
        currency: "USD",
        total: "4.82",
        topUp: "3.82",
        grant: "1.00",
        tokenLine1: "~8,540,000 uncached tokens left",
        tokenLine2: "~612,000,000 total at past rates",
      },
    },
    {
      provider: "mistral",
      name: "Mistral",
      badge: "API",
      status: "Stale",
      cards: [
        {
          label: "Monthly",
          pct: 13,
          pace: 31,
          reset: "9d 6h",
          state: "warn",
        },
      ],
    },
  ],
  session: {
    total: "1,284,910",
    totalSub: "91% cached",
    cost: "USD 1.42",
    costSub: "reported USD",
    segments: [
      { label: "Cache read", key: "cacheRead", pct: 86, value: "1,105,022", colorToken: "statusSuccess" },
      { label: "Input",      key: "input",     pct: 8,  value: "102,793",   colorToken: "statusInfo" },
      { label: "Output",     key: "output",    pct: 3,  value: "38,547",    colorToken: "accent" },
      { label: "Thinking",   key: "reasoning", pct: 2,  value: "25,698",    colorToken: "statusWarning" },
      { label: "Cache write",key: "cacheWrite",pct: 1,  value: "12,850",    colorToken: "textMuted" },
    ],
    context: {
       pct: 80,
      state: "warn",
       estimated: "400,000",
       measured: "390,000",
       limit: "500,000",
      compactionPct: 85,
      rows: [
        ["Compaction trigger", "425,000"],
        ["Reserved output", "75,000"],
      ],
      buckets: [
         ["Code mode", "110,000 (42)"],
         ["Base prompt", "100,000 (1)"],
         ["Files", "70,000 (19)"],
         ["Shell output", "50,000 (28)"],
         ["Thinking", "20,000 (14)"],
         ["Attachments", "18,000 (8)"],
         ["Conversation", "12,000 (31)"],
         ["Skills", "9,000 (3)"],
         ["Code mode catalog", "7,000 (4)"],
         ["MCP tools", "4,000 (3)"],
      ],
      changes: [
         ["Turn 24", "390,000 · +18,400"],
         ["Turn 23", "371,600 · +9,200"],
         ["Turn 22", "362,400 · +34,100"],
         ["Turn 21", "328,300 · +6,800"],
         ["Turn 20", "321,500 · +11,700"],
         ["Turn 19", "309,800 · +4,200"],
      ],
    },
  },
  stats: {
    sourceLine: "OpenCode sessions · selected range",
    total: "51,977,935",
    totalSub: "148 sessions · 3,964 steps",
    cacheHit: "77%",
    cost: "USD 39.76",
    costSub: "7d active · 7d streak",
    daily: [5_097_935, 6_200_000, 8_000_000, 6_380_000, 9_100_000, 7_300_000, 9_900_000],
    providers: [
      {
        id: "claude",
        name: "Claude",
        share: 32,
        cost: "USD 16.40",
        tokens: "16,632,939",
        meta: "2 models · 1,284 steps · 82% cached",
        expanded: true,
        models: [
          { name: "claude-sonnet-4.5", meta: "842 steps · 90% cached", tokens: "10,914,220", cost: "USD 7.90", share: 100 },
          { name: "claude-opus-4.5",   meta: "442 steps · 67% cached", tokens: "5,718,719",  cost: "USD 8.50", share: 52 },
        ],
      },
      {
        id: "codex",
        name: "ChatGPT · Codex",
        share: 25,
        cost: "USD 11.20",
        tokens: "12,994,484",
        meta: "2 models · 982 steps · 81% cached",
      },
      {
        id: "agy",
        name: "Gemini",
        share: 18,
        cost: "USD 6.80",
        tokens: "9,356,028",
        meta: "2 models · 740 steps · 77% cached",
      },
      {
        id: "deepseek",
        name: "DeepSeek",
        share: 13,
        cost: "USD 2.48",
        tokens: "6,757,132",
        meta: "2 models · 516 steps · 72% cached",
      },
      {
        id: "mistral",
        name: "Mistral",
        share: 8,
        cost: "USD 1.76",
        tokens: "4,158,235",
        meta: "1 model · 278 steps · 65% cached",
      },
    ],
    inactive: { count: 2, share: 4, cost: "USD 1.12", tokens: "2,079,117" },
  },
  options: {
    deepseekStatus: "Connected",
    customHost: "api.mistral.ai",
    providers: [
      { id: "claude",   name: "Claude",          sub: "Pro" },
      { id: "codex",    name: "ChatGPT · Codex", sub: "Plus (auto)" },
      { id: "agy",      name: "Gemini",          sub: "Pro" },
      { id: "deepseek", name: "DeepSeek",        sub: "API (auto)" },
      { id: "mistral",  name: "Mistral",         sub: "API" },
    ],
  },
}

// ── Live asset readers (icons, version, provider colors) ────────────────────
function readIcons() {
  const dir = path.join(ROOT, "icons")
  const map = {}
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".svg")) continue
    const key = path.basename(file, ".svg")
    map[key] = fs.readFileSync(path.join(dir, file), "utf8").trim()
  }
  return map
}

function readVersion() {
  try {
    const toml = fs.readFileSync(path.join(ROOT, "plugin.toml"), "utf8")
    const m = toml.match(/^\s*version\s*=\s*"([^"]+)"/m)
    if (m) return m[1]
  } catch {
    // Fallback
  }
  return "2.0.0"
}

function readProviderColors() {
  // Fallback defaults matching T3 Code + DeepSeek + Mistral
  const colors = {
    dark:  { claude: "#d97757", opencode: "#5b9bbd", agy: "#8c7bd1", grok: "#a1a1aa", cursor: "#8b8b8b", pi: "#4d9f8a", muse: "#0866ff", deepseek: "#5c82d6", mistral: "#e8a838" },
    light: { claude: "#d97757", opencode: "#5b9bbd", agy: "#8c7bd1", grok: "#52525b", cursor: "#8b8b8b", pi: "#4d9f8a", muse: "#0866ff", deepseek: "#3d63b8", mistral: "#c88412" },
  }
  try {
    const src = fs.readFileSync(path.join(ROOT, "init.js"), "utf8")
    const pairs = [
      ["claude", /claudeHex\s*=\s*hexColor\("([^"]+)"\)/],
      ["opencode", /opencodeHex\s*=\s*hexColor\("([^"]+)"\)/],
      ["agy", /agyHex\s*=\s*hexColor\("([^"]+)"\)/],
      ["cursor", /cursorHex\s*=\s*hexColor\("([^"]+)"\)/],
      ["pi", /piHex\s*=\s*hexColor\("([^"]+)"\)/],
      ["muse", /museHex\s*=\s*hexColor\("([^"]+)"\)/],
    ]
    for (const [key, re] of pairs) {
      const m = src.match(re)
      if (m) {
        colors.dark[key] = m[1]
        colors.light[key] = m[1]
      }
    }
    const ternaryPairs = [
      ["grok", /grokHex\s*=\s*hexColor\(isDark\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\)/],
      ["deepseek", /deepseekHex\s*=\s*hexColor\(isDark\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\)/],
      ["mistral", /mistralHex\s*=\s*hexColor\(isDark\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\)/],
    ]
    for (const [key, re] of ternaryPairs) {
      const m = src.match(re)
      if (m) {
        colors.dark[key] = m[1]
        colors.light[key] = m[2]
      }
    }
  } catch {
    // Keep fallback colors
  }
  return colors
}

function providerColor(providerId, theme, palette) {
  if (providerId === "codex" || providerId === "default") return theme.textStrong
  const set = theme.scheme === "light" ? palette.light : palette.dark
  return set[providerId] || theme.textStrong
}

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

function svgIcon(icons, name, size, color) {
  const raw = icons[name] || icons["provider-default"] || ""
  return raw.replace(
    "<svg ",
    `<svg width="${size}" height="${size}" style="width:${size}px;height:${size}px;color:${color};flex-shrink:0;display:block" `,
  )
}

// ── Shared chrome & card HTML builders ──────────────────────────────────────
function tabBarHtml(activeTab, theme) {
  const tabs = [
    ["limits", "Limits"],
    ["session", "Session"],
    ["stats", "Stats"],
    ["options", "Options"],
  ]
  return `
    <div class="topbar">
      <div class="tabs">
        ${tabs.map(([id, label]) => `<span class="tab${id === activeTab ? " active" : ""}">${label}</span>`).join("")}
      </div>
      <div class="topbar-right">
        <span class="badge subtle">${esc(MOCK_DATA.refreshAgeByTab[activeTab] || "9s")}</span>
        <span class="refresh-btn">↻</span>
      </div>
    </div>
  `
}

function renderQuotaBar(pct, fillColor, pacePct, resetText, theme) {
  return `
    <div class="bar-track" style="height:24px">
      <div class="bar-fill" style="width:${pct}%;background:${fillColor}"></div>
      ${pacePct != null ? `<div class="pace-tick-wrap" style="left:${pacePct}%"><span class="pace-gap"></span><span class="pace-tick"></span><span class="pace-gap"></span></div>` : ""}
      ${resetText ? `<span class="reset-pill" style="bottom:3px;padding:1px 5px">↻ ${esc(resetText)}</span>` : ""}
    </div>
  `
}

function renderLimitsBody(theme, icons, palette) {
  return MOCK_DATA.limits.map((sec) => {
    const pColor = providerColor(sec.provider, theme, palette)
    const header = `
      <div class="sec-hdr">
        <div class="sec-hdr-left">
          ${svgIcon(icons, "provider-default", 14, pColor)}
          <span class="sec-title">${esc(sec.name)}</span>
          ${sec.badge ? `<span class="badge subtle">${esc(sec.badge)}</span>` : ""}
        </div>
        ${sec.status ? `<span class="badge ${sec.status === "Stale" ? "warn" : "subtle"}">${esc(sec.status)}</span>` : ""}
      </div>
    `
    if (sec.wallet) {
      const w = sec.wallet
      return `
        <div class="section">
          ${header}
          <div class="card card-limit">
            <div class="wallet-row">
              <div>
                <div class="card-label">Wallet balance (${esc(w.currency)})</div>
                <div class="big-line">
                  <span class="big-val">${esc(w.currency)} ${esc(w.total)}</span>
                  <span class="big-sub">left</span>
                </div>
              </div>
              <div class="wallet-meta">
                <div class="caption-line">Top-up ${esc(w.currency)} ${esc(w.topUp)}</div>
                <div class="caption-line">Grant ${esc(w.currency)} ${esc(w.grant)}</div>
              </div>
            </div>
            <div class="token-lines">
              <div class="tok-1">${esc(w.tokenLine1)}</div>
              <div class="tok-2">${esc(w.tokenLine2)}</div>
            </div>
          </div>
        </div>
      `
    }
    const cardsHtml = sec.cards.map((c) => {
      const fill = c.state === "danger" ? theme.statusDanger : c.state === "warn" ? theme.statusWarning : pColor
      const valColor = c.state === "danger" ? theme.statusDanger : c.state === "warn" ? theme.statusWarning : theme.textStrong
      return `
        <div class="card card-limit">
          <div class="quota-row">
            <div class="quota-left">
              <div class="card-label">${esc(c.label)}</div>
              <div class="big-line">
                <span class="big-val" style="color:${valColor};font-size:16px">${c.pct}%</span>
                <span class="big-sub">left</span>
              </div>
            </div>
            <div class="quota-bar-col">
              ${renderQuotaBar(c.pct, fill, c.pace, c.reset, theme)}
            </div>
          </div>
          ${c.forecast ? `<div class="forecast">${esc(c.forecast)}</div>` : ""}
          ${c.tokenLine1 ? `
            <div class="token-lines">
              <div class="tok-1">${esc(c.tokenLine1)}</div>
              ${c.tokenLine2 ? `<div class="tok-2">${esc(c.tokenLine2)}</div>` : ""}
            </div>
          ` : ""}
        </div>
      `
    }).join("")
    return `<div class="section">${header}${cardsHtml}</div>`
  }).join("")
}

function renderSessionBody(theme, icons) {
  const s = MOCK_DATA.session
  const segBar = s.segments.map((seg) => `<div style="flex:${Math.max(seg.pct, 1.5)};background:${theme[seg.colorToken]}"></div>`).join("")
  const legend = s.segments.map((seg) => `
    <div class="legend-row">
      <div class="legend-left">
        <span class="dot" style="background:${theme[seg.colorToken]}"></span>
        <span>${esc(seg.label)}</span>
      </div>
      <div class="legend-right">
        <span class="pct-faint">${seg.pct}%</span>
        <span class="val-strong">${esc(seg.value)}</span>
      </div>
    </div>
  `).join("")
  const ctxFill = s.context.state === "danger" ? theme.statusDanger : s.context.state === "warn" ? theme.statusWarning : theme.textStrong
  const deepRows = [
    ...s.context.rows.map(([k, v]) => `<div class="kv-row"><span class="kv-k">${esc(k)}</span><span class="kv-v">${esc(v)}</span></div>`),
    `<div class="divider"></div>`,
    ...s.context.buckets.map(([k, v]) => `<div class="kv-row"><span class="kv-k">${esc(k)}</span><span class="kv-v">~${esc(v)}</span></div>`),
  ].join("")

  return `
    <div class="hero-pair">
      <div class="tile">
        <div class="tile-hdr">${svgIcon(icons, "tokens", 12, theme.textMuted)}<span>Session total</span></div>
        <div class="tile-val">${esc(s.total)}</div>
        <div class="tile-sub">${esc(s.totalSub)}</div>
      </div>
      <div class="tile">
        <div class="tile-hdr">${svgIcon(icons, "cost", 12, theme.textMuted)}<span>Cost</span></div>
        <div class="tile-val">${esc(s.cost)}</div>
        <div class="tile-sub">${esc(s.costSub)}</div>
      </div>
    </div>

    <div class="section">
      <div class="sec-hdr"><div class="sec-hdr-left">${svgIcon(icons, "tokens", 13, theme.textMuted)}<span class="sec-title">Token breakdown</span></div></div>
      <div class="card" style="gap:9px">
        <div class="seg-bar">${segBar}</div>
        <div class="legend">${legend}</div>
      </div>
    </div>

    <div class="section">
      <div class="sec-hdr"><div class="sec-hdr-left">${svgIcon(icons, "context", 13, theme.textMuted)}<span class="sec-title">Context window</span></div></div>
      <div class="card" style="gap:7px">
        <div class="ctx-top">
          <div class="big-line">
            <span class="big-val" style="color:${ctxFill}">~${s.context.pct}%</span>
            <span class="big-sub">estimated</span>
          </div>
          <span class="ctx-ratio">~${esc(s.context.estimated)} / ${esc(s.context.limit)}</span>
        </div>
        <div class="bar-track" style="height:14px;border-radius:4px">
          <div class="bar-fill" style="width:${s.context.pct}%;background:${ctxFill}"></div>
          <div class="pace-tick-wrap" style="left:${s.context.compactionPct}%"><span class="pace-gap"></span><span class="pace-tick"></span><span class="pace-gap"></span></div>
        </div>
        <div class="kv-row"><span class="kv-k">Last measured prompt</span><span class="kv-v">${esc(s.context.measured)}</span></div>
      </div>
      <div class="card" style="padding:8px 10px;gap:6px">
         <div class="sec-hdr" style="padding:1px 2px">
          <div class="sec-hdr-left">
            ${svgIcon(icons, "context", 12, theme.textMuted)}
            <span class="sec-title" style="font-size:11.5px">Context breakdown</span>
            <span class="badge subtle">${s.context.buckets.length}</span>
          </div>
          <span class="chev">▾</span>
        </div>
        <div class="divider"></div>
        <div class="kv-list">${deepRows}</div>
      </div>
    </div>
    <div class="card">
      <span class="sec-title">Recent prompt sizes</span>
      <span class="card-caption">Prompt tokens per request, newest first</span>
      <div class="kv-list">
        ${s.context.changes.map(([turn, value]) => `<div class="kv-row"><span class="kv-k">${esc(turn)}</span><span class="kv-v">${esc(value)}</span></div>`).join("")}
      </div>
    </div>
  `
}

function renderDailyChartHtml(values) {
  const ticks = chartTicks(Math.max(...values), false)
  const max = ticks[ticks.length - 1]
  const dates = ["12-14", "12-15", "12-16", "12-17", "12-18", "12-19", "12-20"]
  return `
    <div class="card">
      <span class="sec-title">Daily usage · UTC</span>
      <div class="seg-mini"><span class="active">Tokens</span><span>Cost</span></div>
      <div class="daily-chart">
        <div class="daily-axis">
          ${ticks.slice().reverse().map((tick) => `<span>${esc(chartTickLabel(tick, false))}</span>`).join("")}
        </div>
        <div class="daily-plot">
          <div class="daily-grid">
            ${ticks.map(() => `<div class="divider"></div>`).join("")}
          </div>
          <div class="daily-bars" style="grid-template-columns:repeat(${dates.length},1fr)">
            ${values.map((value) => `<span style="height:${value / max * 100}%"></span>`).join("")}
          </div>
        </div>
        <div class="daily-dates" style="grid-template-columns:repeat(${dates.length},1fr)">
          ${dates.map((date) => `<span>${esc(date)}</span>`).join("")}
        </div>
      </div>
      <span class="card-caption">Daily values ▸</span>
    </div>
  `
}

function renderStatsBody(theme, icons, palette) {
  const st = MOCK_DATA.stats
  const provCards = st.providers.map((p) => {
    const color = providerColor(p.id, theme, palette)
    const modelsHtml = p.expanded && p.models ? `
      <div class="divider" style="margin:3px 0"></div>
      <div class="models">
        ${p.models.map((m) => `
          <div class="model-row">
            <div class="model-top">
              <div>
                <div class="model-name">${esc(m.name)}</div>
                <div class="card-caption">${esc(m.meta)}</div>
              </div>
              <div class="model-nums">
                <div class="val-strong" style="font-size:10.5px">${esc(m.tokens)}</div>
                <div class="card-caption">${esc(m.cost)}</div>
              </div>
            </div>
            <div class="mini-track"><div class="mini-fill" style="width:${m.share}%;background:${color}"></div></div>
          </div>
        `).join("")}
      </div>
    ` : ""
    return `
      <div class="card" style="padding:9px 11px;gap:5px">
        <div class="stat-hdr">
          <div class="sec-hdr-left">
            ${svgIcon(icons, "provider-default", 13, color)}
            <span class="sec-title" style="font-size:11.5px">${esc(p.name)}</span>
            <span class="pct-faint">${p.share}%</span>
          </div>
          <div class="stat-nums">
            <span class="stat-cost">${esc(p.cost)}</span>
            <span class="val-strong" style="font-size:11px">${esc(p.tokens)}</span>
            <span class="chev">${p.expanded ? "▾" : "▸"}</span>
          </div>
        </div>
        <div class="card-caption">${esc(p.meta)}</div>
        <div class="mini-track" style="height:5px"><div class="mini-fill" style="width:${p.share}%;background:${color}"></div></div>
        ${modelsHtml}
      </div>
    `
  }).join("")

  return `
    <div class="card">
      <div class="opt-row">
        <div class="seg-mini"><span>Today</span><span class="active">7 days</span><span>30 days</span><span>All time</span></div>
        <span class="btn ghost">Export CSV</span>
      </div>
    </div>
    <div class="source-note">${esc(st.sourceLine)}</div>
    <div class="hero-pair">
      <div class="tile">
        <div class="tile-hdr">${svgIcon(icons, "tokens", 12, theme.textMuted)}<span>Total tokens</span></div>
        <div class="tile-val">${esc(st.total)}</div>
        <div class="tile-sub">${esc(st.totalSub)}</div>
      </div>
      <div class="tile">
        <div class="tile-hdr">${svgIcon(icons, "cost", 12, theme.textMuted)}<span>Total cost</span></div>
        <div class="tile-val">${esc(st.cost)}</div>
        <div class="tile-sub">${esc(st.costSub)}</div>
      </div>
    </div>
    ${renderDailyChartHtml(st.daily)}
    <div class="card" style="padding:8px 11px">
      <div class="kv-row"><span class="kv-k">Prompt cache hit rate</span><span class="kv-v">${esc(st.cacheHit)}</span></div>
    </div>
    <div class="section" style="gap:6px">
      <div class="sec-hdr"><div class="sec-hdr-left">${svgIcon(icons, "tokens", 13, theme.textMuted)}<span class="sec-title">Providers</span></div></div>
      ${provCards}
      <div class="card" style="padding:8px 11px;gap:3px">
        <div class="sec-hdr">
          <div class="sec-hdr-left">
            <span class="sec-title" style="font-size:11.5px;color:${theme.textBase}">Inactive providers</span>
            <span class="badge subtle">${st.inactive.count}</span>
          </div>
          <span class="chev">▸</span>
        </div>
        <div class="kv-row">
          <span class="card-caption">${st.inactive.share}% of tokens in range</span>
          <span class="stat-nums"><span class="stat-cost">${esc(st.inactive.cost)}</span><span class="kv-v">${esc(st.inactive.tokens)}</span></span>
        </div>
      </div>
    </div>
  `
}

function renderOptionsBody(theme, icons, palette, version) {
  const o = MOCK_DATA.options
  const switchEl = (on) => `<span class="switch${on ? " on" : ""}"><span class="knob"></span></span>`
  const labelsHtml = o.providers.map((p, i) => `
    ${i > 0 ? `<div class="divider"></div>` : ""}
    <div class="opt-row" style="min-height:19px">
      <div class="sec-hdr-left" style="gap:7px">
        ${svgIcon(icons, "provider-default", 13, providerColor(p.id, theme, palette))}
        <span class="opt-title">${esc(p.name)}</span>
        <span class="badge subtle">${esc(p.sub)}</span>
      </div>
      <span class="btn ghost" style="padding:1px 6px">Edit</span>
    </div>
  `).join("")

  return `
    <div class="section">
      <div class="sec-hdr"><span class="sec-title">Keys &amp; sources</span></div>
      <div class="card" style="padding:7px 10px;gap:4px">
        <div class="opt-row">
          <div class="sec-hdr-left" style="gap:7px">
            ${svgIcon(icons, "provider-default", 14, providerColor("deepseek", theme, palette))}
            <div>
              <div class="opt-title bold">DeepSeek balance</div>
              <div class="card-caption">${esc(o.deepseekStatus)}</div>
            </div>
          </div>
          <div class="btn-group">
            <span class="btn ghost">Update key</span>
            <span class="btn ghost">Remove</span>
          </div>
        </div>
        <div class="card-caption">Stored encrypted in your OS keychain / credential store.</div>
      </div>
      <div class="card" style="padding:7px 10px;gap:4px">
        <div class="opt-row">
          <div class="sec-hdr-left" style="gap:7px">
            ${svgIcon(icons, "provider-default", 14, theme.textMuted)}
            <div>
              <div class="opt-title bold">HTTP quota source</div>
              <div class="card-caption">${esc(o.customHost)}</div>
            </div>
          </div>
          <div class="btn-group">
            <span class="btn ghost">Edit</span>
            <span class="btn ghost">Remove</span>
          </div>
        </div>
        <div class="card-caption">Optional HTTPS T3 Code v1 quota JSON endpoint.</div>
      </div>
    </div>

    <div class="section">
      <div class="sec-hdr"><span class="sec-title">Display</span></div>
      <div class="card" style="padding:7px 10px;gap:5px">
        <div class="opt-row"><div><div class="opt-title">Header pill</div><div class="card-caption">Show live session total in top bar</div></div>${switchEl(true)}</div>
        <div class="divider"></div>
        <div class="opt-row"><div><div class="opt-title">Message footer</div><div class="card-caption">Show token count under replies</div></div>${switchEl(true)}</div>
        <div class="divider"></div>
        <div class="opt-row"><div><div class="opt-title">Hide $0.00</div><div class="card-caption">Suppress zero cost outside tooltips</div></div>${switchEl(false)}</div>
        <div class="divider"></div>
        <div class="opt-row"><div><div class="opt-title">Token estimates</div><div class="card-caption">Show local usage and ~tokens left on Limits cards</div></div>${switchEl(true)}</div>
        <div class="divider"></div>
        <div class="opt-row">
          <div class="opt-title">Thousands separator</div>
          <div class="seg-mini"><span>1.000</span><span class="active">1,000</span></div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="sec-hdr"><span class="sec-title">Data &amp; refresh</span></div>
      <div class="card" style="padding:7px 10px">
        <div class="opt-row">
          <div><div class="opt-title">Auto-refresh</div><div class="card-caption">While panel is open</div></div>
          <div class="seg-mini"><span class="active">1m</span><span>5m</span><span>Off</span></div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="sec-hdr"><span class="sec-title">Provider labels</span></div>
      <div class="card" style="padding:6px 10px;gap:4px">${labelsHtml}</div>
    </div>

    <div class="section">
      <div class="sec-hdr"><span class="sec-title">About</span></div>
      <div class="card" style="padding:7px 10px;gap:2px">
        <div class="opt-title bold">Token Tracker v${esc(version)}</div>
        <div class="card-caption">No telemetry or transcript uploads.</div>
      </div>
    </div>
  `
}

function panelCssVars(t) {
  return [
    `--bg-base:${t.bgBase}`,
    `--bg-panel:${t.bgPanel}`,
    `--surface-1:${t.surface1}`,
    `--surface-2:${t.surface2}`,
    `--border-weak:${t.borderWeak}`,
    `--border-strong:${t.borderStrong}`,
    `--text-strong:${t.textStrong}`,
    `--text-base:${t.textBase}`,
    `--text-weak:${t.textWeak}`,
    `--text-muted:${t.textMuted}`,
    `--text-faint:${t.textFaint}`,
    `--accent:${t.accent}`,
    `--status-success:${t.statusSuccess}`,
    `--status-info:${t.statusInfo}`,
    `--status-warning:${t.statusWarning}`,
    `--status-danger:${t.statusDanger}`,
  ].join(";")
}

function renderPanelHtml(tab, theme, icons, palette, version, extraStyle = "", extraClass = "") {
  let body = ""
  if (tab === "limits") body = renderLimitsBody(theme, icons, palette)
  else if (tab === "session") body = renderSessionBody(theme, icons)
  else if (tab === "stats") body = renderStatsBody(theme, icons, palette)
  else body = renderOptionsBody(theme, icons, palette, version)

  return `
    <div class="panel ${extraClass}" style="${panelCssVars(theme)};${extraStyle}">
      <div class="panel-chrome">
        <div class="panel-tab-active">
          ${svgIcon(icons, "context", 12, theme.textMuted)}
          <span>Token Tracker</span>
          <span class="chrome-x">×</span>
        </div>
      </div>
      <div class="panel-body">
        ${tabBarHtml(tab, theme)}
        <div class="panel-scroll ${tab === "limits" ? "gap-limits" : ""}">
          ${body}
        </div>
      </div>
    </div>
  `
}

const SHARED_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .stage {
    position: relative;
    overflow: hidden;
  }
  .panel {
    width: ${HERO_LAYOUT.panelWidth}px;
    height: ${HERO_LAYOUT.panelHeight}px;
    background: var(--bg-panel);
    border: 1px solid var(--border-strong);
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    color: var(--text-base);
  }
  .fanned {
    position: absolute;
    transform-origin: center 65%;
    box-shadow:
      0 26px 52px -12px rgba(0, 0, 0, 0.55),
      0 10px 22px -6px rgba(0, 0, 0, 0.35),
      0 0 0 1px rgba(255, 255, 255, 0.04) inset;
  }
  .panel-chrome {
    height: 36px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--bg-base);
    border-bottom: 1px solid var(--border-weak);
    flex-shrink: 0;
  }
  .panel-tab-active {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--text-strong);
    background: var(--surface-1);
    border: 1px solid var(--border-weak);
    border-radius: 6px;
    padding: 4px 8px;
  }
  .chrome-x { color: var(--text-faint); font-size: 12px; margin-left: 2px; }
  .panel-body {
    padding: 10px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-shrink: 0;
  }
  .tabs {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    background: var(--surface-1);
    border: 1px solid var(--border-weak);
    border-radius: 7px;
    padding: 2px;
  }
  .tab {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    padding: 3px 8px;
    border-radius: 5px;
  }
  .tab.active {
    color: var(--text-strong);
    background: var(--surface-2);
    font-weight: 600;
  }
  .topbar-right { display: inline-flex; align-items: center; gap: 5px; }
  .refresh-btn { font-size: 13px; color: var(--text-muted); padding: 0 3px; }
  .panel-scroll {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .panel-scroll.gap-limits { gap: 7px; }
  .card-limit { padding: 5px 10px; gap: 2px; }
  .card-limit .tok-1, .card-limit .tok-2 { font-size: 9px; line-height: 11px; }
  .section { display: flex; flex-direction: column; gap: 4px; }
  .sec-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .sec-hdr-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
  .sec-title { font-size: 12px; font-weight: 600; color: var(--text-strong); white-space: nowrap; }
  .badge {
    font-size: 9.5px;
    font-weight: 500;
    padding: 1px 6px;
    border-radius: 5px;
    line-height: 14px;
    white-space: nowrap;
  }
  .badge.subtle {
    background: var(--surface-2);
    color: var(--text-muted);
    border: 1px solid var(--border-weak);
  }
  .badge.warn { color: var(--status-warning); background: var(--surface-2); border: 1px solid var(--border-weak); }
  .card {
    background: var(--surface-1);
    border: 1px solid var(--border-weak);
    border-radius: 8px;
    padding: 8px 11px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .quota-row { display: flex; align-items: center; gap: 10px; }
  .quota-left { width: 88px; flex-shrink: 0; display: flex; flex-direction: column; gap: 1px; }
  .quota-bar-col { flex: 1; min-width: 0; }
  .card-label { font-size: 10.5px; color: var(--text-weak); }
  .card-caption { font-size: 9.5px; color: var(--text-faint); line-height: 1.25; }
  .big-line { display: flex; align-items: baseline; gap: 3px; }
  .big-val { font-size: 18px; font-weight: 650; color: var(--text-strong); letter-spacing: -0.02em; }
  .big-sub { font-size: 9.5px; color: var(--text-faint); }
  .bar-track {
    position: relative;
    width: 100%;
    background: var(--bg-base);
    border-radius: 6px;
    overflow: hidden;
  }
  .bar-fill { position: absolute; left: 0; top: 0; bottom: 0; }
  .pace-tick-wrap {
    position: absolute;
    top: 0;
    bottom: 0;
    transform: translateX(-50%);
    display: flex;
    align-items: stretch;
  }
  .pace-gap { width: 1px; background: var(--bg-base); }
  .pace-tick { width: 2px; background: var(--text-strong); }
  .reset-pill {
    position: absolute;
    right: 5px;
    bottom: 4px;
    font-size: 9.5px;
    color: var(--text-base);
    background: var(--bg-base);
    border-radius: 4px;
    padding: 2px 5px;
    line-height: 12px;
    white-space: nowrap;
  }
  .token-lines { display: flex; flex-direction: column; gap: 1px; }
  .tok-1 { font-size: 9.5px; color: var(--text-muted); }
  .tok-2 { font-size: 9px; color: var(--text-faint); }
  .wallet-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; }
  .wallet-meta { text-align: right; display: flex; flex-direction: column; gap: 1px; }
  .caption-line { font-size: 9.5px; color: var(--text-faint); white-space: nowrap; }
  .forecast { font-size: 9.5px; color: var(--status-warning); }

  .hero-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .tile {
    background: var(--surface-1);
    border: 1px solid var(--border-weak);
    border-radius: 8px;
    padding: 9px 10px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .tile-hdr { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; font-weight: 600; color: var(--text-muted); }
  .tile-val { font-size: 16px; font-weight: 650; color: var(--text-strong); letter-spacing: -0.02em; }
  .tile-sub { font-size: 9.5px; color: var(--text-faint); }

  .seg-bar {
    height: 8px;
    width: 100%;
    border-radius: 4px;
    overflow: hidden;
    display: flex;
    gap: 1.5px;
    background: var(--bg-base);
  }
  .legend { display: flex; flex-direction: column; gap: 6px; }
  .legend-row { display: flex; align-items: center; justify-content: space-between; font-size: 11px; }
  .legend-left { display: inline-flex; align-items: center; gap: 7px; color: var(--text-base); }
  .legend-right { display: inline-flex; align-items: center; gap: 8px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  .pct-faint { font-size: 9.5px; color: var(--text-faint); }
  .val-strong { font-size: 11px; font-weight: 600; color: var(--text-strong); }

  .ctx-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .ctx-ratio { font-size: 10.5px; color: var(--text-muted); }
  .divider { height: 1px; background: var(--border-weak); width: 100%; }
  .kv-list { display: flex; flex-direction: column; gap: 5px; padding: 1px 2px; }
  .kv-row { display: flex; align-items: center; justify-content: space-between; font-size: 10.5px; gap: 8px; }
  .kv-k { color: var(--text-weak); }
  .kv-v { color: var(--text-base); }
  .chev { font-size: 10.5px; color: var(--text-muted); }

  .source-note { font-size: 10px; color: var(--text-faint); }
  .daily-chart { display: grid; grid-template-columns: auto 1fr; gap: 3px 8px; }
  .daily-axis { display: flex; flex-direction: column; justify-content: space-between; text-align: right; }
  .daily-axis, .daily-dates { font-size: 9px; color: var(--text-muted); line-height: 12px; }
  .daily-plot { height: 88px; position: relative; min-height: 0; }
  .daily-grid, .daily-bars { position: absolute; top: 5px; left: 0; right: 0; bottom: 5px; display: flex; min-height: 0; }
  .daily-grid { flex-direction: column; justify-content: space-between; }
  .daily-bars { display: grid; align-items: end; }
  .daily-bars span { justify-self: center; width: 64%; background: var(--accent); border-radius: 2px 2px 0 0; }
  .daily-dates { grid-column: 2; display: grid; text-align: center; }
  .stat-hdr { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .stat-nums { display: inline-flex; align-items: center; gap: 6px; }
  .stat-cost { font-size: 9.5px; color: var(--text-muted); }
  .mini-track { height: 3.5px; width: 100%; border-radius: 3px; background: var(--bg-base); overflow: hidden; }
  .mini-fill { height: 100%; border-radius: 3px; }
  .models { display: flex; flex-direction: column; gap: 6px; }
  .model-row { display: flex; flex-direction: column; gap: 3px; }
  .model-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .model-name { font-size: 10.5px; font-weight: 600; color: var(--text-base); }
  .model-nums { text-align: right; }

  .opt-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .opt-title { font-size: 11px; color: var(--text-base); }
  .opt-title.bold { font-weight: 600; color: var(--text-strong); }
  .btn-group { display: inline-flex; align-items: center; gap: 4px; }
  .btn { font-size: 10px; font-weight: 500; padding: 2px 7px; border-radius: 5px; }
  .btn.ghost { color: var(--text-muted); background: var(--surface-2); border: 1px solid var(--border-weak); }
  .switch {
    width: 28px;
    height: 16px;
    border-radius: 99px;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    position: relative;
    flex-shrink: 0;
  }
  .switch.on { background: var(--accent); border-color: var(--accent); }
  .knob {
    position: absolute;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--text-strong);
    top: 1.5px;
    left: 2px;
  }
  .switch.on .knob { left: 13px; background: var(--bg-base); }
  .seg-mini {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    background: var(--bg-base);
    border: 1px solid var(--border-weak);
    border-radius: 6px;
    padding: 2px;
    font-size: 9.5px;
    color: var(--text-muted);
  }
  .seg-mini span { padding: 2px 6px; border-radius: 4px; }
  .seg-mini span.active { background: var(--surface-2); color: var(--text-strong); font-weight: 600; }
`

function buildHeroDocument(themeKeys, icons, palette, version, bgMode) {
  const bgCss = bgMode === "dark" ? "#0d1117" : bgMode === "light" ? "#f6f8fa" : "transparent"
  const cards = HERO_LAYOUT.windows.map((w, i) => {
    const theme = THEMES[themeKeys[i]] || THEMES["tokyo-night"]
    const style = `left:${w.x}px;top:${w.y}px;transform:rotate(${w.rotate}deg);z-index:${w.z}`
    return renderPanelHtml(w.tab, theme, icons, palette, version, style, "fanned")
  }).join("\n")
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>${SHARED_CSS}</style>
</head>
<body style="background:${bgCss};width:${HERO_LAYOUT.width}px;height:${HERO_LAYOUT.height}px">
  <div class="stage" style="width:${HERO_LAYOUT.width}px;height:${HERO_LAYOUT.height}px;background:${bgCss}">
    ${cards}
  </div>
</body>
</html>`
}

function buildSingleTabDocument(tab, themeKey, icons, palette, version, bgMode) {
  const theme = THEMES[themeKey] || THEMES["tokyo-night"]
  const bgCss = bgMode === "dark" ? "#0d1117" : bgMode === "light" ? "#f6f8fa" : "transparent"
  const height = FULL_TAB_HEIGHTS[tab] || HERO_LAYOUT.panelHeight
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>${SHARED_CSS}</style>
</head>
<body style="background:${bgCss};width:${HERO_LAYOUT.panelWidth + 24}px;height:${height + 24}px;padding:12px">
  ${renderPanelHtml(tab, theme, icons, palette, version, `height:${height}px`)}
</body>
</html>`
}

// ── Browser discovery & headless screenshot ─────────────────────────────────
function findBrowser() {
  const candidates = process.platform === "win32"
    ? [
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      ]
    : process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"]

  for (const c of candidates) {
    if (c.includes("/") || c.includes("\\")) {
      if (fs.existsSync(c)) return c
    } else {
      const r = spawnSync("which", [c], { encoding: "utf8" })
      if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
    }
  }
  throw new Error("Could not find Chrome, Edge, or Chromium for headless screenshot capture.")
}

let shotSeq = 0
function captureHtml(browser, html, outPng, width, height, scale) {
  fs.mkdirSync(path.dirname(outPng), { recursive: true })
  shotSeq += 1
  const id = `${process.pid}-${Date.now()}-${shotSeq}`
  const tmpHtml = path.join(os.tmpdir(), `token-tracker-shot-${id}.html`)
  const tmpProfile = path.join(os.tmpdir(), `token-tracker-profile-${id}`)
  fs.writeFileSync(tmpHtml, html, "utf8")
  try {
    const fileUrl = `file:///${tmpHtml.replaceAll("\\", "/")}`
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      `--user-data-dir=${tmpProfile}`,
      `--force-device-scale-factor=${scale}`,
      `--window-size=${width},${height}`,
      "--default-background-color=00000000",
      "--virtual-time-budget=1500",
      `--screenshot=${outPng}`,
      fileUrl,
    ]
    const res = spawnSync(browser, args, { encoding: "utf8" })
    if (res.status !== 0 || !fs.existsSync(outPng)) {
      throw new Error(`Headless capture failed (exit ${res.status}): ${res.stderr || res.stdout}`)
    }
  } finally {
    try { fs.rmSync(tmpHtml, { force: true }) } catch { /* Ignore */ }
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }) } catch { /* Ignore */ }
  }
}

function buildHeaderPillDocument(themeKey, bgMode) {
  const theme = THEMES[themeKey] || THEMES["tokyo-night"]
  const bgCss = bgMode === "dark" ? "#0d1117" : bgMode === "light" ? "#f6f8fa" : "transparent"
  const ring = `<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.5" stroke="${theme.borderStrong}" stroke-width="2.2"/><path d="M10 2.5A7.5 7.5 0 0 1 17.5 10" stroke="${theme.textStrong}" stroke-width="2.2" stroke-linecap="round"/></svg>`
  const panelIcon = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="${theme.textMuted}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="15" height="12" rx="2"/><rect x="10.5" y="4" width="7" height="6" rx="1"/></svg>`
  return `<!doctype html>
<html>
<head><meta charset="utf-8" /><style>${SHARED_CSS}</style></head>
<body style="background:${bgCss};width:420px;height:156px;padding:24px;display:flex;align-items:center;justify-content:center">
  <div style="width:100%;display:flex;align-items:center;justify-content:center;gap:12px;background:${theme.bgBase};border:1px solid ${theme.borderWeak};border-radius:12px;padding:12px 18px;box-shadow:0 8px 20px rgba(0,0,0,0.30)">
    ${ring}
    <span style="font-size:14px;font-weight:500;color:${theme.textMuted}">390k</span>
    ${panelIcon}
    <span style="display:inline-flex;align-items:center;background:${theme.surface2};border:1px solid ${theme.borderStrong};color:${theme.textStrong};font-size:14px;font-weight:600;border-radius:999px;padding:6px 14px;line-height:1;white-space:nowrap">1.28m · $1.42</span>
  </div>
</body>
</html>`
}

function buildMessageFooterDocument(themeKey, bgMode) {
  const theme = THEMES[themeKey] || THEMES["tokyo-night"]
  const bgCss = bgMode === "dark" ? "#0d1117" : bgMode === "light" ? "#f6f8fa" : "transparent"
  const copyIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="${theme.textMuted}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="7" height="8" rx="1.2"/><path d="M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h5.5a1 1 0 0 1 1 1v.5"/></svg>`
  return `<!doctype html>
<html>
<head><meta charset="utf-8" /><style>${SHARED_CSS}</style></head>
<body style="background:${bgCss};width:420px;height:168px;padding:26px;display:flex;align-items:center;justify-content:center">
  <div style="width:100%;display:flex;flex-direction:column;gap:9px;background:${theme.bgPanel};border:1px solid ${theme.borderWeak};border-radius:12px;padding:16px 18px;box-shadow:0 8px 20px rgba(0,0,0,0.30)">
    <div style="font-size:14px;color:${theme.textStrong};font-weight:500">All checks passed. Ready to deploy.</div>
    <div style="display:inline-flex;align-items:center">${copyIcon}</div>
    <div style="font-size:12px;color:${theme.textFaint};display:inline-flex;align-items:center;gap:4px">
      <span>Tokens</span>
      <span style="color:${theme.textMuted};font-weight:500">48.2k</span>
      <span>· 82% cached</span>
      <span>· $0.06</span>
      <span class="btn ghost" style="margin-left:4px">Details</span>
    </div>
  </div>
</body>
</html>`
}

function buildLogoDocument(scheme, leftThemeKey, rightThemeKey, palette, bgMode) {
  const isLight = scheme === "light"
  const bgCss = bgMode === "dark" ? "#0d1117" : bgMode === "light" ? "#f6f8fa" : "transparent"
  const leftTheme = THEMES[leftThemeKey] || THEMES["tokyo-night"]
  const rightTheme = THEMES[rightThemeKey] || THEMES["rose-pine"]
  const titleColor = isLight ? "#18181b" : "#f4f4f5"
  const subColor = isLight ? "#52525b" : "#a1a1aa"
  const codexDot = isLight ? "#27272a" : "#e6e6e6"
  const pColors = isLight ? palette.light : palette.dark
  const cardShadow = isLight
    ? "0 18px 40px -10px rgba(0,0,0,0.22), 0 6px 14px -4px rgba(0,0,0,0.12)"
    : "0 20px 44px -10px rgba(0,0,0,0.55), 0 8px 18px -5px rgba(0,0,0,0.35)"

  const ringMark = `<svg width="70" height="70" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0">
    <circle cx="32" cy="32" r="22" stroke="${pColors.claude}" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="23 120" stroke-dashoffset="0"/>
    <circle cx="32" cy="32" r="22" stroke="${codexDot}" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="23 120" stroke-dashoffset="-27.6"/>
    <circle cx="32" cy="32" r="22" stroke="${pColors.agy}" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="23 120" stroke-dashoffset="-55.2"/>
    <circle cx="32" cy="32" r="22" stroke="${pColors.deepseek}" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="23 120" stroke-dashoffset="-82.8"/>
    <circle cx="32" cy="32" r="22" stroke="${pColors.mistral}" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="23 120" stroke-dashoffset="-110.4"/>
    <circle cx="32" cy="32" r="6" fill="${codexDot}"/>
  </svg>`

  const ctxRing = `<svg width="19" height="19" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.5" stroke="${leftTheme.borderStrong}" stroke-width="2.2"/><path d="M10 2.5A7.5 7.5 0 0 1 17.5 10" stroke="${leftTheme.textStrong}" stroke-width="2.2" stroke-linecap="round"/></svg>`
  const panelIcon = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="${leftTheme.textMuted}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="15" height="12" rx="2"/><rect x="10.5" y="4" width="7" height="6" rx="1"/></svg>`
  const copyIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="${rightTheme.textMuted}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="7" height="8" rx="1.2"/><path d="M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h5.5a1 1 0 0 1 1 1v.5"/></svg>`

  const providerDots = [pColors.claude, codexDot, pColors.agy, pColors.deepseek, pColors.mistral]
    .map((c) => `<span style="width:8px;height:8px;border-radius:50%;background:${c};display:inline-block"></span>`)
    .join("")

  return `<!doctype html>
<html>
<head><meta charset="utf-8" /><style>${SHARED_CSS}</style></head>
<body style="background:${bgCss};width:1520px;height:280px;padding:34px 56px;display:flex;align-items:center;justify-content:space-between">
  <div style="transform:rotate(-3.2deg);background:${leftTheme.bgPanel};border:1px solid ${leftTheme.borderStrong};border-radius:14px;padding:13px 18px;display:flex;flex-direction:column;gap:9px;box-shadow:${cardShadow};min-width:274px;flex-shrink:0">
    <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.07em;color:${leftTheme.textMuted};font-weight:600">Session Header</span>
    <div style="display:flex;align-items:center;gap:11px">
      ${ctxRing}
      <span style="font-size:14px;color:${leftTheme.textMuted};font-weight:500">390k</span>
      ${panelIcon}
      <span style="display:inline-flex;align-items:center;background:${leftTheme.surface2};border:1px solid ${leftTheme.borderStrong};color:${leftTheme.textStrong};font-size:13.5px;font-weight:600;border-radius:999px;padding:6px 13px;line-height:1;white-space:nowrap">1.28m · $1.42</span>
    </div>
  </div>

  <div style="display:flex;align-items:center;gap:22px;padding:0 24px">
    ${ringMark}
    <div style="display:flex;flex-direction:column;gap:7px">
      <div style="display:flex;align-items:center;gap:14px">
        <span style="font-size:54px;font-weight:750;letter-spacing:-0.035em;color:${titleColor};line-height:1;white-space:nowrap">Token Tracker</span>
      </div>
      <div style="display:flex;align-items:center;gap:14px">
        <span style="font-size:16px;font-weight:450;color:${subColor};white-space:nowrap">Live session usage, provider limits &amp; wallet balances for OpenCode</span>
        <span style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0">${providerDots}</span>
      </div>
    </div>
  </div>

  <div style="transform:rotate(3.2deg);background:${rightTheme.bgPanel};border:1px solid ${rightTheme.borderStrong};border-radius:14px;padding:13px 18px;display:flex;flex-direction:column;gap:7px;box-shadow:${cardShadow};min-width:274px;flex-shrink:0">
    <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.07em;color:${rightTheme.textMuted};font-weight:600">Message Footer</span>
    <div style="font-size:13.5px;color:${rightTheme.textStrong};font-weight:500;white-space:nowrap">All checks passed. Ready to deploy.</div>
    <div style="display:inline-flex;align-items:center">${copyIcon}</div>
    <div style="font-size:12px;color:${rightTheme.textFaint};display:inline-flex;align-items:center;gap:4px">
      <span>Tokens</span>
      <span style="color:${rightTheme.textMuted};font-weight:500">48.2k</span>
      <span>· 82% cached</span>
      <span>· $0.06</span>
      <span class="btn ghost" style="margin-left:4px">Details</span>
    </div>
  </div>
</body>
</html>`
}

// ── Main ────────────────────────────────────────────────────────────────────
const opts = parseArgs(process.argv.slice(2))
const icons = readIcons()
const version = readVersion()
const palette = readProviderColors()
const browser = findBrowser()

for (const t of opts.themes) {
  if (!THEMES[t]) {
    throw new Error(`Unknown theme "${t}". Available: ${Object.keys(THEMES).join(", ")}`)
  }
}

const heroHtml = buildHeroDocument(opts.themes, icons, palette, version, opts.bg)
if (opts.html) {
  fs.mkdirSync(path.dirname(opts.html), { recursive: true })
  fs.writeFileSync(opts.html, heroHtml, "utf8")
  console.log(`Saved HTML preview: ${opts.html}`)
}

captureHtml(browser, heroHtml, opts.out, HERO_LAYOUT.width, HERO_LAYOUT.height, opts.scale)
console.log(`Generated hero screenshot: ${opts.out} (${HERO_LAYOUT.width * opts.scale}x${HERO_LAYOUT.height * opts.scale})`)

const outDir = path.dirname(opts.out)
const rightTheme = opts.themes[opts.themes.length - 1] || opts.themes[0]
for (const scheme of ["dark", "light"]) {
  const logoOut = path.join(outDir, `logo-${scheme}.png`)
  captureHtml(browser, buildLogoDocument(scheme, opts.themes[0], rightTheme, palette, opts.bg), logoOut, 1520, 280, opts.scale)
  console.log(`Generated logo (${scheme}): ${logoOut} (${1520 * opts.scale}x${280 * opts.scale})`)
}

const pillOut = path.join(outDir, "header-pill.png")
captureHtml(browser, buildHeaderPillDocument(opts.themes[0], opts.bg), pillOut, 420, 156, opts.scale)
console.log(`Generated header pill screenshot: ${pillOut} (${420 * opts.scale}x${156 * opts.scale})`)

const footerOut = path.join(outDir, "message-footer.png")
captureHtml(browser, buildMessageFooterDocument(opts.themes[0], opts.bg), footerOut, 420, 168, opts.scale)
console.log(`Generated message footer screenshot: ${footerOut} (${420 * opts.scale}x${168 * opts.scale})`)

if (opts.tabs) {
  for (let i = 0; i < HERO_LAYOUT.windows.length; i += 1) {
    const tab = HERO_LAYOUT.windows[i].tab
    const themeKey = opts.themes[i] || opts.themes[0]
    const outTab = path.join(outDir, `${tab}.png`)
    const tabHeight = FULL_TAB_HEIGHTS[tab] || HERO_LAYOUT.panelHeight
    const tabHtml = buildSingleTabDocument(tab, themeKey, icons, palette, version, opts.bg)
    captureHtml(browser, tabHtml, outTab, HERO_LAYOUT.panelWidth + 24, tabHeight + 24, opts.scale)
    console.log(`Generated tab screenshot: ${outTab} (${(HERO_LAYOUT.panelWidth + 24) * opts.scale}x${(tabHeight + 24) * opts.scale})`)
  }
}

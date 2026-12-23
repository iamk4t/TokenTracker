const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const {
  DEEPSEEK_KEY_SECRET, CREDENTIAL_WORKER, validateQuotaUrl, validBearerToken, channel,
  finishCredentialUpdate, customStore, readCustomQuotaConfig,
} = require("./quota-config")
const {
  DAY_MS, STATS_PATH, STATS_RANGES, statsPeriod, chartTicks, chartTickLabel,
  usageCsv, quotaSamples, quotaForecast, quotaTokenSample, quotaTokensRemaining, quotaTotalTokensEstimate, contextTurns, observeCompaction,
} = require("./usage-history")

const PANEL_ID = "usage"
const TURN_DETAILS_DIALOG = "turn-details"
const PLUGIN_VERSION = "2.0.5"
const STREAM_THROTTLE_MS = 150
const MAX_CACHED_SESSIONS = 64
const ACTIVE_TAB_STORE = "activeTab"
const CTX_EXPANDED_STORE = "contextDetailsOpen"
const SHOW_HEADER_PILL_STORE = "showHeaderPill"
const SHOW_FOOTER_STORE = "showMessageFooter"
const HIDE_ZERO_COST_STORE = "hideZeroCost"
const SHOW_TOKEN_ESTIMATES_STORE = "showTokenEstimates"
const NUMBER_SEP_STORE = "numberSeparator"
const REFRESH_MIN_STORE = "refreshIntervalMin"
const PLAN_LABELS_STORE = "planLabels"

function detectDefaultNumberSep() {
  try {
    const sample = (1000).toLocaleString()
    if (sample.includes(".")) return "."
    if (sample.includes(",")) return ","
  } catch {
    // Fallback
  }
  return ","
}

let activeNumberSep = detectDefaultNumberSep()

// ── Shared styles (frozen so the host decodes them once) ────────────────────
const CARD_FRAME = Object.freeze({
  w: "full",
  radius: 8,
  fill: "surface-1",
  border: "border-weak",
})
const STAT_TILE_FRAME = Object.freeze({
  grow: 1,
  minW: 0,
  radius: 8,
  fill: "surface-1",
  border: "border-weak",
})
const SECTION_LABEL = Object.freeze({
  size: 11,
  weight: "semibold",
  color: "text-muted",
})
const VALUE_TABULAR = Object.freeze({
  size: 12,
  color: "text-base",
  tabular: true,
})
const CAPTION = Object.freeze({
  size: 10,
  color: "text-faint",
  wrap: true,
})
const CAPTION_TABULAR = Object.freeze({
  size: 10,
  color: "text-faint",
  tabular: true,
  wrap: true,
})

// ── Provider metadata & theme-aware muted fills ─────────────────────────────
const PROVIDER_NAMES = Object.freeze({
  deepseek: "DeepSeek",
  openai: "OpenAI",
  chatgpt: "ChatGPT",
  codex: "ChatGPT · Codex",
  anthropic: "Anthropic",
  claude: "Claude",
  "claude-agent": "Claude",
  google: "Google",
  gemini: "Gemini",
  "google-agy": "Antigravity",
  "google-agy-acp": "Antigravity",
  "google-gemini-cli": "Gemini CLI",
  "google-ai-plan": "Google AI",
  antigravity: "Antigravity",
  opencode: "OpenCode",
  "opencode-go": "OpenCode Go",
  "github-copilot": "GitHub Copilot",
  copilot: "GitHub Copilot",
  xai: "xAI",
  grok: "Grok",
  openrouter: "OpenRouter",
  mistral: "Mistral",
  groq: "Groq",
  ollama: "Ollama",
  lmstudio: "LM Studio",
})

// Exact OpenAPI SessionContextUsage.BucketID labels
const BUCKET_LABELS = Object.freeze({
  codemode: "Code mode",
  files: "Files",
  shell: "Shell output",
  agents: "Subagents",
  media: "Attachments",
  compaction: "Compaction",
  notices: "Notices",
  skills: "Skills",
  agents_global: "Global instructions",
  agents_local: "Local instructions",
  mcp: "MCP tools",
  cm_catalog: "Code mode catalog",
  baseline: "Base prompt",
  reasoning: "Thinking",
  chat: "Conversation",
})

const hexColor = (hex) => (typeof ui.hex === "function" ? ui.hex(hex) : hex)

function providerTone(kind, isDark) {
  const codex = { fill: "text-strong", track: "bg-base", marker: "text-strong", accent: "text-strong" }
  const warn = { fill: "status-warning", track: "bg-base", marker: "text-strong", accent: "status-warning" }
  const danger = { fill: "status-danger", track: "bg-base", marker: "text-strong", accent: "status-danger" }
  const claudeHex = hexColor("#d97757")
  const opencodeHex = hexColor("#5b9bbd")
  const agyHex = hexColor("#8c7bd1")
  const grokHex = hexColor(isDark ? "#a1a1aa" : "#52525b")
  const cursorHex = hexColor("#8b8b8b")
  const piHex = hexColor("#4d9f8a")
  const museHex = hexColor("#0866ff")
  const deepseekHex = hexColor(isDark ? "#5c82d6" : "#3d63b8")
  const mistralHex = hexColor(isDark ? "#e8a838" : "#c88412")

  const map = {
    codex,
    claude: { fill: claudeHex, track: "bg-base", marker: "text-strong", accent: claudeHex },
    anthropic: { fill: claudeHex, track: "bg-base", marker: "text-strong", accent: claudeHex },
    opencode: { fill: opencodeHex, track: "bg-base", marker: "text-strong", accent: opencodeHex },
    agy: { fill: agyHex, track: "bg-base", marker: "text-strong", accent: agyHex },
    google: { fill: agyHex, track: "bg-base", marker: "text-strong", accent: agyHex },
    grok: { fill: grokHex, track: "bg-base", marker: "text-strong", accent: grokHex },
    xai: { fill: grokHex, track: "bg-base", marker: "text-strong", accent: grokHex },
    cursor: { fill: cursorHex, track: "bg-base", marker: "text-strong", accent: cursorHex },
    pi: { fill: piHex, track: "bg-base", marker: "text-strong", accent: piHex },
    muse: { fill: museHex, track: "bg-base", marker: "text-strong", accent: museHex },
    deepseek: { fill: deepseekHex, track: "bg-base", marker: "text-strong", accent: deepseekHex },
    mistral: { fill: mistralHex, track: "bg-base", marker: "text-strong", accent: mistralHex },
    warn,
    danger,
  }
  return map[kind] || codex
}

function guessProviderKind(name) {
  const s = String(name || "").toLowerCase()
  if (s.includes("antigravity") || s.includes("agy")) return "agy"
  if (s.includes("claude") || s.includes("fable") || s.includes("opus") || s.includes("sonnet")) return "claude"
  if (s.includes("anthropic")) return "anthropic"
  if (s.includes("deepseek")) return "deepseek"
  if (s.includes("opencode")) return "opencode"
  if (s.includes("openrouter")) return "openrouter"
  if (s.includes("omniroute")) return "omniroute"
  if (s.includes("ollama")) return "ollama"
  if (s.includes("unsloth")) return "unsloth"
  if (s.includes("cerebras")) return "cerebras"
  if (s.includes("azure")) return "azure"
  if (s.includes("copilot")) return "github-copilot"
  if (s.includes("perplexity")) return "perplexity"
  if (s.includes("fireworks")) return "fireworks"
  if (s.includes("together")) return "together"
  if (s.includes("mistral")) return "mistral"
  if (s.includes("nvidia")) return "nvidia"
  if (s.includes("cohere")) return "cohere"
  if (s.includes("groq")) return "groq"
  if (s.includes("xai") || s.includes("grok")) return "xai"
  if (s.includes("google") || s.includes("gemini")) return "google"
  if (s.includes("openai") || s.includes("chatgpt") || s.includes("codex")) return "codex"
  return "default"
}

const PROVIDER_ICON = "provider-default"

function prettyProviderName(id, nameMap) {
  const raw = String(id || "").trim()
  if (!raw) return "Unknown"
  const lower = raw.toLowerCase()
  if (PROVIDER_NAMES[lower]) return PROVIDER_NAMES[lower]
  if (lower.startsWith("google-agy")) return "Antigravity"
  if (nameMap && nameMap.has(raw)) {
    const mapped = String(nameMap.get(raw) || "").trim()
    if (mapped && mapped !== mapped.toLowerCase()) {
      const cleaned = mapped.replace(/\s*\(ACP\)\s*$/i, "").replace(/\bCLI$/i, "").trim()
      if (/^antigravity\b/i.test(cleaned)) return "Antigravity"
      return cleaned || mapped
    }
  }
  return raw
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => {
      const lp = part.toLowerCase()
      if (PROVIDER_NAMES[lp]) return PROVIDER_NAMES[lp]
      return part.charAt(0).toUpperCase() + part.slice(1)
    })
    .join(" ")
}

function prettyBucketName(id) {
  const raw = String(id || "").trim()
  const lower = raw.toLowerCase()
  if (BUCKET_LABELS[lower]) return BUCKET_LABELS[lower]
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

// ── Formatting, validation & security helpers ──────────────────────────────
function finiteOrNull(value) {
  if (value == null || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function compact(value) {
  const n = finiteOrNull(value)
  if (n == null) return "0"
  const abs = Math.abs(n)
  const sign = n < 0 ? "-" : ""
  if (abs >= 999950) return `${sign}${(abs / 1000000).toFixed(1)}m`
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}k`
  return `${sign}${Math.round(abs)}`
}

function exact(value) {
  const n = Math.round(finiteOrNull(value) || 0)
  const sign = n < 0 ? "-" : ""
  return `${sign}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, activeNumberSep)}`
}

function formatCurrencyAmount(value, currency, minFrac, maxFrac) {
  const n = finiteOrNull(value)
  if (n == null) return "\u2014"
  const code = String(currency || "USD").trim().toUpperCase() || "USD"
  const abs = Math.abs(n)
  if (abs > 0 && abs < 0.0001) {
    const sign = n < 0 ? "-" : ""
    const prefix = code === "USD" ? "$" : `${code} `
    return `${sign}<${prefix}0.0001`
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      currencyDisplay: code === "USD" ? "narrowSymbol" : "code",
      minimumFractionDigits: minFrac,
      maximumFractionDigits: maxFrac,
    }).format(n)
  } catch {
    const sign = n < 0 ? "-" : ""
    return `${sign}${code} ${abs.toFixed(minFrac)}`
  }
}

function money(value, currency) {
  const n = finiteOrNull(value)
  if (n == null) return "\u2014"
  const abs = Math.abs(n)
  if (abs >= 1 || abs === 0) return formatCurrencyAmount(n, currency, 2, 2)
  if (abs >= 0.01) return formatCurrencyAmount(n, currency, 3, 3)
  return formatCurrencyAmount(n, currency, 4, 4)
}

function moneyExact(value, currency) {
  return formatCurrencyAmount(value, currency, 2, 2)
}

function sanitizeError(err, fallback) {
  const raw = String((err && err.message) || err || "").trim()
  if (!raw) return fallback || "Request failed"
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, "Bearer [redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, (m) => {
      try {
        const u = new URL(m)
        return `${u.origin}${u.pathname}`
      } catch {
        return "[url]"
      }
    })
    .replace(/\s+/g, " ")
    .slice(0, 120)
}

async function fetchQuotaJson(Process, isWindows, endpoint, token = "") {
  const { url, isLoopback } = endpoint
  const tls = url.startsWith("https://")
  if (token && (!tls || !validBearerToken(token))) throw new Error("Invalid quota authentication")
  const headers = ['header = "Accept: application/json"']
  if (token) headers.push(`header = "Authorization: Bearer ${token}"`)
  // --disable must be first: never read user curl settings that could enable redirects.
  const args = [
    "--disable", "--silent", "--globoff", "--max-redirs", "0",
    "--proto", tls ? "=https" : "=http", "--max-time", "12",
    "--max-filesize", "1048576", "--write-out", "\\n%{http_code}",
  ]
  if (isLoopback) args.push("--noproxy", "*")
  args.push("--config", "-")
  let result
  try {
    result = await Process.RunAsync({
      program: isWindows ? "curl.exe" : "curl",
      args,
      env: { SSLKEYLOGFILE: "" },
      stdin: [...headers, `url = ${JSON.stringify(url)}`, ""].join("\n"),
      timeout: 15,
    })
  } catch {
    // Process errors can contain the request. Report only fixed, safe messages.
  }
  if (!result?.ok || typeof result.stdout !== "string" || result.stdout.length > 1048581) {
    throw new Error("Could not read quota data. Check that curl is installed and the endpoint is reachable.")
  }
  const response = result.stdout.trimEnd()
  const split = response.lastIndexOf("\n")
  const status = Number(response.slice(split + 1))
  if (split < 0 || !Number.isInteger(status) || status < 200 || status >= 300) {
    throw new Error(status >= 300 && status < 400
      ? "The endpoint redirected. Configure its final URL directly."
      : Number.isInteger(status) && status >= 400 && status <= 599
        ? `Source returned HTTP ${status}.`
        : "Source returned an invalid response.")
  }
  try {
    return JSON.parse(response.slice(0, split))
  } catch {
    throw new Error("Source did not return valid quota JSON.")
  }
}

function clamp(value, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
}

function parseResetMs(resetsAt) {
  if (resetsAt == null || resetsAt === "") return null
  let num = null
  if (typeof resetsAt === "number") {
    num = resetsAt
  } else {
    const s = String(resetsAt).trim()
    if (/^\d+(\.\d+)?$/.test(s)) num = Number(s)
  }
  if (num != null) {
    if (!Number.isFinite(num) || num <= 0) return null
    const ms = num < 1e12 ? num * 1000 : num
    return Number.isFinite(ms) ? ms : null
  }
  const ms = Date.parse(String(resetsAt))
  return Number.isFinite(ms) ? ms : null
}

function formatResetShort(resetsAt) {
  const ms = parseResetMs(resetsAt)
  if (ms == null) return null
  const diff = ms - Date.now()
  if (diff <= 0) return "now"
  const totalMinutes = Math.floor(diff / 60000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m`
  return "<1m"
}

function windowDurationMs(windowKey) {
  const key = String(windowKey || "").toLowerCase()
  if (key.includes("5h") || key.includes("rolling") || key.includes("session")) return 5 * 3600 * 1000
  if (key.includes("daily") || key.includes("day")) return 24 * 3600 * 1000
  if (key.includes("weekly") || key.includes("week")) return 7 * 24 * 3600 * 1000
  if (key.includes("monthly") || key.includes("month")) return 30 * 24 * 3600 * 1000
  return null
}

function quotaWindowOrder(windowKey, label, windowMinutes) {
  const text = `${windowKey || ""} ${label || ""}`.toLowerCase()
  const mins = finiteOrNull(windowMinutes)
  if (mins != null && mins > 0 && mins <= 360) return 10
  if (text.includes("rolling") || text.includes("session") || /(^|[^0-9])5h/.test(text)) return 10
  if (text.includes("daily") || /(^|[^0-9])24h/.test(text) || /\bday\b/.test(text)) return 20
  if (text.includes("weekly") || text.includes("week") || /(^|[^0-9])7d/.test(text)) return 30
  if (text.includes("monthly") || text.includes("month") || /(^|[^0-9])30d/.test(text)) return 40
  return 50
}

function sortQuotaWindows(windows, keyOf, labelOf, minutesOf) {
  return (Array.isArray(windows) ? windows : [])
    .map((item, index) => ({ item, index, order: quotaWindowOrder(keyOf(item), labelOf(item), minutesOf(item)) }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map((entry) => entry.item)
}

function codexWindowMeta(minutes) {
  const m = Number(minutes) || 0
  if (m > 0 && m <= 360) return { key: "5h", label: "Session" }
  if (m >= 1200 && m <= 1600) return { key: "daily", label: "Daily" }
  if (m >= 9000 && m <= 11500) return { key: "weekly", label: "Weekly" }
  if (m >= 40000) return { key: "monthly", label: "Monthly" }
  return { key: "", label: m > 0 ? `${Math.round(m / 60)}h` : "Limit" }
}

function paceRemainingPct(resetsAt, windowKey, windowMinutes) {
  const ms = parseResetMs(resetsAt)
  const mins = finiteOrNull(windowMinutes)
  const dur = mins != null && mins > 0 ? mins * 60 * 1000 : windowDurationMs(windowKey)
  if (ms == null || !dur) return null
  const left = ms - Date.now()
  if (left <= 0 || left >= dur) return null
  return clamp((left / dur) * 100, 1, 99)
}

const QUOTA_TOKEN_PROVIDERS = Object.freeze({
  codex: ["openai", "codex"],
  opencode: ["opencode"],
  agy: ["google-agy-acp", "google-agy", "antigravity"],
  deepseek: ["deepseek"],
})
function roundQuotaTokens(value) {
  const abs = Math.abs(value)
  if (!Number.isFinite(value) || abs <= 0) return 0
  let step = 1
  if (abs >= 100000000) step = 1000000
  else if (abs >= 10000000) step = 100000
  else if (abs >= 1000000) step = 10000
  else if (abs >= 100000) step = 1000
  else if (abs >= 10000) step = 100
  else if (abs >= 1000) step = 10
  return Math.max(1, Math.round(value / step) * step)
}

function formatPctForTip(pct) {
  const n = finiteOrNull(pct)
  if (n == null) return "0"
  const rounded = Math.round(n * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "")
}

function agyGroupFamily(group) {
  const text = `${(group && group.id) || ""} ${(group && group.name) || ""}`.toLowerCase()
  if (text.includes("claude") || text.includes("anthropic")) return "claude"
  if (text.includes("gemini")) return "gemini"
  if (text.includes("openai") || text.includes("codex") || /\bgpt\b/.test(text)) return "openai"
  return null
}

function modelMatchesFamily(model, family) {
  if (!family) return true
  const text = `${(model && model.id) || ""} ${(model && model.modelID) || ""} ${(model && model.name) || ""}`.toLowerCase()
  if (family === "claude") return text.includes("claude") || text.includes("anthropic")
  if (family === "gemini") return text.includes("gemini")
  if (family === "openai") return text.includes("openai") || text.includes("codex") || /\bgpt\b/.test(text) || /\bo[134](-|\b)/.test(text)
  return true
}

function quotaProviderIdsForKind(kind) {
  const k = String(kind || "").toLowerCase()
  if (!k || k === "default") return []
  if (k === "codex" || k === "openai") return ["openai", "codex"]
  if (k === "agy" || k === "google" || k === "antigravity") return ["google-agy-acp", "google-agy", "antigravity", "google"]
  if (k === "claude" || k === "anthropic") return ["anthropic", "claude"]
  return [k]
}

function collectQuotaWindows(openCode, codex, agy, now, custom) {
  const jobs = []
  const add = (key, providerIds, resetsAt, durationMs, reading, modelFilter = null) => {
    const end = parseResetMs(resetsAt)
    if (!providerIds || providerIds.length === 0 || end == null || !durationMs || end <= now) return
    const from = Math.max(0, end - durationMs)
    if (from >= now) return
    const asOf = reading.live !== false && reading.updatedAt > from && reading.updatedAt < end
      ? reading.updatedAt : null
    jobs.push({ key, providerIds, from, asOf, modelFilter })
  }
  const go = openCode?.data?.go
  if (go) {
    add("go-rolling", QUOTA_TOKEN_PROVIDERS.opencode, go.rolling?.resetsAt, windowDurationMs("5h"), openCode)
    add("go-weekly", QUOTA_TOKEN_PROVIDERS.opencode, go.weekly?.resetsAt, windowDurationMs("weekly"), openCode)
    add("go-monthly", QUOTA_TOKEN_PROVIDERS.opencode, go.monthly?.resetsAt, windowDurationMs("monthly"), openCode)
  }
  for (const w of (codex && codex.windows) || []) {
    if (!w || !w.id) continue
    const dur = w.windowMinutes > 0 ? w.windowMinutes * 60 * 1000 : windowDurationMs(w.windowKey)
    add(`codex-${w.id}`, QUOTA_TOKEN_PROVIDERS.codex, w.resetsAt, dur, codex)
  }
  const agyGroups = (agy && agy.groups) || []
  for (let gi = 0; gi < agyGroups.length; gi += 1) {
    const group = agyGroups[gi]
    const family = agyGroups.length > 1 ? agyGroupFamily(group) : null
    if (agyGroups.length > 1 && (!family || agyGroups.filter((g) => agyGroupFamily(g) === family).length > 1)) continue
    const filter = family ? (m) => modelMatchesFamily(m, family) : null
    for (const b of (group && group.buckets) || []) {
      if (!b || !b.id) continue
      add(`agy-${gi}-${b.id}`, QUOTA_TOKEN_PROVIDERS.agy, b.resetsAt, windowDurationMs(b.windowKey), agy, filter)
    }
  }
  const accounts = custom && custom.status === "ready" && Array.isArray(custom.accounts) ? custom.accounts : []
  for (const acc of accounts) {
    if (!acc) continue
    const providerIds = quotaProviderIdsForKind(guessProviderKind(acc.label))
    if (!providerIds.length) continue
    for (const w of Array.isArray(acc.windows) ? acc.windows : []) {
      if (!w || !w.id) continue
      add(`cw-${acc.id}-${w.id}`, providerIds, w.resetsAt, windowDurationMs(w.windowKey), custom)
    }
  }
  return jobs
}

function localProviderUsage(statsRes, providerIds, modelFilter) {
  const data = statsRes && statsRes.json && statsRes.json.data
  if (!data || !Array.isArray(data.models)) return null
  let tokens = 0
  let uncachedTokens = 0
  let cost = 0
  let pricedTokens = 0
  let pricedUncachedTokens = 0
  let pricedCost = 0
  for (const entry of data.models) {
    const m = (entry && entry.model) || {}
    const pid = String(m.providerID || "")
    if (!providerIds.includes(pid)) continue
    if (typeof modelFilter === "function" && !modelFilter(m)) continue
    const u = withTotal(readUsage(entry))
    const entryUncached = u.input + u.output + u.reasoning + u.cacheWrite
    const entryCost = finiteOrNull(entry && entry.cost) ?? 0
    tokens += u.total
    uncachedTokens += entryUncached
    cost += entryCost
    if (entryCost > 0) {
      pricedTokens += u.total
      pricedUncachedTokens += entryUncached
      pricedCost += entryCost
    }
  }
  return { tokens, uncachedTokens, cost, pricedTokens, pricedUncachedTokens, pricedCost }
}

function localTokensByProviderIds(statsRes, providerIds, modelFilter) {
  const usage = localProviderUsage(statsRes, providerIds, modelFilter)
  return usage ? { uncached: usage.uncachedTokens, total: usage.tokens } : null
}

function estimateDeepSeekTokensLeft(balance, usage) {
  const bal = finiteOrNull(balance)
  const tokens = finiteOrNull(usage && usage.pricedUncachedTokens)
  const cost = finiteOrNull(usage && usage.pricedCost)
  if (bal == null || tokens == null || tokens <= 0 || cost == null || cost <= 0) return null
  return Math.max(0, roundQuotaTokens((bal * tokens) / cost))
}

function estimateDeepSeekTotalTokensLeft(balance, usage) {
  const bal = finiteOrNull(balance)
  const tokens = finiteOrNull(usage && usage.pricedTokens)
  const cost = finiteOrNull(usage && usage.pricedCost)
  if (bal == null || tokens == null || tokens <= 0 || cost == null || cost <= 0) return null
  return Math.max(0, roundQuotaTokens((bal * tokens) / cost))
}

function formatSinceDate(ms) {
  const n = finiteOrNull(ms)
  if (n == null || n <= 0) return null
  try {
    return new Date(n).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
  } catch {
    return null
  }
}

function formatAge(ts) {
  if (!ts) return "Not loaded"
  const secs = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (secs < 10) return "Just now"
  if (secs < 60) return `${secs}s ago`
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`
  return `${Math.floor(secs / 86400)}d ago`
}

function formatRefreshAge(ts, now) {
  if (!ts) return null
  const secs = Math.max(0, Math.floor(((now != null ? now : Date.now()) - ts) / 1000))
  if (secs < 10) return "Checked"
  if (secs < 60) return `${secs}s`
  if (secs < 3600) return `${Math.floor(secs / 60)}m`
  return `${Math.floor(secs / 3600)}h`
}

function windowLabel(windowKey, fallback) {
  const key = String(windowKey || "").toLowerCase()
  if (key === "5h" || key === "rolling" || key === "session") return "Session"
  if (key === "daily" || key === "day") return "Daily"
  if (key === "weekly" || key === "week") return "Weekly"
  if (key === "monthly" || key === "month") return "Monthly"
  return fallback || windowKey || "Limit"
}

// ── Usage data helpers ──────────────────────────────────────────────────────
function readUsage(usage) {
  const tokens = usage && usage.tokens ? usage.tokens : {}
  const cache = tokens.cache || {}
  return {
    input: tokens.input || 0,
    output: tokens.output || 0,
    reasoning: tokens.reasoning || 0,
    cacheRead: cache.read || 0,
    cacheWrite: cache.write || 0,
    cost: usage && usage.cost ? usage.cost : 0,
  }
}

function withTotal(parts) {
  return {
    ...parts,
    total: parts.input + parts.output + parts.reasoning + parts.cacheRead + parts.cacheWrite,
  }
}

const CACHE_HIT_HELP = "Share of prompt tokens read from cache."

function cacheHitPercent({ input, cacheRead, cacheWrite }) {
  const promptTokens = input + cacheRead + cacheWrite
  if (promptTokens <= 0) return null
  const rounded = Math.round((cacheRead / promptTokens) * 100)
  if (rounded === 0 && cacheRead > 0) return "<1%"
  if (rounded === 100 && cacheRead < promptTokens) return ">99%"
  return `${rounded}%`
}

function turnUsageBase(props) {
  return {
    completed: Boolean(props.completed),
    sessionId: props.sessionId || "",
    messageId: props.messageId || "",
    input: props.inputTokens || 0,
    output: props.outputTokens || 0,
    reasoning: props.reasoningTokens || 0,
    cacheRead: props.cacheReadTokens || 0,
    cacheWrite: props.cacheWriteTokens || 0,
    cost: props.cost || 0,
    steps: props.steps || 0,
  }
}

// The footer and its open Details dialog share this snapshot so live estimates
// and completed step totals stay in sync while the dialog is open.
function turnUsageDetails(base, stream, hideZero) {
  let input = base.input || 0
  let output = base.output || 0
  let reasoning = base.reasoning || 0
  let cacheRead = base.cacheRead || 0
  let cacheWrite = base.cacheWrite || 0
  let cost = base.cost || 0
  let baseTotal = input + output + reasoning + cacheRead + cacheWrite
  let estOutput = 0
  let estReasoning = 0
  let isEstimated = false

  if (!base.completed && base.sessionId && stream) {
    const msgId = base.messageId || ""
    const endedMatches = Boolean(msgId && stream.lastEnded && stream.lastEnded.messageId && stream.lastEnded.messageId === msgId)
    if (baseTotal === 0 && endedMatches && stream.lastEnded.total > 0) {
      input = stream.lastEnded.input
      output = stream.lastEnded.output
      reasoning = stream.lastEnded.reasoning
      cacheRead = stream.lastEnded.cacheRead
      cacheWrite = stream.lastEnded.cacheWrite
      cost = stream.lastEnded.cost
      baseTotal = stream.lastEnded.total
    }
    const activeMatches = !stream.messageId || !msgId || stream.messageId === msgId
    if (stream.active && activeMatches && (stream.textChars > 0 || stream.reasoningChars > 0)) {
      estOutput = Math.ceil(stream.textChars / 4)
      estReasoning = Math.ceil(stream.reasoningChars / 4)
      isEstimated = estOutput > 0 || estReasoning > 0
    }
  }

  const displayTotal = baseTotal + estOutput + estReasoning
  const streamingActive = Boolean(!base.completed && stream && stream.active && stream.messageId && stream.messageId === base.messageId)
  if (displayTotal === 0 && cost === 0 && !streamingActive) return null

  const cacheHit = cacheHitPercent({ input, cacheRead, cacheWrite })
  const displayLabel = `${isEstimated ? "~" : ""}${compact(displayTotal)}`
  const totalLabel = `${isEstimated ? "~" : ""}${exact(displayTotal)}`
  const rows = [
    ["Total tokens", totalLabel],
    ["Uncached input", exact(input)],
    ["Output", estOutput ? `~${exact(output + estOutput)}` : exact(output)],
    ["Thinking", estReasoning ? `~${exact(reasoning + estReasoning)}` : exact(reasoning)],
    ["Cache read", exact(cacheRead)],
    ["Cache write", exact(cacheWrite)],
    ...(cacheHit ? [["Prompt cache hit rate", cacheHit]] : []),
    ["Reported cost", moneyExact(cost)],
    ["Steps", exact(base.steps)],
  ]
  const hoverRows = [
    rows[0],
    ...(cacheHit ? [["Prompt cached", cacheHit]] : []),
    ...(cost > 0 || !hideZero ? [["Reported cost", moneyExact(cost)]] : []),
  ]
  const note = isEstimated
    ? "Values marked ~ are estimated while the model replies. Cost updates when the step ends."
    : cacheHit ? CACHE_HIT_HELP : undefined

  return {
    cost,
    displayTotal,
    estOutput,
    estReasoning,
    streamingActive,
    isEstimated,
    cacheHit,
    displayLabel,
    totalLabel,
    rows,
    hoverRows,
    note,
  }
}

function turnDetailsKey(sessionId, messageId) {
  return `${sessionId || ""}\u0000${messageId || "active"}`
}

function eventPayload(event) {
  let data = event && event.data
  if (data && data.sessionID == null && data.data && typeof data.data === "object") {
    data = data.data
  }
  return data
}

function buildProviderNameMap(providers) {
  const map = new Map()
  for (const p of Array.isArray(providers) ? providers : []) {
    if (p && p.id && p.name) map.set(p.id, p.name)
  }
  return map
}

function aggregateByProvider(models) {
  const map = new Map()
  for (const entry of Array.isArray(models) ? models : []) {
    const providerID = (entry && entry.model && entry.model.providerID) || "unknown"
    const u = withTotal(readUsage(entry))
    const prev = map.get(providerID) || {
      providerID,
      tokens: 0,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      steps: 0,
      models: 0,
    }
    prev.tokens += u.total
    prev.input += u.input
    prev.output += u.output
    prev.reasoning += u.reasoning
    prev.cacheRead += u.cacheRead
    prev.cacheWrite += u.cacheWrite
    prev.cost += u.cost
    prev.steps += entry.steps || 0
    prev.models += 1
    map.set(providerID, prev)
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.tokens !== a.tokens) return b.tokens - a.tokens
    return b.cost - a.cost
  })
}

function sortModels(models) {
  return (Array.isArray(models) ? models : [])
    .map((entry, idx) => {
      const m = (entry && entry.model) || {}
      const u = withTotal(readUsage(entry))
      const rawId = String(m.id || m.modelID || m.name || "unknown")
      const variant = m.variant ? String(m.variant).trim() : ""
      const providerID = String(m.providerID || "unknown")
      return {
        rowKey: `${providerID}\u0000${rawId}\u0000${variant}\u0000${idx}`,
        providerID,
        modelID: variant ? `${rawId} (${variant})` : rawId,
        steps: entry.steps || 0,
        tokens: u.total,
        cacheHit: cacheHitPercent(u),
        cost: u.cost,
      }
    })
    .sort((a, b) => {
      if (b.tokens !== a.tokens) return b.tokens - a.tokens
      return b.cost - a.cost
    })
}

function filterActualProviders(providers, integrations) {
  const connectedIds = new Set()
  const hasIntegrationData = Array.isArray(integrations) && integrations.length > 0
  if (hasIntegrationData) {
    for (const integ of integrations) {
      if (integ && Array.isArray(integ.connections) && integ.connections.length > 0) {
        connectedIds.add(integ.id)
      }
    }
  }
  return (Array.isArray(providers) ? providers : []).filter((p) => {
    if (!p || p.activation === "disabled") return false
    if (p.activation === "enabled") return true
    if (hasIntegrationData) {
      return Boolean(
        (p.integrationID && connectedIds.has(p.integrationID)) ||
        connectedIds.has(p.id),
      )
    }
    return false
  })
}

function parseAgyUsage(stdout) {
  const raw = String(stdout || "").trim()
  if (!raw) return { groups: [], error: "Empty output from agy usage" }
  if (raw.length > 512 * 1024) return { groups: [], error: "agy usage output exceeded size limit" }
  const start = raw.indexOf("{")
  const end = raw.lastIndexOf("}")
  if (start === -1 || end <= start) return { groups: [], error: "Unexpected output from agy usage" }
  const parsed = JSON.parse(raw.slice(start, end + 1))
  if (parsed && parsed.status && parsed.status !== "SUCCESS") {
    return { groups: [], error: sanitizeError(parsed.error, `agy returned status ${parsed.status}`) }
  }
  const data = parsed && parsed.command && parsed.command.data ? parsed.command.data : parsed
  const groups = (Array.isArray(data && data.groups) ? data.groups : []).slice(0, 16)
  return {
    groups: groups.map((g, gi) => ({
      id: String((g && g.id) || `group-${gi}`),
      name: String((g && g.name) || "Quota").slice(0, 64),
      description: String((g && g.description) || "").slice(0, 200),
      buckets: (Array.isArray(g && g.buckets) ? g.buckets : []).slice(0, 16).map((b, bi) => {
        const rawFrac = finiteOrNull(b && b.remaining_fraction)
        const remainPct = rawFrac != null ? clamp(rawFrac, 0, 1) * 100 : null
        return {
          id: String((b && (b.id || b.window || b.name)) || `bucket-${bi}`),
          windowKey: String((b && (b.window || b.id || b.name)) || ""),
          label: windowLabel(b && b.window, b && b.name),
          remainingPct: remainPct,
          usedPct: rawFrac != null ? clamp((1 - clamp(rawFrac, 0, 1)) * 100, 0, 100) : null,
          resetsAt: (b && b.reset_time) || null,
          description: String((b && b.description) || "").slice(0, 200),
        }
      }).filter((b) => b.remainingPct != null),
    })).filter((g) => g.buckets.length > 0),
    error: null,
  }
}

function parseCodexUsage(stdout, live = false) {
  const raw = String(stdout || "").trim()
  if (!raw || raw.length > 128 * 1024) return { plan: "", windows: [], updatedAt: 0 }
  const parsed = JSON.parse(raw)
  const data = live ? parsed?.rateLimitsByLimitId?.codex || parsed?.rateLimits : parsed
  const windows = []

  for (const key of ["primary", "secondary"]) {
    const w = data?.[key]
    if (!w) continue
    const usedRaw = finiteOrNull(live ? w.usedPercent : w.used_percent)
    if (usedRaw == null) continue
    const mins = finiteOrNull(live ? w.windowDurationMins : w.window_minutes)
    const meta = codexWindowMeta(mins)
    windows.push({
      id: key,
      windowKey: meta.key,
      windowMinutes: mins && mins > 0 ? mins : null,
      label: meta.label,
      remainingPct: clamp(100 - usedRaw, 0, 100),
      usedPct: clamp(usedRaw, 0, 100),
      resetsAt: parseResetMs(live ? w.resetsAt : w.resets_at),
    })
  }
  const planRaw = String((live ? data?.planType : data?.plan_type) || "").trim().slice(0, 24)
  const plan = planRaw ? planRaw.charAt(0).toUpperCase() + planRaw.slice(1) : ""
  return {
    plan,
    windows,
    updatedAt: live ? Date.now() : finiteOrNull(data?.updated_at_ms) || 0,
  }
}

function parseDeepSeekBalance(json) {
  const infos = (Array.isArray(json && json.balance_infos) ? json.balance_infos : []).slice(0, 8)
  const parsed = infos.map((b) => ({
    currency: String((b && b.currency) || "USD").trim().toUpperCase() || "USD",
    total: finiteOrNull(b && b.total_balance),
    granted: finiteOrNull(b && b.granted_balance) || 0,
    toppedUp: finiteOrNull(b && b.topped_up_balance) || 0,
  })).filter((b) => b.total != null)
  parsed.sort((a, b) => {
    const aPos = a.total > 0 ? 1 : 0
    const bPos = b.total > 0 ? 1 : 0
    if (bPos !== aPos) return bPos - aPos
    if (a.currency === "USD" && b.currency !== "USD") return -1
    if (b.currency === "USD" && a.currency !== "USD") return 1
    return 0
  })
  return {
    available: Boolean(json && json.is_available),
    balances: parsed,
  }
}

function parseCustomQuota(json) {
  const accounts = (Array.isArray(json && json.accounts) ? json.accounts : []).slice(0, 16)
  return accounts.map((acc, idx) => ({
    id: String((acc && acc.id) || `account-${idx}`),
    label: String((acc && (acc.label || acc.providerInstanceId)) || `Account ${idx + 1}`).slice(0, 64),
    plan: String((acc && (acc.plan || acc.badge)) || "").trim().slice(0, 32),
    windows: (Array.isArray(acc && acc.windows) ? acc.windows : []).slice(0, 16).map((w, wi) => {
      const usedRaw = finiteOrNull(w && w.usedPercent)
      const remRaw = finiteOrNull(w && w.remainingPercent)
      let usedPct = null
      if (usedRaw != null) usedPct = clamp(usedRaw, 0, 100)
      else if (remRaw != null) usedPct = clamp(100 - remRaw, 0, 100)
      if (usedPct == null) return null
      return {
        id: String((w && w.id) || `window-${wi}`),
        windowKey: String((w && (w.kind || w.label)) || ""),
        label: String((w && w.label) || windowLabel(w && w.kind, "Window")).slice(0, 48),
        usedPct,
        remainingPct: clamp(100 - usedPct, 0, 100),
        resetsAt: (w && w.resetsAt) || null,
      }
    }).filter(Boolean),
  })).filter((acc) => acc.windows.length > 0)
}

const CODEX_INITIALIZE = JSON.stringify({
  method: "initialize",
  id: 0,
  params: { clientInfo: { name: "token_tracker", title: "Token Tracker", version: PLUGIN_VERSION } },
})
const CODEX_INITIALIZED = '{"method":"initialized","params":{}}'
const CODEX_READ_LIMITS = '{"method":"account/rateLimits/read","id":1}'

// Use Codex's own sign-in and stdio transport. No thread or turn is started.
const CODEX_LIVE_SCRIPT_WIN = [
  "$ErrorActionPreference='Stop'",
  "$cli=Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue|Select-Object -First 1",
  "if(-not $cli){exit 0}",
  "$process=New-Object Diagnostics.Process",
  "$process.StartInfo.FileName=$cli.Source",
  "$process.StartInfo.Arguments='app-server'",
  "$process.StartInfo.UseShellExecute=$false",
  "$process.StartInfo.CreateNoWindow=$true",
  "$process.StartInfo.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden",
  "$process.StartInfo.RedirectStandardInput=$true",
  "$process.StartInfo.RedirectStandardOutput=$true",
  "$process.StartInfo.RedirectStandardError=$true",
  "$clock=[Diagnostics.Stopwatch]::StartNew()",
  "function Read-Response($id){",
  "  while(($left=8000-[int]$clock.ElapsedMilliseconds) -gt 0){",
  "    $line=$process.StandardOutput.ReadLineAsync()",
  "    if(-not $line.Wait($left) -or $null -eq $line.Result){break}",
  "    if(-not $line.Result.StartsWith('{')){continue}",
  "    $reply=$line.Result|ConvertFrom-Json",
  "    if($null -ne $reply.id -and $reply.id -eq $id -and -not $reply.method){return $reply}",
  "  }",
  "  throw 'No response'",
  "}",
  "$started=$false",
  "try{",
  "  $started=$process.Start()",
  "  $process.BeginErrorReadLine()",
  "  $inputPipe=$process.StandardInput",
  `  $inputPipe.WriteLine('${CODEX_INITIALIZE}')`,
  "  $inputPipe.Flush()",
  "  $init=Read-Response 0",
  "  if(-not $init.result){throw 'Initialization failed'}",
  `  $inputPipe.WriteLine('${CODEX_INITIALIZED}')`,
  `  $inputPipe.WriteLine('${CODEX_READ_LIMITS}')`,
  "  $inputPipe.Flush()",
  "  $reply=Read-Response 1",
  "  if($reply.result){$reply.result|ConvertTo-Json -Compress -Depth 10}else{Write-Output '{}'}",
  "}catch{Write-Output '{}'}finally{",
  "  if($started -and -not $process.HasExited){try{$process.Kill();$null=$process.WaitForExit(500)}catch{}}",
  "  $process.Dispose()",
  "}",
].join("\n")

const CODEX_LIVE_SCRIPT_POSIX = [
  "import asyncio,json,shutil",
  "cli=shutil.which('codex')",
  "if not cli: raise SystemExit(0)",
  "async def read_limits():",
  "  process=await asyncio.create_subprocess_exec(cli,'app-server',stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL,limit=131072)",
  "  async def send(message):",
  "    process.stdin.write((message+'\\n').encode())",
  "    await process.stdin.drain()",
  "  async def response(ident):",
  "    while True:",
  "      line=await process.stdout.readline()",
  "      if not line: return {}",
  "      if not line.startswith(b'{'): continue",
  "      reply=json.loads(line)",
  "      if reply.get('id')==ident and 'method' not in reply: return reply.get('result')",
  "  async def query():",
  `    await send('${CODEX_INITIALIZE}')`,
  "    if not await response(0): return {}",
  `    await send('${CODEX_INITIALIZED}')`,
  `    await send('${CODEX_READ_LIMITS}')`,
  "    return await response(1)",
  "  try: return await asyncio.wait_for(query(),8)",
  "  finally:",
  "    if process.returncode is None:",
  "      try: process.kill()",
  "      except ProcessLookupError: pass",
  "    await process.wait()",
  "try: print(json.dumps(asyncio.run(read_limits()) or {}))",
  "except (OSError,ValueError,asyncio.TimeoutError): print('{}')",
].join("\n")

const CODEX_READ_SCRIPT_WIN = [
  "$ErrorActionPreference='SilentlyContinue'",
  "$homeDir=$env:CODEX_HOME; if(-not $homeDir){$homeDir=Join-Path $env:USERPROFILE '.codex'}",
  "$dir=Join-Path $homeDir 'sessions'",
  "if(-not (Test-Path $dir)){Write-Output '{}';exit 0}",
  "$files=Get-ChildItem $dir -Recurse -Filter '*.jsonl'|Sort-Object LastWriteTime -Descending|Select-Object -First 25",
  "$latest=@{updated_at_ms=0}",
  "foreach($f in $files){",
  "  foreach($m in (Select-String -LiteralPath $f.FullName -Pattern '\"used_percent\"')){",
  "    try{",
  "      $o=$m.Line|ConvertFrom-Json",
  "      $rl=$o.payload.rate_limits; if(-not $rl){$rl=$o.rate_limits}",
  "      if(-not $rl){continue}",
  "      $ts=[int64]([DateTimeOffset]$f.LastWriteTimeUtc).ToUnixTimeMilliseconds()",
  "      if($o.timestamp){try{$ts=[int64]([DateTimeOffset]::Parse([string]$o.timestamp)).ToUnixTimeMilliseconds()}catch{}}",
  "      if($ts -lt $latest.updated_at_ms){continue}",
  "      $out=@{plan_type=[string]$rl.plan_type;updated_at_ms=$ts}",
  "      foreach($key in @('primary','secondary')){",
  "        $w=$rl.$key; $used=0.0",
  "        if([double]::TryParse([string]$w.used_percent,[Globalization.NumberStyles]::Float,[Globalization.CultureInfo]::InvariantCulture,[ref]$used) -and -not [double]::IsNaN($used) -and -not [double]::IsInfinity($used)){",
  "          $out[$key]=@{used_percent=$used;window_minutes=$w.window_minutes;resets_at=$w.resets_at}",
  "        }",
  "      }",
  "      if($out.primary -or $out.secondary){$latest=$out}",
  "    }catch{}",
  "  }",
  "}",
  "if($latest.primary -or $latest.secondary){$latest|ConvertTo-Json -Compress -Depth 4}else{Write-Output '{}'}",
].join(";")

const CODEX_READ_SCRIPT_POSIX = [
  "import glob,json,os,datetime,math",
  "root=os.path.join(os.path.expanduser(os.environ.get('CODEX_HOME') or '~/.codex'),'sessions')",
  "if not os.path.isdir(root): print('{}'); raise SystemExit(0)",
  "files=sorted(glob.glob(os.path.join(root,'**','*.jsonl'),recursive=True),key=lambda p:os.path.getmtime(p),reverse=True)[:25]",
  "latest={}",
  "for path in files:",
  "  try:",
  "    mtime=int(os.path.getmtime(path)*1000)",
  "    with open(path,'r',encoding='utf-8',errors='ignore') as f:",
  "      for line in f:",
  "        if '\"used_percent\"' not in line: continue",
  "        try:",
  "          o=json.loads(line)",
  "          rl=(o.get('payload') or {}).get('rate_limits') or o.get('rate_limits')",
  "          if not rl: continue",
  "          ts=mtime",
  "          if o.get('timestamp'):",
  "            try: ts=int(datetime.datetime.fromisoformat(str(o['timestamp']).replace('Z','+00:00')).timestamp()*1000)",
  "            except (ValueError,OverflowError,OSError): pass",
  "          if ts < latest.get('updated_at_ms',0): continue",
  "          out={'plan_type':str(rl.get('plan_type') or ''),'updated_at_ms':ts}",
  "          for k in ('primary','secondary'):",
  "            w=rl.get(k)",
  "            if not isinstance(w,dict) or isinstance(w.get('used_percent'),bool): continue",
  "            try: used=float(w.get('used_percent'))",
  "            except (TypeError,ValueError,OverflowError): continue",
  "            if not math.isfinite(used): continue",
  "            out[k]={'used_percent':used,'window_minutes':w.get('window_minutes'),'resets_at':w.get('resets_at')}",
  "          if 'primary' in out or 'secondary' in out: latest=out",
  "        except (ValueError,AttributeError): continue",
  "  except OSError: continue",
  "print(json.dumps(latest))",
].join("\n")

// ── Unified T3 Code-style UI building blocks ────────────────────────────────
// Always wrap padded children inside an inner ui.col/ui.row (with valid px/py/gap)
// so Rune renders border-box borders and inner padding reliably everywhere.
function cardCol(key, children, opts) {
  const o = opts || {}
  return ui.frame(
    CARD_FRAME,
    {
      key,
      direction: "col",
      border: o.border || "border-weak",
      help: o.help,
    },
    [
      ui.col(
        {
          w: "full",
          px: o.px != null ? o.px : 12,
          py: o.py != null ? o.py : 10,
          gap: o.gap != null ? o.gap : 8,
        },
        children,
      ),
    ],
  )
}

function quotaExpired(resetsAt, now) {
  const reset = parseResetMs(resetsAt)
  return reset != null && reset <= now
}

function detailRows(rows) {
  return rows.map(([label, value], i) => compactRow(`detail-${i}`, label, value, "text-strong", "text-base"))
}

function detailsTooltip(key, trigger, title, rows, note) {
  return ui.tooltip({ key, side: "top", gap: 5 }, [
    trigger,
    ui.col({ w: 228, px: 10, py: 8, gap: 5 }, [
      ui.text(title, { size: 12, weight: "semibold", color: "text-strong" }),
      ...detailRows(rows),
      note ? ui.text(note, { ...CAPTION, wrap: true }) : null,
    ]),
  ])
}

function providerSectionHeader(key, title, kind, badgeText, badgeVariant, rightNode, iconColor) {
  return ui.row({ key, w: "full", justify: "between", align: "center", gap: 8 }, [
    ui.row({ gap: 6, align: "center", grow: 1, minW: 0 }, [
      kind ? ui.icon(PROVIDER_ICON, { size: 15, color: iconColor || "text-base", shrink: false }) : null,
      ui.text(title, { size: 12, weight: "semibold", color: "text-strong", truncate: true }),
      badgeText ? ui.badge({ text: badgeText, variant: badgeVariant || "subtle" }) : null,
    ]),
    rightNode || null,
  ])
}

function sectionHeader(key, title, iconName, rightNode) {
  return ui.row({ key, w: "full", justify: "between", align: "center", gap: 8 }, [
    ui.row({ gap: 6, align: "center", grow: 1, minW: 0 }, [
      iconName ? ui.icon(iconName, { size: 13, color: "text-muted", shrink: false }) : null,
      ui.text(title, { size: 12, weight: "semibold", color: "text-strong", truncate: true }),
    ]),
    rightNode || null,
  ])
}

// Overlay bar using ui.box + explicit pin offsets so Rune never stacks/clips layers.
function t3Bar(remainPct, kind, isDark, options) {
  const opts = options || {}
  const pct = clamp(remainPct, 0, 100)
  const warnLimit = opts.warnAt != null ? opts.warnAt : 15
  const dangerLimit = opts.dangerAt != null ? opts.dangerAt : 5
  const paletteKey = opts.limited || pct <= dangerLimit ? "danger" : pct <= warnLimit ? "warn" : kind
  const tone = providerTone(paletteKey, isDark)
  const pacePct = opts.pacePct != null ? clamp(opts.pacePct, 1, 99) : null
  const height = opts.height || 34
  const resetText = opts.hideInnerPill
    ? null
    : opts.badgeText || (opts.resetsAt ? `\u21bb ${formatResetShort(opts.resetsAt)}` : null)

  return ui.box(
    {
      key: opts.key,
      w: "full",
      h: height,
      radius: 6,
      fill: tone.track,
      clip: 6,
      help: opts.help,
    },
    [
      ui.row(
        {
          w: "full",
          h: "full",
          gap: 0,
          align: "center",
          pin: { left: 0, top: 0, right: 0, bottom: 0 },
        },
        [
          pct > 0 ? ui.box({ h: "full", grow: pct, fill: tone.fill }) : null,
          pct < 100 ? ui.box({ h: "full", grow: 100 - pct }) : null,
        ],
      ),
      pacePct != null
        ? ui.row(
            {
              w: "full",
              h: "full",
              gap: 0,
              align: "center",
              pin: { left: 0, top: 0, right: 0, bottom: 0 },
            },
            [
              ui.box({ h: "full", grow: pacePct }),
              ui.row({ w: 4, h: "full", gap: 0 }, [
                ui.box({ w: 1, h: "full", fill: tone.track }),
                ui.box({ w: 2, h: "full", fill: tone.marker }),
                ui.box({ w: 1, h: "full", fill: tone.track }),
              ]),
              ui.box({ h: "full", grow: 100 - pacePct }),
            ],
          )
        : null,
      resetText
        ? ui.box(
            {
              pin: { right: 5, bottom: 5 },
              px: 6,
              py: 2,
              radius: 4,
              fill: "bg-base",
            },
            [
              ui.text(resetText, {
                size: 10,
                color: "text-base",
                tabular: true,
                noWrap: true,
              }),
            ],
          )
        : null,
    ],
  )
}

function quotaCard(key, label, remainPct, windowKey, resetsAt, options) {
  const opts = options || {}
  const pct = clamp(remainPct, 0, 100)
  const kind = opts.kind || guessProviderKind(label)
  const isDark = opts.isDark !== false
  const stacked = Boolean(opts.stacked)
  const pacePct = opts.pacePct != null ? opts.pacePct : paceRemainingPct(resetsAt, windowKey, opts.windowMinutes)
  const warnLimit = opts.warnAt != null ? opts.warnAt : 15
  const dangerLimit = opts.dangerAt != null ? opts.dangerAt : 5
  const bigColor = opts.muted
    ? "text-muted"
    : opts.limited || pct <= dangerLimit
      ? "status-danger"
      : pct <= warnLimit
        ? "status-warning"
        : "text-strong"
  const subLabel = opts.subLabel || "left"
  const displayValue = opts.valueText || (pct > 0 && pct < 1 ? "<1%" : pct > 99 && pct < 100 ? ">99%" : `${Math.round(pct)}%`)
  const resetMs = parseResetMs(resetsAt)
  const resetPassed = resetMs != null && resetMs <= Date.now()
  const resetText = opts.badgeText || (resetPassed ? "Awaiting reset" : resetMs ? `\u21bb ${formatResetShort(resetMs)}` : null)
  const tokenText = opts.tokenText || null
  const tokenSubText = opts.tokenSubText || null
  const tokenSummary = tokenText
    ? tokenSubText
      ? ui.col({ w: "full", gap: 2 }, [
          ui.text(tokenText, { size: 10, color: "text-muted", tabular: true, noWrap: true, truncate: true }),
          ui.text(tokenSubText, { size: 10, color: "text-faint", tabular: true, noWrap: true, truncate: true }),
        ])
      : ui.text(tokenText, { size: 10, color: "text-muted", tabular: true, noWrap: true, truncate: true })
    : null
  const tokenNode = tokenSummary
    ? detailsTooltip(`${key}-estimate`, tokenSummary, "Quota token estimate", opts.tokenRows || [], opts.tokenHelp)
    : null
  // Keep the full-width track in the card's layout. A rich tooltip adds an
  // intrinsic-size wrapper, and the pinned fill cannot give that wrapper a width.
  const meter = (height, showPill) => t3Bar(pct, kind, isDark, {
    key: `${key}-meter`,
    limited: opts.limited,
    pacePct,
    hideInnerPill: !showPill,
    badgeText: resetText,
    warnAt: warnLimit,
    dangerAt: dangerLimit,
    height,
    help: [
      `${displayValue} ${subLabel}`,
      opts.freshness?.text === "Stale" ? "Last known reading" : null,
      pacePct != null ? `Marker: ${Math.round(pacePct)}% of window time left` : null,
      opts.help,
    ].filter(Boolean).join(" · "),
  })
  const forecast = opts.forecast
    ? ui.text(opts.forecast, {
        ...CAPTION,
        wrap: true,
        color: "status-warning",
        help: "Estimate from recent readings in this window. Usage can change.",
      })
    : null

  if (stacked) {
    return cardCol(
      key,
      [
        ui.row({ w: "full", justify: "between", align: "end", gap: 8 }, [
          ui.col({ gap: 2, grow: 1, minW: 0 }, [
            ui.text(label, { size: 11, color: "text-weak", truncate: true }),
            ui.row({ gap: 4, align: "end" }, [
              ui.text(displayValue, {
                size: opts.valueText ? 16 : 20,
                weight: "semibold",
                tabular: true,
                color: bigColor,
                noWrap: true,
              }),
              ui.text(subLabel, { size: 10, color: "text-faint", pb: opts.valueText ? 2 : 3, noWrap: true }),
            ]),
          ]),
          resetText
            ? ui.text(resetText, { size: 10, color: "text-muted", tabular: true, noWrap: true, pb: 3 })
            : null,
        ]),
        meter(opts.height || 26, false),
        forecast,
        tokenNode,
      ],
      { px: 12, py: 10, gap: 8 },
    )
  }

  return ui.frame(
    CARD_FRAME,
    { key, direction: "col" },
    [
      ui.row({ w: "full", px: 12, py: 10, gap: 12, align: "center" }, [
        ui.col({ w: opts.leftWidth || 108, gap: 2, shrink: false }, [
          ui.text(label, { size: 11, color: "text-weak", truncate: true }),
          ui.row({ gap: 4, align: "end" }, [
            ui.text(displayValue, {
              size: opts.valueText ? 15 : 20,
              weight: "semibold",
              tabular: true,
              color: bigColor,
              noWrap: true,
            }),
            ui.text(subLabel, { size: 10, color: "text-faint", pb: opts.valueText ? 2 : 3, noWrap: true }),
          ]),
        ]),
        ui.box({ grow: 1, minW: 0 }, [
          meter(opts.height || 34, true),
        ]),
      ]),
      tokenNode || forecast
        ? ui.col({ w: "full", px: 12, pb: 8, gap: 4 }, [forecast, tokenNode])
        : null,
    ],
  )
}

function segmentedBreakdownBar(segments, total) {
  const active = segments.filter((s) => s.value > 0)
  if (total <= 0 || active.length === 0) {
    return ui.box({ w: "full", h: 8, radius: 4, fill: "bg-base" })
  }
  return ui.box({ w: "full", h: 8, radius: 4, fill: "bg-base", clip: 4 }, [
    ui.row({ w: "full", h: "full", gap: 1, pin: { left: 0, top: 0, right: 0, bottom: 0 } }, active.map((s) =>
      ui.box({
        key: `seg-${s.key}`,
        h: "full",
        grow: Math.max(s.value, total * 0.006),
        fill: s.color,
      }),
    )),
  ])
}

function breakdownLegendRow(key, label, value, total, color) {
  const share = total > 0 ? clamp((value / total) * 100, 0, 100) : 0
  return ui.row({ key, w: "full", justify: "between", align: "center", gap: 8 }, [
    ui.row({ gap: 7, align: "center", grow: 1, minW: 0 }, [
      ui.box({ w: 8, h: 8, radius: 4, fill: value > 0 ? color : "border-weak", shrink: false }),
      ui.text(label, { size: 12, color: value > 0 ? "text-base" : "text-faint", truncate: true }),
    ]),
    ui.row({ gap: 8, align: "center", shrink: false }, [
      total > 0 && value > 0
        ? ui.text(`${Math.round(share)}%`, { size: 10, color: "text-faint", tabular: true, noWrap: true })
        : null,
      ui.text(exact(value), {
        size: 12,
        weight: value > 0 ? "semibold" : "regular",
        color: value > 0 ? "text-strong" : "text-faint",
        tabular: true,
        noWrap: true,
      }),
    ]),
  ])
}

function heroStatPair(key, leftTitle, leftIcon, leftValue, leftSub, rightTitle, rightIcon, rightValue, rightSub, leftHelp) {
  return ui.row({ key, w: "full", gap: 8 }, [
    ui.frame(STAT_TILE_FRAME, { direction: "col", help: leftHelp }, [
      ui.col({ w: "full", px: 12, py: 10, gap: 4 }, [
        ui.row({ gap: 5, align: "center" }, [
          ui.icon(leftIcon, { size: 12, color: "text-muted", shrink: false }),
          ui.text(leftTitle, SECTION_LABEL),
        ]),
        ui.text(leftValue, { size: 17, weight: "semibold", color: "text-strong", tabular: true, truncate: true }),
        leftSub ? ui.text(leftSub, CAPTION_TABULAR) : null,
      ]),
    ]),
    ui.frame(STAT_TILE_FRAME, { direction: "col" }, [
      ui.col({ w: "full", px: 12, py: 10, gap: 4 }, [
        ui.row({ gap: 5, align: "center" }, [
          ui.icon(rightIcon, { size: 12, color: "text-muted", shrink: false }),
          ui.text(rightTitle, SECTION_LABEL),
        ]),
        ui.text(rightValue, { size: 17, weight: "semibold", color: "text-strong", tabular: true, truncate: true }),
        rightSub ? ui.text(rightSub, CAPTION_TABULAR) : null,
      ]),
    ]),
  ])
}

function compactRow(key, label, value, valueColor, labelColor) {
  return ui.row({ key, w: "full", justify: "between", align: "center", gap: 10 }, [
    ui.text(label, { size: 11, color: labelColor || "text-weak", grow: 1, minW: 0, truncate: true }),
    ui.text(value, { ...VALUE_TABULAR, size: 11, color: valueColor || "text-base", shrink: false, noWrap: true }),
  ])
}

function emptyCard(key, title, message, action) {
  return cardCol(key, [
    ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
      ui.text(title, { size: 12, weight: "semibold", color: "text-base", grow: 1, minW: 0 }),
      action || null,
    ]),
    message ? ui.text(message, CAPTION) : null,
  ])
}

function safeService(ctx, name) {
  try {
    return ctx.GetService(name)
  } catch {
    return null
  }
}

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Layout = ctx.GetService("Layout")
  const App = safeService(ctx, "App")
  const Store = safeService(ctx, "Store")
  const Theme = safeService(ctx, "Theme")
  const Toast = safeService(ctx, "Toast")
  const Dialog = safeService(ctx, "Dialog")
  const System = safeService(ctx, "System")
  const Servers = safeService(ctx, "Servers")
  const Timeline = safeService(ctx, "Timeline")
  const Process = safeService(ctx, "Process")
  const Secrets = safeService(ctx, "Secrets")

  const hostPlatform = (App && App.Platform) || (typeof process !== "undefined" && process.platform === "win32" ? "windows" : "linux")
  const isWindows = hostPlatform === "windows"
  const isWeb = hostPlatform === "web"

  const deepSeekCredentials = Store?.Memory ? channel(Store, "deepSeek") : null
  const customCredentials = Store?.Memory ? channel(Store, "customQuota") : null
  const deepSeekCredentialState = deepSeekCredentials?.state
  const customCredentialState = customCredentials?.state
  const credentialWorker = safeService(ctx, "Contracts")?.Use(CREDENTIAL_WORKER)
  const customStorage = Store ? customStore(Store) : null
  const activeTabStore = Store ? Store.Value(ACTIVE_TAB_STORE, "limits") : null
  const ctxExpandedStore = Store ? Store.Value(CTX_EXPANDED_STORE, false) : null
  const showHeaderPillStore = Store ? Store.Value(SHOW_HEADER_PILL_STORE, true) : null
  const showFooterStore = Store ? Store.Value(SHOW_FOOTER_STORE, true) : null
  const hideZeroCostStore = Store ? Store.Value(HIDE_ZERO_COST_STORE, true) : null
  const showTokenEstimatesStore = Store ? Store.Value(SHOW_TOKEN_ESTIMATES_STORE, true) : null
  const numberSepStore = Store ? Store.Value(NUMBER_SEP_STORE, detectDefaultNumberSep()) : null
  const refreshMinStore = Store ? Store.Value(REFRESH_MIN_STORE, 1) : null
  const planLabelsStore = Store ? Store.Value(PLAN_LABELS_STORE, "{}") : null
  const quotaTokenStore = Store?.Value("quotaTokenCalibration", {})
  let quotaTokenFallback = {}

  const changed = ctx.CreateSignal()
  const streamChanged = ctx.CreateSignal()
  const clockChanged = ctx.CreateSignal()
  const turnDetailsChanged = ctx.CreateSignal()
  let openTurnDetails = null
  let turnDetailsRefreshPending = false
  const liveUsage = new Map()
  const liveStream = new Map()
  const expandedProviders = new Set()
  const openCodeReadings = new Map()
  const quotaHistory = new Map()
  const contextHistory = new Map()
  const statsHistory = new Map()
  let statsRange = STATS_RANGES[3]
  let statsMetric = "tokens"
  let chartHover = null
  let dailyDetailsOpen = false
  let csvBusy = false
  let lastCsv = ""
  let limitsVersion = 0
  let statsVersion = 0
  const contextVersions = new Map()
  const dirtyContexts = new Set()
  let contextRevision = 0
  let contextTimer = null
  let usageTimer = null
  let quotaTimer = null
  let expandedProvidersVersion = 0
  let inactiveProvidersOpen = false
  let resourceVersion = 0
  let tabFallback = "limits"
  let ctxExpandedFallback = false
  let showHeaderPillFallback = true
  let showFooterFallback = true
  let hideZeroCostFallback = true
  let showTokenEstimatesFallback = true
  let numberSepFallback = detectDefaultNumberSep()
  let refreshMinFallback = 1
  let planLabelsFallback = "{}"
  let curlVersionCheck = null
  let planLabelsCorrupt = false
  let autoRefreshTimer = null
  let panelClock = null
  let disposed = false
  let lastKnownSessionID = ""
  let refreshDeferred = false

  function setBounded(map, key, value, maxSize) {
    if (map.has(key)) map.delete(key)
    map.set(key, value)
    while (map.size > maxSize) {
      const oldest = map.keys().next().value
      map.delete(oldest)
    }
  }

  function isTurnDetailsDialogOpen() {
    if (!openTurnDetails) return false
    return !Dialog || typeof Dialog.IsOpen !== "function" || Dialog.IsOpen(TURN_DETAILS_DIALOG)
  }

  function scheduleTurnDetailsRefresh() {
    if (turnDetailsRefreshPending || disposed) return
    turnDetailsRefreshPending = true
    const refresh = () => {
      turnDetailsRefreshPending = false
      if (!disposed && isTurnDetailsDialogOpen()) turnDetailsChanged.Fire()
    }
    if (typeof task !== "undefined" && task && typeof task.defer === "function") task.defer(refresh)
    else Promise.resolve().then(refresh)
  }

  function credentialIsCurrent(state, revision) {
    const current = state?.Get()
    return current && !current.busy && !current.interrupted && current.revision === revision
  }

  async function requestCredentialUpdate(credentials, revision, change, accepted) {
    const worker = credentialWorker?.Get()
    if (disposed || isWeb || !worker) {
      if (Toast) Toast.Error("Unavailable", "The credential helper is not running.")
      return false
    }
    if (credentials?.state.Get().interrupted) {
      if (Toast) Toast.Error("Credential change interrupted", "Reopen Rune Desktop before editing this source.")
      return false
    }
    if (!credentialIsCurrent(credentials?.state, revision)) {
      if (Toast) Toast.Info("Quota settings changed", "Reopen the editor and try again.")
      return false
    }
    const next = revision + 1
    let subscription
    const result = await new Promise((resolve) => {
      subscription = credentials.results.Changed.Connect(() => {
        const outcome = credentials.results.Get()[next]
        if (outcome) resolve(outcome)
      })
      // Claim the shared revision and post the request without yielding between windows.
      credentials.state.Set({ revision: next, busy: true })
      if (accepted) accepted(next)
      credentials.request.Set({ ...change, revision: next })
      try {
        if (worker.wake()) return
      } catch {
        // The app half can be withdrawn between reading and calling its contract.
      }
      if (credentials.request.Get()?.revision === next) {
        credentials.request.Set(null)
        finishCredentialUpdate(credentials, next, { error: "The credential helper could not start the change." })
      }
    })
    subscription?.Disconnect()
    if (!result?.ok && Toast) Toast.Error("Could not update quota settings", result?.error || "Secure storage did not save the change.")
    if (result?.note && Toast) Toast.Info("Quota settings updated", result.note)
    return Boolean(result?.ok)
  }

  async function readQuotaEndpoint(endpoint, token, current) {
    if (!curlVersionCheck) {
      curlVersionCheck = Promise.resolve().then(async () => {
        const result = await Process.RunAsync({ program: isWindows ? "curl.exe" : "curl", args: ["--disable", "--version"], timeout: 5 })
        const version = /^curl (\d+)\.(\d+)\./.exec(result?.stdout || "")
        return Boolean(result?.ok && version && (Number(version[1]) > 8 || (Number(version[1]) === 8 && Number(version[2]) >= 4)))
      }).catch(() => false)
    }
    if (!await curlVersionCheck) {
      curlVersionCheck = null
      throw new Error("Install curl 8.4 or newer and make it available on Rune Desktop's PATH.")
    }
    if (current()) return fetchQuotaJson(Process, isWindows, endpoint, token)
  }

  function getPlanLabelsRaw() {
    return String(planLabelsStore ? planLabelsStore.Get() || "{}" : planLabelsFallback)
  }
  function getPlanLabels() {
    try {
      const parsed = JSON.parse(getPlanLabelsRaw())
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        planLabelsCorrupt = true
        return {}
      }
      planLabelsCorrupt = false
      const out = {}
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") {
          const b = v.trim()
          if (b) out[k] = { name: "", badge: b }
        } else if (v && typeof v === "object" && !Array.isArray(v)) {
          const name = String(v.name || "").trim()
          const badge = String(v.badge || "").trim()
          if (name || badge) out[k] = { name, badge }
        }
      }
      return out
    } catch {
      planLabelsCorrupt = true
      return {}
    }
  }
  function quotaTokenOptionsFor(key, usage, percent, resetsAt, info, limited = false) {
    const reset = parseResetMs(resetsAt)
    if (reset != null && reset <= Date.now()) return {}
    const readings = quotaTokenStore?.Get() ?? quotaTokenFallback
    const previous = readings[key]
    const sample = info.text === "Live"
      ? quotaTokenSample(previous, reset, usage?.asOf, percent, usage?.atReading?.uncached)
      : previous
    if (sample && sample !== previous) {
      const { [key]: replaced, ...others } = readings
      const saved = Object.fromEntries([...Object.entries(others), [key, sample]].slice(-64))
      if (quotaTokenStore) quotaTokenStore.Set(saved)
      else quotaTokenFallback = saved
    }
    if (!getShowTokenEstimates() || (!sample?.capacity && info.text !== "Live")) return {}
    const reported = usage?.current
    const effectivePct = limited ? 100 : percent
    const remaining = quotaTokensRemaining(sample, effectivePct)
    const totalEstimate = reported
      ? quotaTotalTokensEstimate(sample, effectivePct, reported.uncached, reported.total)
      : null
    let tokenText = "Calculating tokens..."
    if (remaining === 0) tokenText = "0 uncached tokens left"
    else if (remaining != null) {
      tokenText = `~${exact(roundQuotaTokens(remaining))} / ~${exact(roundQuotaTokens(sample.capacity))} uncached left`
    }
    let tokenSubText = null
    if (totalEstimate) {
      const totalCapacity = roundQuotaTokens(totalEstimate.capacity)
      const totalLeft = roundQuotaTokens(totalEstimate.remaining)
      tokenSubText = totalEstimate.remaining === 0
        ? `0 / ~${exact(totalCapacity)} total left`
        : `~${exact(totalLeft)} / ~${exact(totalCapacity)} total left`
    }
    return {
      tokenText,
      tokenSubText,
      tokenRows: [
        ...(reported ? [["Local uncached used", exact(reported.uncached)], ["Local total with cache", exact(reported.total)]] : []),
        ["Quota used", `${formatPctForTip(percent)}%`],
        ...(sample?.calibratedAt ? [["Last calibrated", formatAge(sample.calibratedAt)]] : []),
      ],
      tokenHelp: "The last calibrated limit is saved and applied to the displayed quota percentage. It adjusts when matched local usage explains a quota change of at least five percentage points within a window. The total line scales it by your current cache ratio. Other clients and provider weighting can affect it.",
    }
  }

  function setProviderMeta(key, nameVal, badgeVal) {
    if (planLabelsCorrupt) {
      if (Toast) Toast.Error("Cannot overwrite labels", "Stored label JSON is corrupt; clear it in store before editing.")
      return
    }
    const map = { ...getPlanLabels() }
    const name = String(nameVal || "").trim().slice(0, 32)
    const badge = String(badgeVal || "").trim().slice(0, 24)
    if (name || badge) map[key] = { name, badge }
    else delete map[key]
    const raw = JSON.stringify(map)
    if (planLabelsStore) planLabelsStore.Set(raw)
    else planLabelsFallback = raw
    changed.Fire()
  }
  function resolveProviderName(key, defaultName) {
    const entry = getPlanLabels()[key]
    if (entry && entry.name) return entry.name
    return defaultName
  }
  function resolvePlanBadge(key, autoValue) {
    const entry = getPlanLabels()[key]
    if (entry && entry.badge) return entry.badge
    return autoValue || null
  }
  const EDIT_PROVIDER_DIALOG = "edit-provider-meta"
  const metaNameEditor = typeof ctx.CreateEditor === "function" ? ctx.CreateEditor() : null
  const metaSubEditor = typeof ctx.CreateEditor === "function" ? ctx.CreateEditor() : null
  let editingProvider = null

  function openEditProviderDialog(key, defaultName, autoBadge) {
    const entry = getPlanLabels()[key] || { name: "", badge: "" }
    editingProvider = { key, defaultName, autoBadge: autoBadge || "" }
    if (metaNameEditor) metaNameEditor.SetText(entry.name || "")
    if (metaSubEditor) metaSubEditor.SetText(entry.badge || "")
    if (Dialog && typeof Dialog.Open === "function") {
      Dialog.Open(EDIT_PROVIDER_DIALOG, { key })
    }
  }

  function getShowHeaderPill() {
    const val = showHeaderPillStore ? showHeaderPillStore.Get() : showHeaderPillFallback
    return val !== false
  }
  function setShowHeaderPill(v) {
    const next = Boolean(v)
    if (showHeaderPillStore) showHeaderPillStore.Set(next)
    else showHeaderPillFallback = next
    changed.Fire()
    streamChanged.Fire()
  }
  function getShowFooter() {
    const val = showFooterStore ? showFooterStore.Get() : showFooterFallback
    return val !== false
  }
  function setShowFooter(v) {
    const next = Boolean(v)
    if (showFooterStore) showFooterStore.Set(next)
    else showFooterFallback = next
    changed.Fire()
    streamChanged.Fire()
  }
  function getHideZeroCost() {
    const val = hideZeroCostStore ? hideZeroCostStore.Get() : hideZeroCostFallback
    return val !== false
  }
  function setHideZeroCost(v) {
    const next = Boolean(v)
    if (hideZeroCostStore) hideZeroCostStore.Set(next)
    else hideZeroCostFallback = next
    changed.Fire()
    streamChanged.Fire()
  }
  function getShowTokenEstimates() {
    const val = showTokenEstimatesStore ? showTokenEstimatesStore.Get() : showTokenEstimatesFallback
    return val !== false
  }
  function setShowTokenEstimates(v) {
    const next = Boolean(v)
    if (showTokenEstimatesStore) showTokenEstimatesStore.Set(next)
    else showTokenEstimatesFallback = next
    changed.Fire()
  }
  function getNumberSep() {
    const val = numberSepStore ? numberSepStore.Get() : numberSepFallback
    return val === "," ? "," : "."
  }
  function setNumberSep(sep) {
    const next = sep === "," ? "," : "."
    activeNumberSep = next
    if (numberSepStore) numberSepStore.Set(next)
    else numberSepFallback = next
    changed.Fire()
    streamChanged.Fire()
  }
  function getRefreshMin() {
    const val = Number(refreshMinStore ? refreshMinStore.Get() : refreshMinFallback)
    if (val === 0 || val === 5) return val
    return 1
  }
  function setRefreshMin(min) {
    const next = min === 0 || min === 5 ? min : 1
    if (refreshMinStore) refreshMinStore.Set(next)
    else refreshMinFallback = next
    scheduleAutoRefresh()
    changed.Fire()
  }
  activeNumberSep = getNumberSep()

  function toggleProviderExpanded(providerID) {
    if (expandedProviders.has(providerID)) expandedProviders.delete(providerID)
    else expandedProviders.add(providerID)
    expandedProvidersVersion += 1
    changed.Fire()
  }

  function setInactiveProvidersOpen(open) {
    inactiveProvidersOpen = Boolean(open)
    expandedProvidersVersion += 1
    changed.Fire()
  }

  function getStream(sessionID) {
    let st = liveStream.get(sessionID)
    if (!st) {
      st = {
        active: false,
        messageId: "",
        textChars: 0,
        reasoningChars: 0,
        lastFire: 0,
        lastEnded: null,
      }
      setBounded(liveStream, sessionID, st, MAX_CACHED_SESSIONS)
    } else {
      // Refresh LRU position
      liveStream.delete(sessionID)
      liveStream.set(sessionID, st)
    }
    return st
  }

  function fireStreamThrottled(st, force) {
    const now = Date.now()
    if (force || now - st.lastFire >= STREAM_THROTTLE_MS) {
      st.lastFire = now
      streamChanged.Fire()
    }
  }

  const external = {
    version: 0,
    initialized: false,
    lastUpdatedAt: 0,
    gen: { agy: 0, codex: 0, deepseek: 0, custom: 0 },
    busy: { agy: false, codex: false, deepseek: false, custom: false },
    agy: { status: "idle", groups: [], error: null, updatedAt: 0 },
    codex: { status: "idle", plan: "", windows: [], updatedAt: 0, live: false },
    deepseek: { status: "idle", configured: false, available: false, balances: [], error: null, updatedAt: 0 },
    custom: { status: "idle", configured: false, url: "", accounts: [], error: null, updatedAt: 0 },
  }

  function freshness(reading, now, expired = false) {
    const updatedAt = reading.updatedAt || 0
    const tooOld = now - updatedAt > Math.max(90, getRefreshMin() * 120) * 1000
    if (reading.status === "loading" && !updatedAt) return { text: "Checking", updatedAt }
    if (!updatedAt) return { text: "Unavailable", updatedAt }
    if (expired || reading.status === "error") return { text: "Stale", updatedAt }
    if (reading.live === false) return { text: "Snapshot", updatedAt }
    return { text: tooOld ? "Stale" : "Live", updatedAt }
  }

  function freshnessBadge(info) {
    return ui.box({ shrink: false, help: info.updatedAt ? `Last successful reading: ${formatAge(info.updatedAt)}` : info.text }, [
      ui.badge({ text: info.text, variant: info.text === "Stale" || info.text === "Unavailable" ? "warning" : "subtle" }),
    ])
  }

  function quotaReading(key, info, used, resetsAt, now) {
    if (info.text !== "Live") return { freshness: info }
    const reset = parseResetMs(resetsAt)
    const samples = quotaSamples(quotaHistory.get(key), reset, info.updatedAt, used)
    if (!samples) return { freshness: info }
    setBounded(quotaHistory, key, samples, 180)
    const projection = quotaForecast(samples, now)
    if (!projection || projection.eta >= projection.reset) return { freshness: info }
    const time = formatResetShort(projection.eta)
    const forecast = projection.eta <= now
      ? "At this pace: limit may be near"
      : `At this pace: limit in ${time.startsWith("<") ? time : `~${time}`}, before reset`
    return { freshness: info, forecast }
  }

  function readOpenCodeLimits(resource, serverKey, now) {
    let reading = openCodeReadings.get(serverKey) || { data: null, updatedAt: 0 }
    const revision = `${limitsVersion}:${resource?.generation}`
    if (resource?.status === "ready" && resource.json?.data && reading.revision !== revision) {
      reading = { data: resource.json.data, updatedAt: now, revision }
      setBounded(openCodeReadings, serverKey, reading, 16)
    }
    return { ...reading, status: resource?.error ? "error" : resource?.status }
  }

  function isAnyExternalLoading() {
    return Boolean(external.busy.agy || external.busy.codex || external.busy.deepseek || external.busy.custom)
  }

  function bumpExternal() {
    if (disposed) return
    external.version += 1
    changed.Fire()
  }

  function cancelAutoRefreshTimer() {
    if (autoRefreshTimer != null && typeof task !== "undefined" && task && typeof task.cancel === "function") {
      try { task.cancel(autoRefreshTimer) } catch { /* Ignore */ }
    }
    autoRefreshTimer = null
  }

  function scheduleAutoRefresh() {
    cancelAutoRefreshTimer()
    if (disposed) return
    const mins = getRefreshMin()
    if (mins <= 0) return
    if (typeof task === "undefined" || !task || typeof task.delay !== "function") return
    autoRefreshTimer = task.delay(mins * 60, () => {
      autoRefreshTimer = null
      if (disposed) return
      const panelVisible = !Layout || typeof Layout.PanelState !== "function" || !lastKnownSessionID
        || Layout.PanelState(PANEL_ID, lastKnownSessionID) === "visible"
      if (panelVisible) refreshAll(false)
      else refreshDeferred = true
      scheduleAutoRefresh()
    })
  }

  function schedulePanelClock(sessionID) {
    if (panelClock != null || typeof task === "undefined" || !task.delay) return
    panelClock = task.delay(10, () => {
      panelClock = null
      if (!disposed && (!sessionID || Layout.PanelState(PANEL_ID, sessionID) === "visible")) clockChanged.Fire()
    })
  }

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    ctx.Disposing.Connect(() => {
      disposed = true
      cancelAutoRefreshTimer()
      for (const timer of [panelClock, contextTimer, usageTimer, quotaTimer]) {
        if (timer != null && typeof task !== "undefined" && task.cancel) task.cancel(timer)
      }
    })
  }
  deepSeekCredentialState?.Changed.Connect(({ busy }) => {
    if (disposed) return
    external.deepseek = { status: "idle", configured: false, available: false, balances: [], error: null, updatedAt: 0 }
    bumpExternal()
    if (!busy) refreshDeepSeek().finally(bumpExternal)
  })
  customCredentialState?.Changed.Connect(({ busy }) => {
    if (disposed) return
    if (busy) {
      const readings = quotaTokenStore?.Get() ?? quotaTokenFallback
      const saved = Object.fromEntries(Object.entries(readings).filter(([key]) => !key.startsWith("custom:")))
      if (quotaTokenStore) quotaTokenStore.Set(saved)
      else quotaTokenFallback = saved
    }
    external.custom = { status: "idle", configured: false, url: "", accounts: [], error: null, updatedAt: 0 }
    bumpExternal()
    if (!busy) refreshCustomQuota().finally(bumpExternal)
  })

  function getActiveTab() {
    const val = activeTabStore ? activeTabStore.Get() : tabFallback
    if (val === "limits" || val === "session" || val === "stats" || val === "options") return val
    return "limits"
  }

  function setActiveTab(tab) {
    if (activeTabStore) activeTabStore.Set(tab)
    else tabFallback = tab
    changed.Fire()
  }

  function getCtxExpanded() {
    return Boolean(ctxExpandedStore ? ctxExpandedStore.Get() : ctxExpandedFallback)
  }

  function setCtxExpanded(open) {
    const next = Boolean(open)
    if (ctxExpandedStore) ctxExpandedStore.Set(next)
    else ctxExpandedFallback = next
    changed.Fire()
  }

  function isDarkTheme() {
    try {
      return Theme && typeof Theme.IsDark === "function" ? Boolean(Theme.IsDark()) : true
    } catch {
      return true
    }
  }

  function themeKey() {
    try {
      const cur = Theme && typeof Theme.Current === "function" ? Theme.Current() : null
      const sans = Theme && typeof Theme.Font === "function" ? Theme.Font("sans") : ""
      const mono = Theme && typeof Theme.Font === "function" ? Theme.Font("mono") : ""
      return `${cur && cur.id ? cur.id : "default"}:${isDarkTheme() ? "d" : "l"}:${sans}:${mono}`
    } catch {
      return isDarkTheme() ? "d" : "l"
    }
  }

  if (Theme && Theme.Changed && typeof Theme.Changed.Connect === "function") {
    Theme.Changed.Connect(() => {
      changed.Fire()
    })
  }

  Server.OnEvent("session.usage.updated").Connect((event) => {
    const data = eventPayload(event)
    if (!data || !data.sessionID) return
    setBounded(liveUsage, data.sessionID, { tokens: data.tokens, cost: data.cost }, MAX_CACHED_SESSIONS)
    invalidateContext(data.sessionID)
    refreshRecordedUsage()
    streamChanged.Fire()
  })

  Server.OnEvent("session.step.started").Connect((event) => {
    const data = eventPayload(event)
    if (!data || !data.sessionID) return
    const st = getStream(data.sessionID)
    const msgId = String(data.assistantMessageID || "")
    st.active = true
    if (!st.messageId || !msgId || st.messageId !== msgId) {
      st.textChars = 0
      st.reasoningChars = 0
    }
    st.messageId = msgId
    st.lastFire = 0
    invalidateContext(data.sessionID)
    streamChanged.Fire()
  })

  Server.OnEvent("session.text.delta").Connect((event) => {
    const data = eventPayload(event)
    if (!data || !data.sessionID || typeof data.delta !== "string") return
    const st = getStream(data.sessionID)
    const msgId = String(data.assistantMessageID || "")
    if (msgId && st.messageId && st.messageId !== msgId) {
      st.textChars = 0
      st.reasoningChars = 0
    }
    if (msgId) st.messageId = msgId
    st.active = true
    st.textChars += data.delta.length
    invalidateContext(data.sessionID)
    fireStreamThrottled(st, false)
  })

  Server.OnEvent("session.reasoning.delta").Connect((event) => {
    const data = eventPayload(event)
    if (!data || !data.sessionID || typeof data.delta !== "string") return
    const st = getStream(data.sessionID)
    const msgId = String(data.assistantMessageID || "")
    if (msgId && st.messageId && st.messageId !== msgId) {
      st.textChars = 0
      st.reasoningChars = 0
    }
    if (msgId) st.messageId = msgId
    st.active = true
    st.reasoningChars += data.delta.length
    invalidateContext(data.sessionID)
    fireStreamThrottled(st, false)
  })

  Server.OnEvent("session.tool.input.delta").Connect((event) => {
    const data = eventPayload(event)
    if (!data || !data.sessionID || typeof data.delta !== "string") return
    const st = getStream(data.sessionID)
    const msgId = String(data.assistantMessageID || "")
    if (msgId && st.messageId && st.messageId !== msgId) {
      st.textChars = 0
      st.reasoningChars = 0
    }
    if (msgId) st.messageId = msgId
    st.active = true
    st.textChars += data.delta.length
    invalidateContext(data.sessionID)
    fireStreamThrottled(st, false)
  })

  Server.OnEvent("session.step.ended").Connect((event) => {
    const data = eventPayload(event)
    if (!data || !data.sessionID) return
    invalidateContext(data.sessionID)
    const st = getStream(data.sessionID)
    const msgId = String(data.assistantMessageID || "")
    if (!msgId || !st.messageId || st.messageId === msgId) {
      st.textChars = 0
      st.reasoningChars = 0
    }
    const stepUsage = withTotal(readUsage(data))
    if ((stepUsage.total > 0 || stepUsage.cost > 0) && msgId) {
      st.lastEnded = {
        ...stepUsage,
        messageId: msgId,
      }
    }
    fireStreamThrottled(st, true)
  })

  for (const name of [
    "session.inbox.delivered", "session.synthetic", "session.message.content.updated",
    "session.tool.success", "session.tool.failed", "session.compaction.ended",
    "session.model.selected", "session.revert.staged", "session.revert.cleared", "session.revert.committed",
  ]) {
    Server.OnEvent(name).Connect((event) => invalidateContext(eventPayload(event)?.sessionID))
  }

  function invalidateContext(sessionID) {
    if (!sessionID || disposed) return
    dirtyContexts.add(sessionID)
    if (contextTimer != null) return
    contextTimer = task.delay(0.75, () => {
      contextTimer = null
      if (disposed) return
      // Use a globally increasing revision so evicted sessions never reuse a resource key.
      const revision = ++contextRevision
      for (const id of dirtyContexts) setBounded(contextVersions, id, revision, MAX_CACHED_SESSIONS)
      dirtyContexts.clear()
      changed.Fire()
    })
  }

  function refreshRecordedUsage() {
    if (disposed || usageTimer != null) return
    usageTimer = task.delay(0.25, () => {
      usageTimer = null
      if (disposed) return
      statsVersion += 1
      changed.Fire()
    })
    if (quotaTimer != null || getRefreshMin() <= 0 || getActiveTab() !== "limits") return
    quotaTimer = task.delay(15, () => {
      quotaTimer = null
      if (disposed || getRefreshMin() <= 0 || getActiveTab() !== "limits"
        || !lastKnownSessionID || Layout.PanelState(PANEL_ID, lastKnownSessionID) !== "visible") return
      // Coalesce bursts of requests before checking the provider again.
      refreshAll(false)
    })
  }

  for (const evName of ["session.step.failed", "session.step.interrupted", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted", "session.idle"]) {
    Server.OnEvent(evName).Connect((event) => {
      const data = eventPayload(event)
      if (!data || !data.sessionID) return
      invalidateContext(data.sessionID)
      const st = liveStream.get(data.sessionID)
      if (!st) return
      st.active = false
      st.messageId = ""
      st.textChars = 0
      st.reasoningChars = 0
      st.lastEnded = null
      fireStreamThrottled(st, true)
    })
  }

  function usageFor(sessionID, resource) {
    const live = sessionID ? liveUsage.get(sessionID) : null
    if (live) return withTotal(readUsage(live))
    const info = resource && resource.json && resource.json.data
    return info ? withTotal(readUsage(info)) : null
  }

  async function refreshAgy() {
    if (external.busy.agy) return
    const gen = ++external.gen.agy
    if (isWeb || !Process || typeof Process.RunAsync !== "function") {
      external.busy.agy = false
      external.agy = { status: "unavailable", groups: [], error: "Unavailable on this platform", updatedAt: 0 }
      return
    }
    external.busy.agy = true
    external.agy = { ...external.agy, status: "loading", error: null }
    try {
      const result = await Process.RunAsync({
        program: "agy",
        args: ["usage", "--json"],
        timeout: 15,
      })
      if (disposed || gen !== external.gen.agy) return
      if (!result || !result.ok) {
        const msg = result && result.timedOut ? "Timed out" : "agy CLI unavailable"
        external.agy = { ...external.agy, status: "error", error: msg }
        return
      }
      const parsed = parseAgyUsage(result.stdout)
      external.agy = parsed.error ? { ...external.agy, status: "error", error: parsed.error } : {
        status: "ready",
        groups: parsed.groups,
        error: parsed.error,
        updatedAt: Date.now(),
      }
    } catch (err) {
      if (disposed || gen !== external.gen.agy) return
      external.agy = { ...external.agy, status: "error", error: sanitizeError(err, "agy CLI error") }
    } finally {
      if (gen === external.gen.agy) external.busy.agy = false
    }
  }

  async function refreshCodex() {
    if (external.busy.codex) return
    const gen = ++external.gen.codex
    if (isWeb || !Process || typeof Process.RunAsync !== "function") return
    external.busy.codex = true
    external.codex = { ...external.codex, status: "loading" }
    const runReader = (script) => Process.RunAsync(isWindows
      ? {
          program: "powershell.exe",
          args: ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
          timeout: 12,
        }
      : { program: "python3", args: ["-c", script], timeout: 12 })
    let liveAttempted = false
    try {
      try {
        const result = await runReader(isWindows ? CODEX_LIVE_SCRIPT_WIN : CODEX_LIVE_SCRIPT_POSIX)
        if (disposed || gen !== external.gen.codex) return
        liveAttempted = Boolean(result?.ok && String(result.stdout || "").trim())
        if (liveAttempted) {
          const parsed = parseCodexUsage(result.stdout, true)
          if (parsed.windows.length) {
            external.codex = { ...parsed, status: "ready", live: true }
            return
          }
        }
      } catch {
        // The local reader can still report historical quota when live data is unavailable.
      }

      if (disposed || gen !== external.gen.codex) return
      const result = await runReader(isWindows ? CODEX_READ_SCRIPT_WIN : CODEX_READ_SCRIPT_POSIX)
      if (disposed || gen !== external.gen.codex) return
      const parsed = parseCodexUsage(result?.ok ? result.stdout : "")
      if (external.codex.updatedAt > 0 && (external.codex.updatedAt > parsed.updatedAt
        || (external.codex.live && external.codex.updatedAt === parsed.updatedAt))) {
        external.codex = { ...external.codex, status: "error" }
        return
      }
      external.codex = {
        ...parsed,
        status: parsed.windows.length ? "ready" : liveAttempted ? "live-unavailable" : "empty",
        live: false,
      }
    } catch {
      if (disposed || gen !== external.gen.codex) return
      external.codex = external.codex.updatedAt > 0 ? { ...external.codex, status: "error" } : {
        status: liveAttempted ? "live-unavailable" : "empty",
        plan: "",
        windows: [],
        updatedAt: 0,
        live: false,
      }
    } finally {
      if (gen === external.gen.codex) external.busy.codex = false
    }
  }

  async function refreshDeepSeek() {
    const revision = deepSeekCredentialState?.Get().revision
    if (!credentialIsCurrent(deepSeekCredentialState, revision)) return
    const gen = ++external.gen.deepseek
    const current = () => !disposed && gen === external.gen.deepseek && credentialIsCurrent(deepSeekCredentialState, revision)
    if (!Secrets || typeof Secrets.GetAsync !== "function" || !Secrets.Available()) {
      external.busy.deepseek = false
      external.deepseek = { status: "unavailable", configured: false, available: false, balances: [], error: "Secure credential storage unavailable", updatedAt: 0 }
      return
    }
    let key = null
    try {
      key = await Secrets.GetAsync(DEEPSEEK_KEY_SECRET)
    } catch {
      if (!current()) return
      external.busy.deepseek = false
      external.deepseek = { ...external.deepseek, status: "error", error: "Credential storage access denied" }
      return
    }
    if (!current()) return
    if (!key) {
      external.busy.deepseek = false
      external.deepseek = { status: "unconfigured", configured: false, available: false, balances: [], error: null, updatedAt: 0 }
      return
    }
    if (isWeb || !Process || typeof Process.RunAsync !== "function") {
      external.busy.deepseek = false
      external.deepseek = { ...external.deepseek, status: "error", configured: true, error: "Local network helper unavailable" }
      return
    }
    external.busy.deepseek = true
    external.deepseek = { ...external.deepseek, status: "loading", configured: true, error: null }
    try {
      const json = await readQuotaEndpoint({
        url: "https://api.deepseek.com/user/balance", isLoopback: false,
      }, key, current)
      if (!current()) return
      if (typeof json?.is_available !== "boolean" || !Array.isArray(json.balance_infos)) {
        throw new Error("DeepSeek did not return valid balance data.")
      }
      const parsed = parseDeepSeekBalance(json)
      external.deepseek = {
        status: "ready",
        configured: true,
        available: parsed.available,
        balances: parsed.balances,
        error: null,
        updatedAt: Date.now(),
      }
    } catch (err) {
      if (!current()) return
      external.deepseek = { ...external.deepseek, status: "error", configured: true, error: sanitizeError(err, "Balance check failed") }
    } finally {
      if (gen === external.gen.deepseek) external.busy.deepseek = false
    }
  }

  async function refreshCustomQuota() {
    const revision = customCredentialState?.Get().revision
    if (isWeb || !credentialIsCurrent(customCredentialState, revision)) return
    const gen = ++external.gen.custom
    const current = () => !disposed && gen === external.gen.custom && credentialIsCurrent(customCredentialState, revision)
    external.busy.custom = true
    let display = ""
    try {
      let config
      try { config = await readCustomQuotaConfig(Secrets, customStorage) } catch {
        throw new Error("Could not read the saved quota source from credential storage.")
      }
      if (!current()) return
      if (config.legacy) throw new Error("Review and save the old quota endpoint in Options to migrate it.")
      const check = validateQuotaUrl(config.url)
      if (!check.ok) throw new Error(check.error)
      if (!check.url) {
        external.custom = { status: "unconfigured", configured: false, url: "", accounts: [], error: null, updatedAt: 0 }
        return
      }
      display = check.display
      if (!Process || typeof Process.RunAsync !== "function") throw new Error("Local network helper unavailable.")
      external.custom = { ...external.custom, status: "loading", configured: true, url: display, error: null }
      const json = await readQuotaEndpoint(check, config.token, current)
      if (!current()) return
      if (!Array.isArray(json?.accounts)) throw new Error("Source did not return valid quota accounts.")
      external.custom = {
        status: "ready",
        configured: true,
        url: display,
        accounts: parseCustomQuota(json),
        error: null,
        updatedAt: Date.now(),
      }
    } catch (err) {
      if (!current()) return
      external.custom = { ...external.custom, status: "error", configured: true, url: display || external.custom.url, error: sanitizeError(err, "Source check failed") }
    } finally {
      if (gen === external.gen.custom) external.busy.custom = false
    }
  }

  function refreshAll(forceServer) {
    if (disposed) return Promise.resolve()
    limitsVersion += 1
    statsVersion += 1
    if (forceServer) {
      resourceVersion += 1
    }
    external.initialized = true
    bumpExternal()

    return Promise.all([refreshAgy(), refreshCodex(), refreshDeepSeek(), refreshCustomQuota()])
      .catch(() => {})
      .finally(() => {
        if (disposed) return
        external.lastUpdatedAt = Date.now()
        bumpExternal()
        scheduleAutoRefresh()
      })
  }

  function ensureExternalLoaded() {
    if (disposed || external.initialized) return
    external.initialized = true
    Promise.resolve().then(() => refreshAll(false)).catch(() => {})
  }

  async function configureDeepSeekKey() {
    try {
      if (!Dialog || !Secrets || !Secrets.Available()) {
        if (Toast) Toast.Error("Unavailable", "Secure credential storage is not available on this host.")
        return
      }
      const revision = deepSeekCredentialState?.Get().revision
      const entered = await Dialog.PromptAsync({
        title: "DeepSeek API key",
        body: "Stored encrypted in your OS keychain / credential store (never plaintext). Used only to call https://api.deepseek.com/user/balance.",
        placeholder: "sk-...",
        confirmLabel: "Save",
        secret: true,
      })
      if (entered == null) return
      const trimmed = String(entered).trim()
      if (!trimmed) {
        if (Toast) Toast.Info("No key saved", "Entered key was empty.")
        return
      }
      if (!validBearerToken(trimmed)) {
        if (Toast) Toast.Error("Invalid API key", "Enter a valid DeepSeek API key.")
        return
      }
      if (await requestCredentialUpdate(deepSeekCredentials, revision, { token: trimmed }) && Toast) {
        Toast.Success("DeepSeek key saved", "Checking wallet balance...")
      }
    } catch {
      if (Toast) Toast.Error("Could not save key", "Credential storage could not save the key.")
    }
  }

  async function removeDeepSeekKey() {
    try {
      if (!Secrets || !Secrets.Available()) return
      const revision = deepSeekCredentialState?.Get().revision
      if (Dialog && typeof Dialog.ConfirmAsync === "function") {
        const ok = await Dialog.ConfirmAsync({
          title: "Remove DeepSeek API key?",
          body: "This deletes the saved DeepSeek key from secure credential storage and hides the live balance card.",
          confirmLabel: "Remove",
          cancelLabel: "Cancel",
          destructive: true,
        })
        if (!ok) return
      }
      if (await requestCredentialUpdate(deepSeekCredentials, revision, { token: "" }) && Toast) {
        Toast.Info("DeepSeek key removed")
      }
    } catch {
      if (Toast) Toast.Error("Could not remove key", "Credential storage did not remove the key.")
    }
  }

  const CUSTOM_SOURCE_DIALOG = "edit-custom-quota"
  const customUrlEditor = typeof ctx.CreateEditor === "function" ? ctx.CreateEditor() : null
  const customTokenEditor = typeof ctx.CreateEditor === "function" ? ctx.CreateEditor() : null
  let customDialogRevision
  let customDialogSequence = 0

  function dismissCustomQuotaDialog() {
    customDialogSequence += 1
    customTokenEditor.SetText("")
  }

  async function openCustomQuotaDialog() {
    if (isWeb || !Dialog || typeof Dialog.Open !== "function" || !customUrlEditor || !customTokenEditor) {
      if (Toast) Toast.Error("Unavailable", "The quota editor is unavailable on this host.")
      return
    }
    try {
      if (!Secrets?.Available()) {
        if (Toast) Toast.Error("Unavailable", "The quota editor requires secure credential storage.")
        return
      }
      const revision = customCredentialState?.Get().revision
      if (!credentialIsCurrent(customCredentialState, revision)) return
      const config = await readCustomQuotaConfig(Secrets, customStorage, true)
      if (disposed || !credentialIsCurrent(customCredentialState, revision)) return
      customDialogSequence += 1
      customDialogRevision = revision
      customUrlEditor.SetText(config.url)
      customTokenEditor.SetText("")
      Dialog.Open(CUSTOM_SOURCE_DIALOG)
    } catch {
      if (Toast) Toast.Error("Could not open source", "The saved quota source could not be read.")
    }
  }

  async function saveCustomQuota(rawUrl, rawToken, revision, dialogSequence) {
    const check = validateQuotaUrl(rawUrl)
    if (!check.ok) {
      if (Toast) Toast.Error("Invalid URL", check.error)
      return false
    }
    return requestCredentialUpdate(customCredentials, revision, { url: check.url, token: rawToken }, (next) => {
      if (dialogSequence === customDialogSequence) customDialogRevision = next
    })
  }

  async function removeCustomQuota() {
    try {
      const revision = customCredentialState?.Get().revision
      if (Dialog && typeof Dialog.ConfirmAsync === "function") {
        const ok = await Dialog.ConfirmAsync({
          title: "Remove HTTP quota source?",
          body: "This removes the endpoint and bearer token from the saved source.",
          confirmLabel: "Remove",
          cancelLabel: "Cancel",
          destructive: true,
        })
        if (!ok) return
      }
      if (await saveCustomQuota("", "", revision) && Toast) Toast.Info("HTTP quota source removed")
    } catch {
      if (Toast) Toast.Error("Could not remove source", "The source could not be removed.")
    }
  }

  // ── Limits tab sections (T3 Code-calm: quotas & balances only) ────────────
  function renderOpenCodeSection(reading, isDark, stacked, tokenUsage, serverKey, now) {
    const limitsData = reading.data
    if (!limitsData) return null
    const info = freshness(reading, now)
    const cards = []
    if (limitsData.go) {
      const go = limitsData.go
      const goItems = [
        ["go-rolling", "Session", go.rolling, "5h"],
        ["go-weekly", "Weekly", go.weekly, "weekly"],
        ["go-monthly", "Monthly", go.monthly, "monthly"],
      ]
      for (const [id, label, meter, winKey] of goItems) {
        if (!meter) continue
        const usedPct = finiteOrNull(meter.percent)
        if (usedPct == null) continue
        const meterInfo = freshness(reading, now, quotaExpired(meter.resetsAt, now))
        cards.push(quotaCard(id, label, meter.limited ? 0 : clamp(100 - usedPct, 0, 100), winKey, meter.resetsAt, {
          kind: "opencode", isDark, stacked, limited: Boolean(meter.limited),
          ...quotaReading(`opencode:${serverKey}:${id}`, meterInfo, usedPct, meter.resetsAt, now),
          ...quotaTokenOptionsFor(`${serverKey}:opencode:${id}`, tokenUsage[id], usedPct, meter.resetsAt, meterInfo, meter.limited),
        }))
      }
    }

    const budgets = Array.isArray(limitsData.budgets) ? limitsData.budgets : []
    for (const b of budgets) {
      const limit = finiteOrNull(b && b.limit)
      const spent = finiteOrNull(b && b.spent)
      if (limit == null || limit <= 0 || spent == null) continue
      const remaining = Math.max(0, limit - spent)
      const remainPct = clamp((remaining / limit) * 100, 0, 100)
      const modelNames = Array.isArray(b.models) ? b.models.map((m) => m && m.name).filter(Boolean) : []
      const label = b.coverage === "all"
        ? "Budget"
        : modelNames.length === 1
          ? modelNames[0]
          : modelNames.length > 1
            ? `${modelNames.length} models`
            : b.id
      const meterInfo = freshness(reading, now, quotaExpired(b.resetsAt, now))
      cards.push(quotaCard(`budget-${b.id}`, label, remainPct, "monthly", b.resetsAt, {
        kind: "opencode",
        isDark,
        stacked,
        limited: remaining <= 0,
        valueText: moneyExact(remaining),
        subLabel: `/ ${moneyExact(limit)}`,
        leftWidth: 124,
        help: b.scope === "each" ? "This budget applies to each model separately." : undefined,
        ...quotaReading(`budget:${serverKey}:${b.id}:${limit}`, meterInfo, (spent / limit) * 100, b.resetsAt, now),
      }))
    }

    if (cards.length === 0) return null
    return ui.col({ key: "section-opencode", w: "full", gap: 6 }, [
      providerSectionHeader("hdr-opencode", resolveProviderName("opencode", "OpenCode Go"), "opencode", resolvePlanBadge("opencode", ""), "subtle", freshnessBadge(info), providerTone("opencode", isDark).accent),
      ...cards,
    ])
  }

  function renderCodexSection(isDark, stacked, now, tokenUsage, serverKey) {
    const codex = external.codex
    const codexTitle = resolveProviderName("codex", "ChatGPT \u00b7 Codex")
    if (codex.status === "loading" && codex.windows.length === 0) {
      return ui.col({ key: "section-codex-load", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-codex-load", codexTitle, "codex", "Loading", "subtle", null, providerTone("codex", isDark).accent),
        emptyCard("codex-loading", "Checking Codex account limits...", null),
      ])
    }
    if (codex.status === "live-unavailable") {
      return ui.col({ key: "section-codex", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-codex", codexTitle, "codex", resolvePlanBadge("codex", ""), "subtle", freshnessBadge(freshness(codex, now)), providerTone("codex", isDark).accent),
        emptyCard("codex-unavailable", "Live Codex limits unavailable", "Check that the Codex CLI is signed in with ChatGPT. Token Tracker will retry automatically."),
      ])
    }
    if (codex.windows.length === 0) return null

    const info = freshness(codex, now)
    const cards = sortQuotaWindows(codex.windows, (w) => w && w.windowKey, (w) => w && w.label, (w) => w && w.windowMinutes).map((w) => {
      if (w.resetsAt != null && w.resetsAt <= now) {
        return cardCol(`codex-${w.id}`, [
          ui.text(w.label, { size: 11, color: "text-weak" }),
          ui.text("Awaiting Codex update", { size: 12, weight: "semibold", color: "text-muted" }),
          ui.text(codex.live
            ? "Reset time passed. Waiting for the next quota update."
            : "Live limits unavailable. Check your Codex CLI sign-in.", CAPTION),
        ], {
          gap: 4,
          help: `Before reset: ${w.remainingPct}% left.`,
        })
      }
      return quotaCard(`codex-${w.id}`, w.label, w.remainingPct, w.windowKey, w.resetsAt, {
        kind: "codex",
        isDark,
        stacked,
        windowMinutes: w.windowMinutes,
        limited: w.remainingPct <= 0,
        help: codex.live ? undefined : "Read from the local Codex session history.",
        ...quotaReading(`codex:${codex.plan}:${w.id}`, info, w.usedPct ?? 100 - w.remainingPct, w.resetsAt, now),
        ...quotaTokenOptionsFor(`${serverKey}:codex:${codex.plan}:${w.id}:${w.windowMinutes ?? w.windowKey}`, tokenUsage[`codex-${w.id}`], w.usedPct ?? 100 - w.remainingPct, w.resetsAt, info),
      })
    })

    return ui.col({ key: "section-codex", w: "full", gap: 6 }, [
      providerSectionHeader("hdr-codex", codexTitle, "codex", resolvePlanBadge("codex", codex.plan), "subtle", freshnessBadge(info), providerTone("codex", isDark).accent),
      ...cards,
    ])
  }

  function renderAgySection(isDark, stacked, tokenUsage, now, connected, serverKey) {
    const agy = external.agy
    const agyTitle = resolveProviderName("agy", "Antigravity")
    if (agy.status === "loading" && agy.groups.length === 0) {
      return ui.col({ key: "section-agy-load", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-agy-load", agyTitle, "agy", "Loading", "subtle", null, providerTone("agy", isDark).accent),
        emptyCard("agy-loading", "Checking local agy usage...", null),
      ])
    }
    const info = freshness(agy, now)
    if (!agy.groups.length) {
      return connected ? ui.col({ key: "section-agy-empty", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-agy-empty", agyTitle, "agy", "", "subtle", freshnessBadge(info), providerTone("agy", isDark).accent),
        emptyCard("agy-unavailable", "No quota readings", agy.error || "Check the local Antigravity CLI."),
      ]) : null
    }

    const cards = []
    for (let gi = 0; gi < agy.groups.length; gi += 1) {
      const g = agy.groups[gi]
      for (const b of sortQuotaWindows(g.buckets, (x) => x && x.windowKey, (x) => x && x.label, () => null)) {
        const cardLabel = b.label
        const meterInfo = freshness(agy, now, quotaExpired(b.resetsAt, now))
        cards.push(
          quotaCard(`agy-${gi}-${b.id}`, cardLabel, b.remainingPct, b.windowKey, b.resetsAt, {
            kind: guessProviderKind(`${g.name} ${b.label}`),
            isDark,
            stacked,
            limited: b.remainingPct <= 0,
            ...quotaReading(`agy:${g.id || gi}:${b.id}`, meterInfo, b.usedPct ?? 100 - b.remainingPct, b.resetsAt, now),
            ...quotaTokenOptionsFor(`${serverKey}:agy:${g.id || gi}:${b.id}`, tokenUsage[`agy-${gi}-${b.id}`], b.usedPct ?? 100 - b.remainingPct, b.resetsAt, meterInfo),
          }),
        )
      }
    }

    return ui.col({ key: "section-agy", w: "full", gap: 6 }, [
      providerSectionHeader("hdr-agy", agyTitle, "agy", resolvePlanBadge("agy", ""), "subtle", freshnessBadge(info), providerTone("agy", isDark).accent),
      ...cards,
    ])
  }

  function renderDeepSeekSection(view, isDark, hasDeepSeekProvider, deepseekLocalUsage, now) {
    const ds = external.deepseek
    const dsAccent = providerTone("deepseek", isDark).accent
    const dsTitle = resolveProviderName("deepseek", "DeepSeek")
    if (!ds.configured && !hasDeepSeekProvider) return null
    const info = freshness(ds, now)
    if (ds.error && !ds.updatedAt) {
      return ui.col({ key: "section-ds-err", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-ds-err", dsTitle, "deepseek", "", "subtle", freshnessBadge(info), dsAccent),
        emptyCard("ds-err-card", "Balance unavailable", ds.error),
      ])
    }

    if (!ds.configured) {
      return ui.col({ key: "section-ds-connected", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-ds-conn", dsTitle, "deepseek", resolvePlanBadge("deepseek", ""), "subtle", null, dsAccent),
        cardCol(
          "ds-conn-card",
          [
            ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
              ui.text("Balance not connected", { size: 12, color: "text-weak", grow: 1, minW: 0, truncate: true }),
               ui.button({
                 text: "Connect balance",
                help: "Open Options to add a DeepSeek key.",
                size: "small",
                variant: "ghost-muted",
                onPress: view.Handler(() => {
                  setActiveTab("options")
                }),
              }),
            ]),
          ],
          { px: 12, py: 8 },
        ),
      ])
    }

    if (ds.status === "loading" && ds.balances.length === 0) {
      return ui.col({ key: "section-ds-load", w: "full", gap: 6 }, [
        providerSectionHeader("hdr-ds-load", dsTitle, "deepseek", "Loading", "subtle", null, dsAccent),
        emptyCard("ds-loading", "Checking wallet balance...", null),
      ])
    }

    return ui.col({ key: "section-ds", w: "full", gap: 6 }, [
      providerSectionHeader(
        "hdr-ds",
        dsTitle,
        "deepseek",
        ds.available ? resolvePlanBadge("deepseek", "API") : "Exhausted",
        ds.available ? "subtle" : "danger",
        freshnessBadge(info),
        dsAccent,
      ),
      ...ds.balances.map((b, i) => {
        const isUsd = String(b.currency || "").toUpperCase() === "USD"
        const left = isUsd ? estimateDeepSeekTokensLeft(b.total, deepseekLocalUsage) : null
        const totalLeft = isUsd ? estimateDeepSeekTotalTokensLeft(b.total, deepseekLocalUsage) : null
        const tokenText = left != null ? `${left > 0 ? "~" : ""}${exact(left)} uncached tokens left` : "Calculating tokens..."
        const tokenSubText = left != null && totalLeft != null && totalLeft > left
          ? `~${exact(totalLeft)} total at past rates`
          : null
        const tokenRows = left == null ? [] : [
          ["Local priced spend", moneyExact(deepseekLocalUsage.pricedCost)],
          ["Uncached tokens", exact(deepseekLocalUsage.pricedUncachedTokens)],
          ["Total with cache", exact(deepseekLocalUsage.pricedTokens)],
        ]
        return cardCol(
          `ds-bal-${i}`,
          [
            ui.row({ w: "full", justify: "between", align: "end", gap: 10 }, [
              ui.col({ gap: 2, shrink: false }, [
                ui.text(`Wallet balance (${b.currency})`, { size: 11, color: "text-weak" }),
                ui.row({ gap: 4, align: "end" }, [
                  ui.text(moneyExact(b.total, b.currency), {
                    size: 20,
                    weight: "semibold",
                    color: ds.available ? "text-strong" : "status-danger",
                    tabular: true,
                    noWrap: true,
                  }),
                  ui.text("left", { size: 10, color: "text-faint", pb: 3, noWrap: true }),
                ]),
              ]),
              ui.col({ gap: 2, align: "end", grow: 1, minW: 0 }, [
                ui.text(`Top-up ${moneyExact(b.toppedUp, b.currency)}`, { ...CAPTION_TABULAR, noWrap: true }),
                b.granted > 0
                  ? ui.text(`Grant ${moneyExact(b.granted, b.currency)}`, { ...CAPTION_TABULAR, noWrap: true })
                  : null,
              ]),
            ]),
              getShowTokenEstimates() && isUsd && info.text === "Live"
                ? detailsTooltip(`ds-estimate-${i}`, ui.col({ w: "full", gap: 2 }, [
                    ui.text(tokenText, { size: 10, color: "text-muted", tabular: true, noWrap: true, truncate: true }),
                    tokenSubText
                      ? ui.text(tokenSubText, { size: 10, color: "text-faint", tabular: true, noWrap: true, truncate: true })
                      : null,
                  ]), "Wallet token estimate", tokenRows, left == null
                    ? "Waiting for local DeepSeek usage with a reported cost."
                    : "Balance divided by historical cost per token. This assumes the same model, input, output, and cache mix.")
                : null,
          ],
          { px: 12, py: 10, gap: 8 },
        )
      }),
    ])
  }

  function renderCustomSections(isDark, stacked, tokenUsage, now, serverKey) {
    const custom = external.custom
    if (!custom.configured || custom.status === "unconfigured" || custom.status === "idle") {
      return []
    }
    let hostLabel = "Custom source"
    try {
      const parsed = new URL(custom.url)
      if (parsed.host) hostLabel = parsed.host
    } catch {
      // Keep fallback
    }
    const info = freshness(custom, now)
    if (custom.status === "error" && !custom.accounts.length) {
      return [
        ui.col({ key: "section-custom-err", w: "full", gap: 6 }, [
          providerSectionHeader("hdr-custom-err", hostLabel, null, "", "subtle", freshnessBadge(info)),
          cardCol("custom-err-card", [
            ui.text(custom.error || "Could not load source", { size: 11, color: "status-danger", wrap: true }),
          ]),
        ]),
      ]
    }
    if (custom.status === "loading" && custom.accounts.length === 0) {
      return [
        ui.col({ key: "section-custom-load", w: "full", gap: 6 }, [
          providerSectionHeader("hdr-custom-load", hostLabel, null, "Loading", "subtle", null),
          emptyCard("custom-loading", "Loading quota source...", null),
        ]),
      ]
    }
    return custom.accounts.map((acc) => {
      const kind = guessProviderKind(acc.label)
      const labelKey = `custom:${acc.id}`
      const defaultTitle = prettyProviderName(acc.label)
      const autoBadge = String(acc.plan || acc.badge || "").trim()
      return ui.col({ key: `section-custom-${acc.id}`, w: "full", gap: 6 }, [
        providerSectionHeader(
          `hdr-custom-${acc.id}`,
          resolveProviderName(labelKey, defaultTitle),
          kind,
          resolvePlanBadge(labelKey, autoBadge),
          "subtle",
          freshnessBadge(info),
          providerTone(kind, isDark).accent,
        ),
        ...sortQuotaWindows(acc.windows, (x) => x && x.windowKey, (x) => x && x.label, () => null).map((w) => {
          const meterInfo = freshness(custom, now, quotaExpired(w.resetsAt, now))
          return quotaCard(`cw-${acc.id}-${w.id}`, w.label, w.remainingPct, w.windowKey, w.resetsAt, {
            kind: guessProviderKind(`${acc.label} ${w.label}`),
            isDark,
            stacked,
            limited: w.usedPct >= 100,
            ...quotaReading(`custom:${customCredentialState?.Get().revision}:${acc.id}:${w.id}`, meterInfo, w.usedPct, w.resetsAt, now),
            ...quotaTokenOptionsFor(`custom:${serverKey}:${custom.url}:${acc.id}:${autoBadge}:${w.id}:${w.windowKey}`, tokenUsage[`cw-${acc.id}-${w.id}`], w.usedPct, w.resetsAt, meterInfo),
          })
        }),
      ])
    })
  }

  // ── Options tab (keys, sources, display preferences, refresh) ─────────────
  function renderOptionsTab(view, isDark) {
    const ds = external.deepseek
    const dsAccent = providerTone("deepseek", isDark).accent
    const dsConfigured = ds.configured
    const dsStatusText = ds.status === "ready"
      ? (ds.available ? "Connected" : "Exhausted")
      : ds.status === "loading"
        ? "Checking..."
        : dsConfigured && ds.error
          ? (ds.error || "Error")
          : "Not connected"

    const custom = external.custom
    const customConfigured = custom.configured && custom.status !== "unconfigured" && custom.status !== "idle"
    let customHost = customConfigured ? "Saved source" : "Not configured"
    if (customConfigured && custom.url) {
      try {
        customHost = new URL(custom.url).host || custom.url
      } catch {
        customHost = custom.url
      }
    }

    const showPill = getShowHeaderPill()
    const showFooter = getShowFooter()
    const hideZero = getHideZeroCost()
    const showTokenEstimates = getShowTokenEstimates()
    const numSep = getNumberSep()
    const refreshMin = getRefreshMin()

    function switchRow(key, title, subtitle, checked, onToggle) {
      return ui.row({ key, w: "full", justify: "between", align: "center", gap: 10 }, [
        ui.col({ gap: 1, grow: 1, minW: 0 }, [
          ui.text(title, { size: 12, color: "text-base", truncate: true }),
          subtitle ? ui.text(subtitle, CAPTION) : null,
        ]),
        ui.switch({
          key: `${key}-sw`,
          checked,
          label: title,
          help: subtitle,
          onChange: view.Handler((event) => {
            const next = event && typeof event.checked === "boolean" ? event.checked : !checked
            onToggle(next)
          }),
        }),
      ])
    }

    return ui.col({ key: "tab-options", w: "full", gap: 14 }, [
      ui.col({ key: "opt-sources-sec", w: "full", gap: 6 }, [
        sectionHeader("hdr-opt-sources", "Keys & sources", null, null),
        cardCol(
          "opt-deepseek-card",
          [
            ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
              ui.row({ gap: 7, align: "center", grow: 1, minW: 0 }, [
                ui.icon(PROVIDER_ICON, { size: 15, color: dsAccent, shrink: false }),
                ui.col({ gap: 1, grow: 1, minW: 0 }, [
                  ui.text("DeepSeek balance", { size: 12, weight: "semibold", color: "text-strong", truncate: true }),
                  ui.text(dsStatusText, { size: 10, color: ds.status === "error" ? "status-danger" : "text-faint", truncate: true }),
                ]),
              ]),
              ui.row({ gap: 4, align: "center", shrink: false }, [
                ui.button({
                  text: dsConfigured ? "Update key" : "Add key",
                  help: dsConfigured ? "Replace the saved DeepSeek key." : "Connect a DeepSeek wallet balance.",
                  size: "small",
                  variant: dsConfigured ? "ghost-muted" : "outline",
                  onPress: view.Handler(() => {
                    configureDeepSeekKey()
                  }),
                }),
                dsConfigured
                  ? ui.button({
                      text: "Remove",
                      help: "Remove the saved DeepSeek key after confirmation.",
                      size: "small",
                      variant: "ghost-muted",
                      onPress: view.Handler(() => {
                        removeDeepSeekKey()
                      }),
                    })
                  : null,
              ]),
            ]),
            ui.text("Stored encrypted in your OS keychain / credential store. Used only for api.deepseek.com/user/balance.", CAPTION),
          ],
          { px: 12, py: 10, gap: 6 },
        ),
        cardCol(
          "opt-custom-card",
          [
            ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
              ui.row({ gap: 7, align: "center", grow: 1, minW: 0 }, [
                ui.icon("provider-default", { size: 15, color: "text-muted", shrink: false }),
                ui.col({ gap: 1, grow: 1, minW: 0 }, [
                  ui.text("HTTP quota source", { size: 12, weight: "semibold", color: "text-strong", truncate: true }),
                  ui.text(custom.status === "error" ? (custom.error || "Error") : customHost, {
                    size: 10,
                    color: custom.status === "error" ? "status-danger" : "text-faint",
                    truncate: true,
                  }),
                ]),
              ]),
              ui.row({ gap: 4, align: "center", shrink: false }, [
                ui.button({
                  text: customConfigured ? "Edit" : "Add",
                  help: "Configure a T3 Code v1 quota endpoint.",
                  size: "small",
                  variant: customConfigured ? "ghost-muted" : "outline",
                  onPress: view.Handler(() => {
                    openCustomQuotaDialog()
                  }),
                }),
                customConfigured
                  ? ui.button({
                      text: "Remove",
                      help: "Remove the saved quota endpoint after confirmation.",
                      size: "small",
                      variant: "ghost-muted",
                      onPress: view.Handler(() => {
                        removeCustomQuota()
                      }),
                    })
                  : null,
              ]),
            ]),
            ui.text("Optional HTTPS T3 Code v1 quota JSON endpoint. Bearer token is bound to that host's origin.", CAPTION),
          ],
          { px: 12, py: 10, gap: 6 },
        ),
      ]),
      ui.col({ key: "opt-display-sec", w: "full", gap: 6 }, [
        sectionHeader("hdr-opt-display", "Display", null, null),
        cardCol(
          "opt-display-card",
          [
            switchRow("opt-pill", "Header pill", "Show live session total in top bar", showPill, setShowHeaderPill),
            ui.divider({ key: "opt-div-1" }),
            switchRow("opt-footer", "Message footer", "Show token count under replies", showFooter, setShowFooter),
            ui.divider({ key: "opt-div-2" }),
            switchRow("opt-zero", "Hide $0.00", "Suppress zero cost outside tooltips", hideZero, setHideZeroCost),
            ui.divider({ key: "opt-div-3" }),
            switchRow("opt-token-est", "Token estimates", "Show ~tokens left on Limits cards", showTokenEstimates, setShowTokenEstimates),
            ui.divider({ key: "opt-div-4" }),
            ui.row({ key: "opt-sep", w: "full", justify: "between", align: "center", gap: 8 }, [
              ui.text("Thousands separator", { size: 12, color: "text-base" }),
              ui.tabs({
                value: numSep === "," ? "comma" : "dot",
                help: "Choose how thousands are separated in usage counts.",
                variant: "pill",
                size: "small",
                items: [
                  { id: "dot", label: "1.000" },
                  { id: "comma", label: "1,000" },
                ],
                onChange: view.Handler((event) => {
                  const next = typeof event === "string" ? event : event && event.value
                  setNumberSep(next === "comma" ? "," : ".")
                }),
              }),
            ]),
          ],
          { px: 12, py: 10, gap: 10 },
        ),
      ]),
      ui.col({ key: "opt-data-sec", w: "full", gap: 6 }, [
        sectionHeader("hdr-opt-data", "Data & refresh", null, null),
        cardCol(
          "opt-data-card",
          [
            ui.row({ key: "opt-refresh", w: "full", justify: "between", align: "center", gap: 8 }, [
              ui.col({ gap: 1, grow: 1, minW: 0 }, [
                ui.text("Auto-refresh", { size: 12, color: "text-base" }),
                ui.text("Re-checks external quotas & balances while the panel is open (initial load runs once on open).", CAPTION),
              ]),
              ui.tabs({
                value: String(refreshMin),
                help: "Choose how often usage and quotas refresh while the panel is open.",
                variant: "pill",
                size: "small",
                items: [
                  { id: "1", label: "1m" },
                  { id: "5", label: "5m" },
                  { id: "0", label: "Off" },
                ],
                onChange: view.Handler((event) => {
                  const next = typeof event === "string" ? event : event && event.value
                  setRefreshMin(Number(next))
                }),
              }),
            ]),
          ],
          { px: 12, py: 10, gap: 8 },
        ),
      ]),
      ui.col({ key: "opt-plans-sec", w: "full", gap: 6 }, [
        sectionHeader("hdr-opt-plans", "Provider labels", null, null),
        cardCol(
          "opt-plans-card",
          (() => {
            const labels = getPlanLabels()
            const items = [
              { id: "agy", defaultName: "Antigravity", color: providerTone("agy", isDark).accent, auto: "" },
              { id: "codex", defaultName: "ChatGPT \u00b7 Codex", color: providerTone("codex", isDark).accent, auto: external.codex.plan || "" },
              { id: "deepseek", defaultName: "DeepSeek", color: dsAccent, auto: dsConfigured ? "API" : "" },
              { id: "opencode", defaultName: "OpenCode Go", color: providerTone("opencode", isDark).accent, auto: "" },
            ]
            if (Array.isArray(external.custom.accounts)) {
              for (const acc of external.custom.accounts) {
                const cKind = guessProviderKind(acc.label)
                items.push({
                  id: `custom:${acc.id}`,
                  defaultName: prettyProviderName(acc.label),
                  color: providerTone(cKind, isDark).accent,
                  auto: String(acc.plan || acc.badge || "").trim(),
                })
              }
            }
            const rows = []
            for (let i = 0; i < items.length; i += 1) {
              const it = items[i]
              const entry = labels[it.id] || { name: "", badge: "" }
              const shownName = entry.name || it.defaultName
              const badgeStatus = entry.badge
                ? entry.badge
                : it.auto
                  ? `${it.auto} (auto)`
                  : ""
              if (i > 0) rows.push(ui.divider({ key: `opt-plan-div-${i}` }))
              rows.push(
                ui.row({ key: `opt-plan-${it.id}`, w: "full", justify: "between", align: "center", gap: 8 }, [
                  ui.row({ gap: 7, align: "center", grow: 1, minW: 0 }, [
                    ui.icon(PROVIDER_ICON, { size: 14, color: it.color, shrink: false }),
                    ui.text(shownName, { size: 12, color: "text-base", truncate: true }),
                    badgeStatus ? ui.badge({ text: badgeStatus, variant: "subtle" }) : null,
                  ]),
                  ui.button({
                    text: "Edit",
                    label: `Edit ${shownName}`,
                    help: "Change the provider label or plan badge.",
                    size: "small",
                    variant: "ghost-muted",
                    onPress: view.Handler(() => {
                      openEditProviderDialog(it.id, it.defaultName, it.auto)
                    }),
                  }),
                ]),
              )
            }
            if (planLabelsCorrupt) {
              rows.push(ui.divider({ key: "opt-plan-corrupt-div" }))
              rows.push(ui.text("Stored provider labels could not be parsed; edits are disabled to prevent overwriting data.", { size: 10, color: "status-warning", wrap: true }))
            }
            rows.push(ui.divider({ key: "opt-plan-note-div" }))
            rows.push(ui.text("Display-only labels shown in Limits (does not change subscriptions).", CAPTION))
            return rows
          })(),
          { px: 12, py: 10, gap: 8 },
        ),
      ]),
      ui.col({ key: "opt-about-sec", w: "full", gap: 6 }, [
        sectionHeader("hdr-opt-about", "About", null, null),
        cardCol(
          "opt-about-card",
          [
            ui.col({ gap: 3, w: "full" }, [
              ui.text(`Token Tracker v${PLUGIN_VERSION}`, { size: 12, weight: "semibold", color: "text-base" }),
              ui.text("Token Tracker does not send telemetry or upload transcripts. Live streaming counts are character-based (~4 chars/token) until each step ends.", CAPTION),
            ]),
          ],
          { px: 12, py: 10 },
        ),
      ]),
    ])
  }

  // ── Session tab (unified calm style + segmented bar + clear context) ─────
  function renderSessionTab(view, usage, contextRes, contextData, recentContext, sessionID, isDark, stacked) {
    if (!sessionID) {
      return emptyCard("no-session", "No active session", "Open a session to inspect its token and context window breakdown.")
    }
    const uBase = usage || withTotal(readUsage({}))
    const stLive = sessionID ? liveStream.get(sessionID) : null
    const liveEstOut = stLive && stLive.active && stLive.textChars > 0 ? Math.ceil(stLive.textChars / 4) : 0
    const liveEstReason = stLive && stLive.active && stLive.reasoningChars > 0 ? Math.ceil(stLive.reasoningChars / 4) : 0
    const isLiveStreaming = liveEstOut > 0 || liveEstReason > 0
    const u = {
      ...uBase,
      output: uBase.output + liveEstOut,
      reasoning: uBase.reasoning + liveEstReason,
      total: uBase.total + liveEstOut + liveEstReason,
    }
    const win = contextData && contextData.window ? contextData.window : null
    const estimated = finiteOrNull(contextData?.estimatedTotal)
    const measured = win?.measured > 0 ? win.measured : null
    const contextTokens = estimated ?? measured
    const contextPrefix = estimated == null ? "" : "~"
    const usedPct = win?.limit > 0 && contextTokens != null ? (contextTokens / win.limit) * 100 : null
    const barPct = clamp(usedPct ?? 0, 0, 100)
    const compPct = win && win.limit > 0 && win.compactionTrigger > 0
      ? clamp((win.compactionTrigger / win.limit) * 100, 0, 100)
      : null
    const buckets = contextData && Array.isArray(contextData.buckets)
      ? contextData.buckets.slice().filter((b) => (b.tokens || 0) > 0).sort((a, b) => (b.tokens || 0) - (a.tokens || 0))
      : []
    const ctxExpanded = getCtxExpanded()
    const total = u.total
    const cacheHit = cacheHitPercent(uBase)

    // Theme-driven semantic tokens for token categories
    const segColors = {
      cacheRead: "status-success",
      input: "status-info",
      output: "accent",
      reasoning: "status-warning",
      cacheWrite: "text-muted",
    }

    const segments = [
      { key: "cr", label: "Cache read", value: u.cacheRead, color: segColors.cacheRead },
      { key: "in", label: "Input", value: u.input, color: segColors.input },
      { key: "out", label: "Output", value: u.output, color: segColors.output },
      { key: "think", label: "Thinking", value: u.reasoning, color: segColors.reasoning },
      { key: "cw", label: "Cache write", value: u.cacheWrite, color: segColors.cacheWrite },
    ]

    const contextSettings = [
      win?.compactionTrigger > 0 ? compactRow("ctx-comp", "Compaction trigger", exact(win.compactionTrigger)) : null,
      win?.reserve > 0 ? compactRow("ctx-res", "Reserved output", exact(win.reserve)) : null,
    ].filter(Boolean)

    const ctxFillKind = usedPct >= 90 ? "danger" : usedPct >= 75 ? "warn" : "default"
    const ctxTone = providerTone(ctxFillKind, isDark)

    return ui.col({ key: "tab-session", w: "full", gap: 14 }, [
      heroStatPair(
        "session-hero",
        "Session total",
        "tokens",
        `${isLiveStreaming ? "~" : ""}${exact(total)}`,
        cacheHit ? `${cacheHit} cached` : isLiveStreaming ? "live updating" : "cumulative tokens",
        "Cost",
        "cost",
        u.cost > 0 || !getHideZeroCost() ? money(u.cost) : "\u2014",
        u.cost > 0 ? "reported USD" : "no cost reported",
        cacheHit ? CACHE_HIT_HELP : undefined,
      ),
      ui.col({ key: "session-breakdown-sec", w: "full", gap: 6 }, [
        sectionHeader("hdr-session-bk", "Token breakdown", "tokens"),
        cardCol(
          "session-breakdown-card",
          [
            segmentedBreakdownBar(segments, total),
            ui.col({ w: "full", gap: 7, pt: 2 }, segments.map((s) =>
              breakdownLegendRow(`s-${s.key}`, s.label, s.value, total, s.color),
            )),
          ],
          { px: 12, py: 12, gap: 10 },
        ),
      ]),
      win
        ? ui.col({ key: "session-ctx-sec", w: "full", gap: 6 }, [
            sectionHeader("hdr-session-ctx", "Context window", "context"),
            cardCol(
              "ctx-card",
              [
                ui.row({ w: "full", justify: "between", align: "end", gap: 8 }, [
                  ui.row({ gap: 4, align: "end" }, [
                    ui.text(usedPct == null ? "—" : `${contextPrefix}${formatPctForTip(usedPct)}%`, {
                      size: 20,
                      weight: "semibold",
                      color: usedPct >= 90 ? "status-danger" : usedPct >= 75 ? "status-warning" : "text-strong",
                      tabular: true,
                      noWrap: true,
                    }),
                    ui.text(estimated == null ? "measured" : "estimated", { size: 10, color: "text-faint", pb: 3, noWrap: true }),
                  ]),
                  ui.text(contextTokens == null ? "—" : `${contextPrefix}${exact(contextTokens)}${win.limit > 0 ? ` / ${exact(win.limit)}` : " tokens"}`, {
                    size: 11,
                    color: "text-muted",
                    tabular: true,
                    pb: 3,
                    noWrap: true,
                  }),
                ]),
                win.limit > 0 ? ui.box({
                  key: "context-meter",
                  w: "full",
                  h: stacked ? 14 : 16,
                  radius: 4,
                  fill: ctxTone.track,
                  clip: 4,
                  help: win.compactionTrigger > 0
                    ? `Compaction marker: ${exact(win.compactionTrigger)} tokens`
                    : "Active context as a share of the model window.",
                }, [
                  ui.row({ w: "full", h: "full", gap: 0, pin: { left: 0, top: 0, right: 0, bottom: 0 } }, [
                    barPct > 0 ? ui.box({ h: "full", grow: barPct, fill: ctxTone.fill }) : null,
                    barPct < 100 ? ui.box({ h: "full", grow: 100 - barPct }) : null,
                  ]),
                  compPct != null
                    ? ui.row({ w: "full", h: "full", gap: 0, pin: { left: 0, top: 0, right: 0, bottom: 0 } }, [
                        ui.box({ h: "full", grow: compPct }),
                        ui.row({ w: 4, h: "full", gap: 0 }, [
                          ui.box({ w: 1, h: "full", fill: ctxTone.track }),
                          ui.box({ w: 2, h: "full", fill: ctxTone.marker }),
                          ui.box({ w: 1, h: "full", fill: ctxTone.track }),
                        ]),
                        ui.box({ h: "full", grow: 100 - compPct }),
                      ])
                    : null,
                ]) : null,
                measured == null ? null : compactRow("ctx-measured", "Last measured prompt", exact(measured)),
                isLiveStreaming ? compactRow("ctx-generating", "Generating this step", `~${exact(liveEstOut + liveEstReason)} tokens`) : null,
                contextRes?.error ? ui.text("Showing last available context", CAPTION) : null,
              ],
              { px: 12, py: 10, gap: 8 },
            ),
            contextSettings.length > 0 || buckets.length > 0
              ? cardCol(
                  "ctx-details-wrap",
                  [
                    ui.collapsible({
                      key: "ctx-details-hdr", title: "Context breakdown", icon: "context",
                      badge: `${buckets.length}`, open: ctxExpanded, ghost: true, size: "small",
                      help: "Show reserve, compaction threshold, and token categories.",
                      onToggle: view.Handler((event) => setCtxExpanded(event?.open ?? !ctxExpanded)),
                    }, ctxExpanded ? [
                      ui.col({ w: "full", gap: 8, pt: 8, pb: 4 }, [
                        contextSettings.length ? ui.col({ w: "full", gap: 5 }, contextSettings) : null,
                        contextSettings.length && buckets.length ? ui.divider({ key: "ctx-div" }) : null,
                        buckets.length ? ui.col({ w: "full", gap: 5 }, buckets.map((bucket) =>
                          compactRow(`ctx-b-${bucket.id}`, prettyBucketName(bucket.id), `~${exact(bucket.tokens)} (${bucket.count})`),
                        )) : null,
                      ]),
                    ] : []),
                  ],
                  { px: 12, py: 8 },
                )
              : null,
          ])
        : ui.col({ key: "session-ctx-empty", w: "full", gap: 6 }, [
            sectionHeader("hdr-session-ctx-e", "Context window", "context"),
            contextRes && contextRes.error
              ? emptyCard("ctx-err", "Could not load context", sanitizeError(contextRes.error, "Context usage unavailable"))
              : emptyCard("ctx-empty", "Waiting for turn", "Context window breakdown appears after the first model turn."),
          ]),
      recentContext?.turns.length ? cardCol("context-changes", [
        ui.text("Recent prompt sizes", { size: 12, weight: "semibold", color: "text-strong" }),
        ui.text("Prompt tokens sent to the model, newest first. Change compares with the prior request. Turn rows group one user message with its reply.", { ...CAPTION, wrap: true }),
        ...recentContext.turns.map((turn) => {
          const sign = turn.delta > 0 ? "+" : turn.delta < 0 ? "−" : ""
          const change = `${sign}${exact(Math.abs(turn.delta))}`
          const summary = turn.baseline
            ? `${exact(turn.prompt)} · ${turn.delta ? `${change} since first reading` : "first reading"}`
            : `${exact(turn.prompt)} · ${change}`
          const changeExact = turn.baseline
            ? (turn.delta ? `${sign}${exact(Math.abs(turn.delta))} since first reading` : "first reading")
            : `${sign}${exact(Math.abs(turn.delta))} vs previous request`
          return ui.col({ key: `context-${turn.key}`, w: "full", help: `${exact(turn.prompt)} prompt tokens · ${changeExact}` }, [
            compactRow(`context-row-${turn.key}`, turn.label, summary),
          ])
        }),
        recentContext.reading?.count > 0 ? ui.text(recentContext.reading.reclaimed != null
          ? `Last compaction: ${exact(recentContext.reading.reclaimed)} fewer prompt tokens`
          : `Compactions: ${recentContext.reading.count} · saved tokens not measured`, { ...CAPTION, wrap: true }) : null,
      ]) : null,
    ])
  }

  function readDailyStats(period, statsData) {
    if (!statsData) return []
    let pending = 0
    const results = []
    for (let from = period.today; from >= period.chartFrom; from -= DAY_MS) {
      const date = new Date(from).toISOString().slice(0, 10)
      const end = Math.min(from + DAY_MS, statsData.range?.to || from + DAY_MS)
      if (end <= from) continue
      if (statsRange.id === "today") {
        results.push({ date, usage: withTotal(readUsage(statsData)) })
        continue
      }
      if (pending >= 3) {
        results.push({ date })
        continue
      }
      const resource = Server.Resource(`${STATS_PATH}&from=${from}&to=${end}`, resourceVersion)
      const data = resource?.status === "ready" ? resource.json?.data : null
      const error = resource?.status === "error" || Boolean(resource?.error || (resource?.status === "ready" && !data))
      if (!data && !error) pending += 1
      results.push({ date, error, usage: data ? withTotal(readUsage(data)) : null })
    }
    return results.reverse()
  }

  async function exportCsv(data, rangeId) {
    if (!data || csvBusy || !App?.WriteDataFileAsync) return
    csvBusy = true
    changed.Fire()
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
      const name = `token-tracker-${rangeId}-${timestamp}-${Math.random().toString(36).slice(2, 8)}.csv`
      const result = await App.WriteDataFileAsync(name, usageCsv(data, (row) => withTotal(readUsage(row))))
      if (!result?.ok) throw new Error("The desktop app could not write the export.")
      lastCsv = name
      Toast?.Success("Usage CSV saved", name)
    } catch {
      Toast?.Error("Could not export usage", "The desktop app could not save the CSV to plugin data.")
    } finally {
      csvBusy = false
      if (!disposed) changed.Fire()
    }
  }

  function renderStatsControls(view, data) {
    const rangeId = statsRange.id
    return cardCol("stats-controls", [
      ui.row({ w: "full", wrap: true, justify: "between", align: "center", gap: 6 }, [
        ui.tabs({
          value: rangeId,
          size: "small",
          help: "Filter totals and providers by UTC calendar days.",
          items: STATS_RANGES.map(({ id, label }) => ({ id, label })),
          onChange: view.Handler((event) => {
            const range = STATS_RANGES.find((item) => item.id === (event?.value ?? event))
            if (!range) return
            statsRange = range
            chartHover = null
            changed.Fire()
          }),
        }),
        ui.button({
          text: "Export CSV", size: "small", variant: "outline", loading: csvBusy,
          disabled: !data || !App?.WriteDataFileAsync,
          help: "Save usage and reported cost for this range to a local CSV.",
          onPress: view.Handler(() => exportCsv(data, rangeId)),
        }),
      ]),
      lastCsv && System?.Reveal && App?.PluginDataDir
        ? ui.button({
            text: "Show last export", size: "small", variant: "ghost-muted",
            help: "Reveal the saved CSV in your file manager.",
            onPress: view.Handler(() => System.Reveal(`${App.PluginDataDir()}${isWindows ? "\\" : "/"}${lastCsv}`)),
          })
        : null,
    ], { px: 8, py: 8, gap: 4 })
  }

  function renderDailyChart(view, days) {
    const isCost = statsMetric === "cost"
    const values = days.map((day) => {
      const value = isCost ? day.usage.cost : day.usage.total
      return Number.isFinite(value) ? Math.max(0, value) : 0
    })
    const ticks = chartTicks(Math.max(...values), isCost).reverse()
    const max = ticks[0]
    const height = 110
    const inset = 6
    const baseline = height - inset
    const plotHeight = baseline - inset
    const slot = 100 / days.length
    const shapes = ticks.map((tick) => {
      const y = baseline - tick / max * plotHeight
      return { kind: "line", from: [0, y], to: [100, y], color: "border-weak", width: 1 }
    })
    for (let i = 0; i < values.length; i += 1) {
      const barHeight = values[i] / max * plotHeight
      if (barHeight > 0) shapes.push({
        kind: "rect",
        rect: [(i + 0.18) * slot, baseline - barHeight, slot * 0.64, barHeight],
        fill: i === chartHover ? "text-strong" : "accent",
      })
    }

    function setHovered(index) {
      if (chartHover === index) return
      chartHover = index
      changed.Fire()
    }

    const first = days[0]
    const middle = days[Math.floor(days.length / 2)]
    const last = days[days.length - 1]
    const dates = days.length === 1 ? [first] : days.length === 2 ? [first, last] : [first, middle, last]
    return ui.row({ w: "full", align: "start", gap: 7 }, [
      ui.col({ h: height, align: "end", justify: "between", shrink: false }, ticks.map((tick) =>
        ui.text(chartTickLabel(tick, isCost), { ...CAPTION_TABULAR, noWrap: true }))),
      ui.col({ grow: 1, minW: 0, gap: 2 }, [
        ui.canvas({
          key: "daily-chart-plot", w: "full", h: height, viewBox: [100, height], shapes,
          onPointerMove: view.Handler((event) => {
            setHovered(event?.inside && Number.isFinite(event.nx)
              ? clamp(Math.floor(event.nx * days.length), 0, days.length - 1)
              : null)
          }),
          onHover: view.Handler((event) => { if (!event?.entered) setHovered(null) }),
        }),
        ui.row({ w: "full", justify: dates.length === 1 ? "center" : "between" }, dates.map((day) =>
          ui.text(day.date.slice(5), { ...CAPTION_TABULAR, key: day.date, noWrap: true }))),
      ]),
    ])
  }

  function renderDailyStats(view, days) {
    const complete = days.length > 0 && days.every((day) => day.usage)
    const hasError = days.some((day) => day.error)
    const pending = days.some((day) => !day.usage && !day.error)
    const selected = days[chartHover ?? -1]
    const label = statsRange.id === "all" ? "Daily usage · last 30 days (UTC)" : "Daily usage · UTC"
    function dailyValue({ total, cost }) {
      return `${exact(total)} tokens${cost > 0 || !getHideZeroCost() ? ` · ${moneyExact(cost)}` : ""}`
    }
    return cardCol("daily-usage", [
      ui.text(label, { size: 12, color: "text-strong", weight: "semibold" }),
      ui.tabs({
        value: statsMetric, size: "small",
        items: [{ id: "tokens", label: "Tokens" }, { id: "cost", label: "Cost" }],
        help: "Switch between daily token totals and reported USD cost.",
        onChange: view.Handler((event) => {
          statsMetric = (event?.value ?? event) === "cost" ? "cost" : "tokens"
          changed.Fire()
        }),
      }),
      complete ? renderDailyChart(view, days)
        : ui.text(pending ? "Loading daily totals…" : "Some daily totals are unavailable. Refresh to retry.", CAPTION),
      complete && selected?.usage
        ? compactRow("daily-hover", selected.date, dailyValue(selected.usage))
        : null,
      (complete || hasError) ? ui.collapsible({
        key: "daily-details",
        title: "Daily values",
        open: dailyDetailsOpen,
        size: "small",
        ghost: true,
        help: "Show the exact token count and cost for each day.",
        onToggle: view.Handler((event) => {
          dailyDetailsOpen = event?.open ?? !dailyDetailsOpen
          changed.Fire()
        }),
      }, dailyDetailsOpen ? days.slice().reverse().map((day) => compactRow(`day-${day.date}`, day.date, day.usage
        ? dailyValue(day.usage)
        : day.error ? "Unavailable" : "Loading…")) : []) : null,
    ])
  }

  // ── Stats tab (reconciled totals + collapsible inactive providers) ────────
  function renderStatsTab(view, statsRes, statsData, days, providers, integrations, providerLoaded, isDark) {
    if (!statsData && statsRes?.error) {
      return emptyCard("stats-err", "Could not load stats", sanitizeError(statsRes.error, "Stats unavailable"))
    }
    if (!statsData) {
      return emptyCard("stats-empty", "Usage stats", "Loading usage stats...")
    }
    const nameMap = buildProviderNameMap(providers)
    const totals = withTotal(readUsage(statsData))
    if (totals.total === 0 && (statsData.sessions || 0) === 0) {
      return emptyCard("stats-zero", "No usage in this range", "Choose another range to see more of your OpenCode history.")
    }
    const cacheHit = cacheHitPercent(totals)
    const connectedIds = new Set(filterActualProviders(providers, integrations).map((p) => p.id))
    const byProv = aggregateByProvider(statsData.models)
    const allModels = sortModels(statsData.models)
    const modelsByProv = new Map()
    for (const m of allModels) {
      const list = modelsByProv.get(m.providerID) || []
      list.push(m)
      modelsByProv.set(m.providerID, list)
    }

    const activeProvs = providerLoaded ? byProv.filter((p) => connectedIds.has(p.providerID)) : byProv
    const inactiveProvs = providerLoaded ? byProv.filter((p) => !connectedIds.has(p.providerID)) : []
    const inactiveTokens = inactiveProvs.reduce((acc, p) => acc + p.tokens, 0)
    const inactiveCost = inactiveProvs.reduce((acc, p) => acc + p.cost, 0)
    const inactiveShare = totals.total > 0 ? Math.round((inactiveTokens / totals.total) * 100) : 0

    function stepsWord(n) {
      return `${exact(n)} ${Number(n) === 1 ? "step" : "steps"}`
    }

    function renderProviderCard(p, muted) {
      const displayName = prettyProviderName(p.providerID, nameMap)
      const kind = guessProviderKind(`${p.providerID} ${displayName}`)
      const tone = providerTone(kind, isDark)
      const share = totals.total > 0 ? clamp((p.tokens / totals.total) * 100, 0, 100) : 0
      const pModels = modelsByProv.get(p.providerID) || []
      const maxM = pModels.reduce((acc, m) => Math.max(acc, m.tokens), 0)
      const isOpen = expandedProviders.has(p.providerID)
      const providerCacheHit = cacheHitPercent(p)
      const metaLine = [
        `${pModels.length} ${pModels.length === 1 ? "model" : "models"}`,
        stepsWord(p.steps),
        providerCacheHit ? `${providerCacheHit} cached` : null,
      ].filter(Boolean).join(" \u00b7 ")

      return cardCol(
        `sp-${p.providerID}`,
        [
          ui.col(
            {
              w: "full",
              gap: 6,
              cursor: "pointer",
              focusable: true,
              help: isOpen ? "Hide this provider’s models." : "Show usage by model for this provider.",
              onPress: view.Handler(() => {
                toggleProviderExpanded(p.providerID)
              }),
            },
            [
              ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
                ui.row({ gap: 7, align: "center", grow: 1, minW: 0 }, [
                  ui.icon(PROVIDER_ICON, { size: 15, color: muted ? "text-muted" : tone.accent, shrink: false }),
                  ui.text(displayName, { size: 12, weight: "semibold", color: muted ? "text-base" : "text-strong", truncate: true }),
                  ui.text(`${Math.round(share)}%`, { size: 10, color: "text-faint", tabular: true, noWrap: true }),
                ]),
                ui.row({ gap: 6, align: "center", shrink: false }, [
                  p.cost > 0 || !getHideZeroCost()
                    ? ui.text(money(p.cost), { size: 11, color: "text-muted", tabular: true, noWrap: true })
                    : null,
                  ui.text(exact(p.tokens), { size: 12, weight: "semibold", color: muted ? "text-base" : "text-strong", tabular: true, noWrap: true }),
                  ui.text(isOpen ? "\u25be" : "\u25b8", { size: 11, color: "text-muted", noWrap: true }),
                ]),
              ]),
              ui.text(metaLine, CAPTION),
              ui.box({ w: "full", h: 5, radius: 3, fill: "bg-base", clip: 3 }, [
                ui.row({ w: "full", h: "full", gap: 0, pin: { left: 0, top: 0, right: 0, bottom: 0 } }, [
                  share > 0 ? ui.box({ h: "full", grow: share, fill: muted ? "text-muted" : tone.accent }) : null,
                  share < 100 ? ui.box({ h: "full", grow: 100 - share }) : null,
                ]),
              ]),
            ],
          ),
          isOpen && pModels.length > 0
            ? ui.col({ w: "full", gap: 8, pt: 4 }, [
                ui.divider(),
                ...pModels.map((m) => {
                  const mShare = maxM > 0 ? clamp((m.tokens / maxM) * 100, 0, 100) : 0
                  return ui.col({ key: `sm-${m.rowKey}`, w: "full", gap: 4 }, [
                    ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
                      ui.col({ gap: 1, grow: 1, minW: 0 }, [
                        ui.text(m.modelID, { size: 11, weight: "semibold", color: "text-base", truncate: true }),
                        ui.text(m.cacheHit ? `${stepsWord(m.steps)} \u00b7 ${m.cacheHit} cached` : stepsWord(m.steps), CAPTION),
                      ]),
                      ui.col({ gap: 1, align: "end", shrink: false }, [
                        ui.text(exact(m.tokens), { size: 11, weight: "semibold", color: "text-strong", tabular: true, noWrap: true }),
                        m.cost > 0 || !getHideZeroCost()
                          ? ui.text(money(m.cost), { size: 10, color: "text-muted", tabular: true, noWrap: true })
                          : null,
                      ]),
                    ]),
                    ui.box({ w: "full", h: 3, radius: 2, fill: "bg-base", clip: 2 }, [
                      ui.row({ w: "full", h: "full", gap: 0, pin: { left: 0, top: 0, right: 0, bottom: 0 } }, [
                        mShare > 0 ? ui.box({ h: "full", grow: mShare, fill: tone.fill }) : null,
                        mShare < 100 ? ui.box({ h: "full", grow: 100 - mShare }) : null,
                      ]),
                    ]),
                  ])
                }),
              ])
            : null,
        ],
        { px: 12, py: 10, gap: 6 },
      )
    }

    const sinceLabel = statsRange.id === "all" && statsData.range?.from ? formatSinceDate(statsData.range.from) : null
    const sourceLine = sinceLabel
      ? `OpenCode sessions \u00b7 since ${sinceLabel}`
      : "OpenCode sessions \u00b7 selected range"
    const sourceTip = "Usage recorded by this OpenCode server. External chats are excluded."

    return ui.col({ key: "tab-stats", w: "full", gap: 14 }, [
      ui.row({ key: "stats-source-line", w: "full", align: "center", help: sourceTip }, [
        ui.text(statsRes?.error ? "OpenCode sessions · last successful reading" : sourceLine,
          { size: 11, color: "text-faint", truncate: true }),
      ]),
      heroStatPair(
        "stats-hero",
        "Total tokens",
        "tokens",
        exact(totals.total),
        `${exact(statsData.sessions)} sessions \u00b7 ${compact(statsData.steps)} steps`,
        "Total cost",
        "cost",
        statsData.cost > 0 || !getHideZeroCost() ? money(statsData.cost) : "\u2014",
        `${statsData.activeDays || 0}d active \u00b7 ${statsData.streak || 0}d streak`,
      ),
      days.length ? renderDailyStats(view, days) : null,
      cacheHit
        ? cardCol("stats-cache-hit", [
            compactRow("stats-cache-hit-rate", "Prompt cache hit rate", cacheHit),
          ], { px: 12, py: 8, help: CACHE_HIT_HELP })
        : null,
      activeProvs.length > 0
        ? ui.col({ key: "stats-prov-sec", w: "full", gap: 6 }, [
            sectionHeader("hdr-stats-prov", "Providers", "tokens", null),
            ui.col({ w: "full", gap: 8 }, activeProvs.map((p) => renderProviderCard(p, false))),
          ])
        : null,
      inactiveProvs.length > 0
        ? cardCol(
            "stats-inactive-wrap",
            [
              ui.col(
                {
                  key: "stats-inactive-hdr",
                  w: "full",
                  gap: 4,
                  px: 4,
                  py: 4,
                  radius: 6,
                  hover: "surface-2",
                  cursor: "pointer",
                  focusable: true,
                  help: inactiveProvidersOpen ? "Hide inactive providers." : "Show historical usage from inactive providers.",
                  onPress: view.Handler(() => {
                    setInactiveProvidersOpen(!inactiveProvidersOpen)
                  }),
                },
                [
                  ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
                    ui.row({ gap: 6, align: "center", grow: 1, minW: 0 }, [
                      ui.text("Inactive providers", { size: 12, weight: "semibold", color: "text-base", truncate: true }),
                      ui.badge({ text: `${inactiveProvs.length}`, variant: "subtle" }),
                    ]),
                    ui.text(inactiveProvidersOpen ? "\u25be" : "\u25b8", {
                      size: 12,
                      color: "text-muted",
                      noWrap: true,
                      shrink: false,
                    }),
                  ]),
                  !inactiveProvidersOpen
                    ? ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
                        ui.text(`${inactiveShare}% of tokens in range`, CAPTION),
                        ui.row({ gap: 8, align: "center", shrink: false }, [
                          inactiveCost > 0
                            ? ui.text(money(inactiveCost), { size: 10, color: "text-muted", tabular: true, noWrap: true })
                            : null,
                          ui.text(exact(inactiveTokens), { size: 11, color: "text-weak", tabular: true, noWrap: true }),
                        ]),
                      ])
                    : null,
                ],
              ),
              inactiveProvidersOpen
                ? ui.col({ w: "full", gap: 8, pt: 6 }, [
                    ui.divider({ key: "inactive-div" }),
                    ...inactiveProvs.map((p) => renderProviderCard(p, true)),
                  ])
                : null,
            ],
            { px: 8, py: 6, gap: 4 },
          )
        : null,
    ])
  }

  // ── Contributions ─────────────────────────────────────────────────────────
  const canShowTurnDetails = Boolean(Dialog?.Open && typeof ctx.AddDialog === "function")
  if (canShowTurnDetails) {
    ctx.AddDialog({
      id: TURN_DETAILS_DIALOG,
      title: "Reply usage",
      size: "normal",
      onDismiss: () => {
        openTurnDetails = null
      },
      render: (view, props) => {
        turnDetailsChanged.Version()
        const { rows = [], note, anchor } = props.data || {}
        const live = openTurnDetails
        const base = live ? live.base : null
        const stream = base && !base.completed && base.sessionId ? liveStream.get(base.sessionId) : null
        const snapshot = base ? turnUsageDetails(base, stream, getHideZeroCost()) : null
        const displayedRows = snapshot ? snapshot.rows : rows
        const displayedNote = snapshot ? snapshot.note : note
        return ui.frame({ direction: "col", w: "full", px: 16, py: 14, gap: 8, focusReturn: anchor }, [
          ...detailRows(displayedRows),
          displayedNote ? ui.text(displayedNote, { ...CAPTION, wrap: true }) : null,
          ui.row({ w: "full", justify: "end", pt: 6 }, [
            ui.button({
              text: "Close",
              help: "Return to the reply.",
              onPress: view.Handler(() => {
                openTurnDetails = null
                Dialog.Close()
              }),
            }),
          ]),
        ])
      },
    })
  }

  if (typeof ctx.AddDialog === "function" && metaNameEditor && metaSubEditor) {
    ctx.AddDialog({
      id: EDIT_PROVIDER_DIALOG,
      title: "Edit provider",
      size: "normal",
      render: (view) => {
        const target = editingProvider || { key: "", defaultName: "Provider", autoBadge: "" }
        const ver = `${target.key}:${metaNameEditor.Version()}:${metaSubEditor.Version()}`
        return view.Memo("edit-provider-dialog", ver, () =>
          ui.col({ w: "full", px: 16, py: 14, gap: 12 }, [
            ui.col({ w: "full", gap: 4 }, [
              ui.text("Display name", { size: 12, weight: "semibold", color: "text-base" }),
              ui.field({
                key: "meta-name-field",
                editor: metaNameEditor,
                placeholder: `Auto (${target.defaultName})`,
                size: "normal",
              }),
              ui.text("Leave blank to use default name.", CAPTION),
            ]),
            ui.col({ w: "full", gap: 4 }, [
              ui.text("Subscription / badge", { size: 12, weight: "semibold", color: "text-base" }),
              ui.field({
                key: "meta-sub-field",
                editor: metaSubEditor,
                placeholder: target.autoBadge ? `Auto (${target.autoBadge})` : "Pro, Ultra, Plus, API...",
                size: "normal",
              }),
              ui.text(
                target.autoBadge
                  ? `Leave blank to use auto-detected "${target.autoBadge}".`
                  : "Leave blank to hide badge.",
                CAPTION,
              ),
            ]),
            ui.row({ w: "full", justify: "end", align: "center", gap: 8, pt: 4 }, [
              ui.button({
                text: "Cancel",
                help: "Close without changing the provider label.",
                size: "normal",
                variant: "ghost-muted",
                onPress: view.Handler(() => {
                  if (Dialog && typeof Dialog.Close === "function") Dialog.Close()
                }),
              }),
              ui.button({
                text: "Save",
                help: "Apply the label and badge in Token Tracker.",
                size: "normal",
                variant: "primary",
                onPress: view.Handler(() => {
                  if (target.key) {
                    setProviderMeta(target.key, metaNameEditor.Text(), metaSubEditor.Text())
                  }
                  if (Dialog && typeof Dialog.Close === "function") Dialog.Close()
                }),
              }),
            ]),
          ]),
        )
      },
    })
  }

  if (typeof ctx.AddDialog === "function" && customUrlEditor && customTokenEditor) {
    ctx.AddDialog({
      id: CUSTOM_SOURCE_DIALOG,
      title: "HTTP quota source",
      size: "normal",
      onDismiss: dismissCustomQuotaDialog,
      render: (view) => {
        const ver = `${customUrlEditor.Version()}:${customTokenEditor.Version()}`
        return view.Memo("edit-custom-quota-dialog", ver, () =>
          ui.col({ w: "full", px: 16, py: 14, gap: 12 }, [
            ui.col({ w: "full", gap: 4 }, [
              ui.text("Endpoint URL", { size: 12, weight: "semibold", color: "text-base" }),
              ui.field({
                key: "custom-url-field",
                editor: customUrlEditor,
                placeholder: "https://example.com/usage",
                size: "normal",
              }),
              ui.text("Enter a final HTTPS URL that returns T3 Code v1 quota JSON. HTTP is allowed only for localhost without a token.", CAPTION),
            ]),
            ui.col({ w: "full", gap: 4 }, [
              ui.text("Bearer token (optional)", { size: 12, weight: "semibold", color: "text-base" }),
              ui.field({
                key: "custom-token-field",
                editor: customTokenEditor,
                placeholder: "Leave blank to keep for the same origin",
                size: "normal",
                secure: true,
              }),
              ui.text("Stored with the URL in secure storage. Changing the origin clears the previous token.", CAPTION),
            ]),
            ui.row({ w: "full", justify: "end", align: "center", gap: 8, pt: 4 }, [
              ui.button({
                text: "Cancel",
                help: "Close without changing the quota source.",
                size: "normal",
                variant: "ghost-muted",
                onPress: view.Handler(() => {
                  dismissCustomQuotaDialog()
                  if (Dialog && typeof Dialog.Close === "function") Dialog.Close()
                }),
              }),
              ui.button({
                text: "Save",
                help: "Save the endpoint and check its quota data.",
                size: "normal",
                variant: "primary",
                onPress: view.Handler(async () => {
                  const sequence = customDialogSequence
                  const pending = saveCustomQuota(customUrlEditor.Text(), customTokenEditor.Text(), customDialogRevision, sequence)
                  customTokenEditor.SetText("")
                  if (await pending && sequence === customDialogSequence && Dialog && typeof Dialog.Close === "function") {
                    dismissCustomQuotaDialog()
                    Dialog.Close()
                  }
                }),
              }),
            ]),
          ]),
        )
      },
    })
  }

  ctx.AddCommand({
    id: "toggle",
    title: "Toggle Token Tracker",
    section: "session",
    keywords: "tokens usage cost limits quota balance deepseek agy codex chatgpt",
    requiresSession: true,
    run: () => {
      Layout.TogglePanel(PANEL_ID)
    },
  })

  ctx.AddPanel({
    id: PANEL_ID,
    title: "Token Tracker",
    description: "Live token usage, context window, provider limits, and balances.",
    width: 390,
    order: 60,
    render: (view, props) => {
      ensureExternalLoaded()
      if (refreshDeferred) {
        refreshDeferred = false
        Promise.resolve().then(() => refreshAll(false)).catch(() => {})
      }

      const sessionID = props && props.sessionId ? props.sessionId : ""
      lastKnownSessionID = sessionID
      const panelWidth = props && typeof props.width === "number" ? props.width : 390
      const stacked = panelWidth <= 320
      const showRefreshAge = panelWidth >= 355
      const activeTab = getActiveTab()
      const now = Date.now()
      if (activeTab === "limits" || activeTab === "stats") {
        clockChanged.Version()
        schedulePanelClock(sessionID)
      }
      const refreshAgeText = formatRefreshAge(external.lastUpdatedAt, now)
      const serverKey = Servers?.Current() || "local"
      const period = statsPeriod(statsRange, now)
      const ctxExpanded = getCtxExpanded()
      const isDark = isDarkTheme()
      const curTheme = themeKey()
      const streamTick = activeTab === "session" ? streamChanged.Version() : 0
      const stPanel = activeTab === "session" && sessionID ? liveStream.get(sessionID) : null
      const panelEst = stPanel && stPanel.active ? `${stPanel.textChars}:${stPanel.reasoningChars}` : "0:0"

      const sessionRes = sessionID ? Server.Resource(`/api/session/${Server.EncodeUri(sessionID)}`, resourceVersion) : null
      const contextVersion = contextVersions.get(sessionID) ?? 0
      const contextRes = activeTab === "session" && sessionID
        ? Server.Resource(`/api/experimental/session/${Server.EncodeUri(sessionID)}/context/usage?topItems=1&includeText=false`, `${resourceVersion}:${contextVersion}`)
        : null
      const limitsRes = activeTab === "limits" ? Server.Resource("/api/experimental/usage/limits", limitsVersion) : null
      const providerRes = Server.Resource("/api/provider", resourceVersion)
      const integrationRes = Server.Resource("/api/integration", resourceVersion)
      const statsRes = activeTab === "stats"
        ? Server.Resource(period.path, statsVersion)
        : activeTab === "limits" ? Server.Resource(STATS_PATH, statsVersion) : null

      const usage = usageFor(sessionID, sessionRes)
      const contextData = contextRes?.json?.data
      const openCode = activeTab === "limits" ? readOpenCodeLimits(limitsRes, serverKey, now) : null
      const providerLoaded = Boolean(providerRes && providerRes.json && Array.isArray(providerRes.json.data))
      const providers = providerLoaded ? providerRes.json.data : []
      const integrations = integrationRes && integrationRes.json && Array.isArray(integrationRes.json.data) ? integrationRes.json.data : []
      const statsData = statsRes && statsRes.json && statsRes.json.data ? statsRes.json.data : null
      const selectedStats = statsRes?.status === "ready" && !statsRes.error ? statsData : null
      let displayedStats = null
      let days = []
      if (activeTab === "stats") {
        const key = `${serverKey}\u0000${period.path}\u0000${period.today}`
        const previous = statsHistory.get(key)
        // Keep the last complete chart on screen while the new day buckets load.
        displayedStats = selectedStats || previous?.data || statsData
        const daily = readDailyStats(period, displayedStats)
        const complete = daily.length > 0 && daily.every((day) => day.usage)
        days = complete ? daily : previous?.days || daily
        if (selectedStats) setBounded(statsHistory, key, {
          data: selectedStats,
          days: complete ? daily : previous?.days,
        }, 12)
      }
      let recentContext = null
      if (contextRes && sessionID) {
        const timeline = Timeline?.Turns(sessionID) || []
        const key = `${serverKey}\u0000${sessionID}`
        recentContext = contextHistory.get(key)
        const revision = `${resourceVersion}:${contextVersion}:${contextRes?.generation}`
        if (contextRes.status === "ready" && contextData?.window && recentContext?.revision !== revision) {
          recentContext = {
            revision,
            data: {
              window: contextData.window,
              estimatedTotal: contextData.estimatedTotal,
              buckets: (contextData.buckets || []).map(({ id, tokens, count }) => ({ id, tokens, count })),
            },
            steps: contextData.steps,
            reading: observeCompaction(recentContext?.reading, contextData),
          }
          setBounded(contextHistory, key, recentContext, MAX_CACHED_SESSIONS)
        }
        if (recentContext) recentContext = {
          revision: recentContext.revision,
          data: recentContext.data,
          reading: recentContext.reading,
          turns: contextTurns(recentContext.steps, timeline),
        }
      }

      const localTokenUsage = {}
      const deepseekLocalUsage = activeTab === "limits"
        ? localProviderUsage({ json: { data: statsData } }, QUOTA_TOKEN_PROVIDERS.deepseek)
        : null
      if (activeTab === "limits") {
        const cachedWindows = new Map()
        const readWindow = (path, version) => {
          if (!cachedWindows.has(path)) cachedWindows.set(path, Server.Resource(path, version))
          return cachedWindows.get(path)
        }
        for (const job of collectQuotaWindows(openCode, external.codex, external.agy, now, external.custom)) {
          const path = `${STATS_PATH}&from=${job.from}`
          const current = readWindow(path, statsVersion)
          const atReading = job.asOf == null ? null : readWindow(`${path}&to=${job.asOf}`, resourceVersion)
          localTokenUsage[job.key] = {
            current: current?.error ? null : localTokensByProviderIds(current, job.providerIds, job.modelFilter),
            atReading: atReading?.status === "ready" && !atReading.error
              ? localTokensByProviderIds(atReading, job.providerIds, job.modelFilter) : null,
            asOf: job.asOf,
          }
        }
      }

      const refreshing = isAnyExternalLoading()
        || [limitsRes, statsRes, contextRes].some((resource) => resource?.status === "loading")
      const version = [
        serverKey,
        sessionID,
        stacked ? 1 : 0,
        showRefreshAge ? 1 : 0,
        curTheme,
        activeTab,
        ctxExpanded ? 1 : 0,
        getShowHeaderPill() ? 1 : 0,
        getShowFooter() ? 1 : 0,
        getHideZeroCost() ? 1 : 0,
        getShowTokenEstimates() ? 1 : 0,
        refreshAgeText || "",
        refreshing ? 1 : 0,
        getNumberSep(),
        getRefreshMin(),
        getPlanLabelsRaw(),
        changed.Version(),
        expandedProvidersVersion,
        streamTick,
        panelEst,
        external.version,
        activeTab === "limits" ? Math.floor(now / 10000) : 0,
        activeTab === "stats" ? `${statsRange.id}:${period.today}:${statsMetric}:${chartHover}:${dailyDetailsOpen}:${csvBusy}:${lastCsv}` : "",
        JSON.stringify(days),
        JSON.stringify(recentContext),
        resourceVersion,
        sessionRes ? sessionRes.generation : 0,
        contextRes ? contextRes.generation : 0,
        contextRes && contextRes.error ? contextRes.error : "",
        limitsRes ? limitsRes.generation : 0,
        limitsRes && limitsRes.error ? limitsRes.error : "",
        providerRes ? providerRes.generation : 0,
        integrationRes ? integrationRes.generation : 0,
        statsRes ? statsRes.generation : 0,
        statsRes?.status || "",
        statsRes && statsRes.error ? statsRes.error : "",
        JSON.stringify(localTokenUsage),
        activeTab === "limits" ? JSON.stringify(quotaTokenStore?.Get() ?? quotaTokenFallback) : "",
        deepseekLocalUsage ? `ds=${deepseekLocalUsage.pricedUncachedTokens}:${deepseekLocalUsage.pricedTokens}:${deepseekLocalUsage.pricedCost}` : "",
        usage ? `${usage.input}:${usage.output}:${usage.reasoning}:${usage.cacheRead}:${usage.cacheWrite}:${usage.cost}` : "",
      ].join(":")

      return view.Memo("token-tracker-panel", version, () => {
        const body = []
        if (activeTab === "limits") {
          if (limitsRes?.error && !openCode.data) {
            body.push(emptyCard("limits-err", "Could not load OpenCode limits", sanitizeError(limitsRes.error, "Limits endpoint unavailable")))
          }

          const actual = filterActualProviders(providers, integrations)
          const hasDeepSeek = actual.some((p) => String(p.id).toLowerCase().includes("deepseek"))

          const ocSection = renderOpenCodeSection(openCode, isDark, stacked, localTokenUsage, serverKey, now)
          if (ocSection) body.push(ocSection)

          const codexSection = renderCodexSection(isDark, stacked, now, localTokenUsage, serverKey)
          if (codexSection) body.push(codexSection)

          const agySection = renderAgySection(isDark, stacked, localTokenUsage, now, actual.some((p) => QUOTA_TOKEN_PROVIDERS.agy.includes(p.id)), serverKey)
          if (agySection) body.push(agySection)

          const dsSection = renderDeepSeekSection(view, isDark, hasDeepSeek, deepseekLocalUsage, now)
          if (dsSection) body.push(dsSection)

          const customSections = renderCustomSections(isDark, stacked, localTokenUsage, now, serverKey)
          if (customSections.length > 0) body.push(...customSections)

          if (body.length === 0) {
            body.push(
              cardCol(
                "no-limits",
                [
                  ui.text("No limit sources active", { size: 12, weight: "semibold", color: "text-strong" }),
                  ui.text(
                    "Session tokens and local stats work automatically. Limits appear when OpenCode Go, Codex, Antigravity, DeepSeek, or a custom HTTP source is available.",
                    CAPTION,
                  ),
                  ui.row({ gap: 6, wrap: true, pt: 2 }, [
                    ui.button({
                      text: "View session",
                      help: "Open the session’s token and context breakdown.",
                      size: "small",
                      variant: "outline",
                      onPress: view.Handler(() => {
                        setActiveTab("session")
                      }),
                    }),
                    ui.button({
                      text: "Set up a source",
                      help: "Open Options to connect a quota source or wallet.",
                      size: "small",
                      variant: "ghost-muted",
                      onPress: view.Handler(() => {
                        setActiveTab("options")
                      }),
                    }),
                  ]),
                ],
                { px: 12, py: 12, gap: 8 },
              ),
            )
          }
        } else if (activeTab === "session") {
          body.push(renderSessionTab(view, usage, contextRes, recentContext?.data || contextData, recentContext, sessionID, isDark, stacked))
        } else if (activeTab === "stats") {
          body.push(renderStatsControls(view, selectedStats), renderStatsTab(view, statsRes, displayedStats, days, providers, integrations, providerLoaded, isDark))
        } else {
          body.push(renderOptionsTab(view, isDark))
        }

        const refreshHelp = refreshing
          ? "Refreshing..."
          : external.lastUpdatedAt
            ? `Refresh limits and usage · last checked ${formatAge(external.lastUpdatedAt).toLowerCase()}`
            : "Check provider limits and reload usage totals."

        return ui.col({ w: "full", h: "full", scrollY: true }, [
          ui.col({ w: "full", px: 14, py: 12, gap: 14 }, [
            ui.row({ w: "full", justify: "between", align: "center", gap: 6, wrap: true }, [
              ui.tabs({
                value: activeTab,
                variant: "pill",
                size: "small",
                items: [
                  { id: "limits", label: "Limits" },
                  { id: "session", label: "Session" },
                  { id: "stats", label: "Stats" },
                  { id: "options", label: "Options" },
                ],
                onChange: view.Handler((event) => {
                  const next = typeof event === "string" ? event : event && event.value
                  if (next) setActiveTab(next)
                }),
              }),
              ui.row({ align: "center", gap: 4, shrink: false }, [
                showRefreshAge && refreshAgeText ? ui.box({ help: "Time since the last provider check. See Limits for each source’s freshness." }, [
                  ui.badge({ text: refreshAgeText, variant: "subtle" }),
                ]) : null,
                ui.box({
                  key: "refresh-usage",
                  w: 32,
                  h: 24,
                  radius: 5,
                  align: "center",
                  justify: "center",
                  hover: "surface-2",
                  cursor: "pointer",
                  role: "button",
                  focusable: true,
                  label: refreshing ? "Reloading usage and limits" : "Refresh usage and limits",
                  help: refreshHelp,
                  onPress: view.Handler(() => {
                    if (!refreshing) refreshAll(true)
                  }),
                }, [ui.icon("refresh", { key: "refresh-icon", size: 14, color: "text-base", spin: refreshing })]),
              ]),
            ]),
            ui.col({ w: "full", gap: activeTab === "limits" ? 16 : 14 }, body.filter(Boolean)),
          ]),
        ])
      })
    },
  })

  ctx.AddSlot({
    id: "usage",
    at: "session.header",
    order: 100,
    render: (view, props) => {
      streamChanged.Version()
      if (!getShowHeaderPill()) return null

      const sessionID = props.sessionId
      if (!sessionID) return null

      const path = `/api/session/${Server.EncodeUri(sessionID)}`
      const resource = Server.Resource(path, resourceVersion)
      const usage = usageFor(sessionID, resource)
      if (!usage) return null

      const stHead = liveStream.get(sessionID)
      const estHead = stHead && stHead.active ? Math.ceil(stHead.textChars / 4) + Math.ceil(stHead.reasoningChars / 4) : 0
      const headTotal = usage.total + estHead
      const panelOpen = Layout.PanelState(PANEL_ID, sessionID) === "visible"
      const showCost = usage.cost > 0 || !getHideZeroCost()
      const label = showCost
        ? `${estHead > 0 ? "~" : ""}${compact(headTotal)} \u00b7 ${money(usage.cost)}`
        : `${estHead > 0 ? "~" : ""}${compact(headTotal)} total`
      const rows = [
        ["Tokens with cache", `${estHead > 0 ? "~" : ""}${exact(headTotal)}`],
        ["Reported cost", moneyExact(usage.cost)],
      ]
      const version = [
        sessionID,
        resource ? resource.generation : 0,
        panelOpen ? 1 : 0,
        headTotal,
        usage.cost,
        label,
        getNumberSep(),
      ].join(":")

      return view.Memo("token-usage-pill", version, () =>
        detailsTooltip("header-usage-hover", ui.pill({
          key: "token-usage-pill",
          text: label,
          pressed: panelOpen,
          onPress: view.Handler(() => {
            Layout.TogglePanel(PANEL_ID)
          }),
        }), "Session usage", rows, panelOpen ? "Press to close Token Tracker." : "Press to open Token Tracker."),
      )
    },
  })

  ctx.AddSlot({
    id: "turn-total",
    at: "session.message.footer",
    order: 100,
    render: (view, props) => {
      if (!props.completed) {
        streamChanged.Version()
      }
      if (!getShowFooter()) return null

      const base = turnUsageBase(props)
      const hideZero = getHideZeroCost()
      const stream = !base.completed && base.sessionId ? liveStream.get(base.sessionId) : null
      const details = turnUsageDetails(base, stream, hideZero)
      if (!details) return null

      const { cost, estOutput, estReasoning, streamingActive, isEstimated, cacheHit, displayLabel, totalLabel, rows, hoverRows, note } = details
      const detailsKey = turnDetailsKey(base.sessionId, base.messageId)
      const baseSig = [
        base.completed ? 1 : 0,
        base.input,
        base.output,
        base.reasoning,
        base.cacheRead,
        base.cacheWrite,
        base.cost,
        base.steps,
        hideZero ? 1 : 0,
        getNumberSep(),
      ].join(":")
      if (openTurnDetails && openTurnDetails.key === detailsKey && isTurnDetailsDialogOpen() && openTurnDetails.baseSig !== baseSig) {
        openTurnDetails = { ...openTurnDetails, base, baseSig }
        scheduleTurnDetailsRefresh()
      }

      const version = [
        props.messageId || "",
        base.input,
        base.output,
        base.reasoning,
        base.cacheRead,
        base.cacheWrite,
        estOutput,
        estReasoning,
        cost,
        base.steps,
        isEstimated ? 1 : 0,
        streamingActive ? 1 : 0,
        base.completed ? 1 : 0,
        hideZero ? 1 : 0,
        getNumberSep(),
      ].join(":")

      const anchor = `reply-usage-details-${props.messageId || "active"}`

      return view.Memo("turn-total", version, () =>
        ui.row({ key: "turn-total-row", w: "full", align: "center", gap: 4, wrap: true }, [
          ui.row({ align: "center", gap: 4, help: `${totalLabel} tokens${cacheHit ? ` · ${cacheHit} cached` : ""}` }, [
            ui.text("Tokens", {
              key: "turn-total-prefix",
              size: 11,
              color: "text-weaker",
              noWrap: true,
            }),
            ui.text(displayLabel, {
              key: "turn-total-value",
              size: 11,
              color: isEstimated || streamingActive ? "text-weak" : "text-weaker",
              tabular: true,
              noWrap: true,
              selectable: true,
            }),
            cacheHit
              ? ui.text(`\u00b7 ${cacheHit} cached`, {
                  key: "turn-total-cache-hit",
                  size: 11,
                  color: "text-weaker",
                  tabular: true,
                  noWrap: true,
                })
              : null,
            cost > 0 || !hideZero
              ? ui.text(`\u00b7 ${money(cost)}`, {
                  key: "turn-total-cost",
                  size: 11,
                  color: "text-weaker",
                  tabular: true,
                  noWrap: true,
                  truncate: true,
                  selectable: true,
                })
              : null,
          ]),
          canShowTurnDetails ? ui.row({ key: "turn-total-details", align: "center", gap: 0 }, [
            ui.text("\u00b7", {
              key: "turn-total-details-sep",
              size: 11,
              color: "text-weaker",
              noWrap: true,
            }),
            detailsTooltip("reply-usage-hover", ui.box({
              key: anchor,
              role: "button",
              label: "Details: reply usage",
              focusable: true,
              cursor: "pointer",
              center: true,
              px: 4,
              py: 1,
              radius: 4,
              hover: "surface-2",
              hoverGroup: true,
              onPress: view.Handler(() => {
                openTurnDetails = { key: detailsKey, base, baseSig }
                Dialog.Open(TURN_DETAILS_DIALOG, { anchor })
              }),
            }, [
              ui.text("Details", {
                key: "turn-total-details-label",
                size: 11,
                color: "text-weaker",
                hoverGroupColor: "text-base",
                noWrap: true,
              }),
            ]), "Reply usage", hoverRows, isEstimated ? "~ Live estimate" : "Press for the full breakdown."),
          ]) : null,
        ]),
      )
    },
  })
})

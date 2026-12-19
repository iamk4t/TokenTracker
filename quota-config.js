const DEEPSEEK_KEY_SECRET = "deepseek-api-key"
const CUSTOM_CONFIG_SECRET = "custom-quota-config"
const LEGACY_TOKEN_SECRET = "custom-quota-token"
const CREDENTIAL_WORKER = "token-tracker.quota-worker"

function isLoopbackHost(hostname) {
  const h = String(hostname || "").toLowerCase()
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]"
}

function validateQuotaUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim()
  if (!trimmed) return { ok: true, url: "", origin: "", display: "", isLoopback: false }
  if (trimmed.length > 2048) return { ok: false, error: "The endpoint URL is too long." }
  let parsed
  try { parsed = new URL(trimmed) } catch {
    return { ok: false, error: "Enter a valid URL starting with https://" }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URLs with embedded credentials are not allowed." }
  }
  const loopback = isLoopbackHost(parsed.hostname)
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
    return { ok: false, error: "Use https:// (plain http:// is allowed only for localhost)." }
  }
  for (const part of parsed.search.slice(1).split("&")) {
    let name
    try { name = decodeURIComponent(part.split("=")[0]) } catch {
      return { ok: false, error: "The endpoint URL contains an invalid query parameter." }
    }
    if (/(token|key|secret|auth|password|signature|session|credential)/i.test(name)) {
      return { ok: false, error: "Use the bearer token field instead of credentials in the URL." }
    }
  }
  return { ok: true, url: parsed.toString().split("#")[0], origin: parsed.origin, display: parsed.origin, isLoopback: loopback }
}

function validBearerToken(token) {
  return typeof token === "string" && token.length <= 2048 && /^[A-Za-z0-9._~+\/-]+=*$/.test(token)
}

function channel(Store, source) {
  return {
    state: Store.Memory(`${source}CredentialStatus`, { revision: 0, busy: false }),
    // Same-plugin, app-memory-only mailbox. The app clears it before doing any async work.
    request: Store.Memory(`${source}CredentialRequest`, null),
    results: Store.Memory(`${source}CredentialResults`, {}),
  }
}

function finishCredentialUpdate(handshake, revision, result, interrupted = false) {
  const results = { ...handshake.results.Get(), [revision]: result }
  const ids = Object.keys(results)
  if (ids.length > 16) delete results[ids[0]]
  handshake.state.Set({ revision, busy: false, interrupted })
  handshake.results.Set(results)
}

function customStore(Store) {
  return {
    legacyUrl: Store.Value("customQuotaUrl", ""),
    legacyOrigin: Store.Value("customQuotaOrigin", ""),
    hasConfig: Store.Value("customQuotaHasConfig", false),
  }
}

async function readCustomQuotaConfig(Secrets, store, forEditor = false) {
  const saved = Secrets?.Available() ? await Secrets.GetAsync(CUSTOM_CONFIG_SECRET) : null
  if (saved != null && saved !== "") {
    const config = JSON.parse(saved)
    if (typeof config?.url !== "string" || typeof config?.token !== "string") {
      throw new Error("Invalid saved quota source")
    }
    return config
  }
  if (store?.hasConfig.Get()) throw new Error("Saved quota source could not be read")
  // Legacy values may prefill the editor, but are never used to make a request.
  const legacyUrl = String(store?.legacyUrl.Get() || "")
  return { url: forEditor ? legacyUrl : "", token: "", legacy: Boolean(legacyUrl), needsToken: Boolean(store?.legacyOrigin.Get()) }
}

module.exports = {
  DEEPSEEK_KEY_SECRET, CUSTOM_CONFIG_SECRET, LEGACY_TOKEN_SECRET, CREDENTIAL_WORKER,
  validateQuotaUrl, validBearerToken, channel, finishCredentialUpdate, customStore, readCustomQuotaConfig,
}

const plugin = require("@opencode/plugin")
const {
  DEEPSEEK_KEY_SECRET, CUSTOM_CONFIG_SECRET, LEGACY_TOKEN_SECRET, CREDENTIAL_WORKER,
  validateQuotaUrl, validBearerToken, channel, finishCredentialUpdate, customStore, readCustomQuotaConfig,
} = require("./quota-config")

module.exports = plugin.defineApp((ctx) => {
  const Store = ctx.GetService("Store")
  const Secrets = ctx.GetService("Secrets")
  const Contracts = ctx.GetService("Contracts")
  const storage = customStore(Store)
  const deepSeek = channel(Store, "deepSeek")
  const customQuota = channel(Store, "customQuota")

  async function saveDeepSeek({ token }) {
    if (!Secrets.Available()) return { error: "Secure credential storage is unavailable." }
    if (token && !validBearerToken(token)) return { error: "Enter a valid DeepSeek API key." }
    const saved = token
      ? await Secrets.SetAsync(DEEPSEEK_KEY_SECRET, token)
      : await Secrets.DeleteAsync(DEEPSEEK_KEY_SECRET)
    return saved ? { ok: true } : { error: "Credential storage did not save the change." }
  }

  async function saveCustom({ url, token }) {
    const endpoint = validateQuotaUrl(url)
    if (!endpoint.ok) return { error: endpoint.error }
    if (!Secrets.Available()) {
      if (!endpoint.url && (storage.legacyUrl.Get() || storage.legacyOrigin.Get())) {
        storage.legacyUrl.Set("")
        storage.legacyOrigin.Set("")
        return { ok: true, note: "Legacy URL removed. Any old token could not be deleted because secure storage is unavailable." }
      }
      return { error: "Secure credential storage is unavailable." }
    }
    token = String(token || "").trim()
    if (!endpoint.url) token = ""
    else if (!token) {
      let saved
      try { saved = await readCustomQuotaConfig(Secrets, storage, true) } catch {
        return { error: "The existing source could not be read. Try again, or enter a new token to replace it." }
      }
      if (validateQuotaUrl(saved.url).origin === endpoint.origin) {
        if (saved.needsToken) return { error: "Re-enter the token, or remove this source and add it without one." }
        token = saved.token
      }
    }
    if (token && (!endpoint.url.startsWith("https://") || !validBearerToken(token))) {
      return { error: "Bearer tokens must be valid and require an HTTPS endpoint." }
    }
    const record = JSON.stringify({ url: endpoint.url, token })
    if (encodeURIComponent(record).replace(/%[a-f0-9]{2}/gi, "x").length > 2560) {
      return { error: "The URL and bearer token exceed the credential store's combined size limit." }
    }
    // Fail closed on missing/unreadable records after a save. Even an empty record retires legacy settings.
    const alreadySaved = storage.hasConfig.Get()
    storage.hasConfig.Set(true)
    if (!await Secrets.SetAsync(CUSTOM_CONFIG_SECRET, record)) {
      storage.hasConfig.Set(alreadySaved)
      return { error: "Credential storage did not save the change." }
    }
    try {
      const hadLegacyToken = Boolean(storage.legacyOrigin.Get()) || Boolean(await Secrets.GetAsync(LEGACY_TOKEN_SECRET))
      if (!await Secrets.DeleteAsync(LEGACY_TOKEN_SECRET) && hadLegacyToken) {
        return { ok: true, note: "Removal of the old credential could not be confirmed. It will not be used." }
      }
      storage.legacyUrl.Set("")
      storage.legacyOrigin.Set("")
    } catch {
      return { ok: true, note: "Removal of the old credential could not be confirmed. It will not be used." }
    }
    return { ok: true }
  }

  function recover(handshake) {
    const pending = handshake.state.Get()
    const queued = handshake.request.Get()
    handshake.request.Set(null)
    if (!pending.busy) return
    // A native write might still be settling when the app half was reloaded.
    const interrupted = !queued
    finishCredentialUpdate(handshake, pending.revision, {
      error: interrupted ? "A keychain operation was interrupted. Reopen Rune Desktop before editing this source." : "The quota editor was reloaded. Try again.",
    }, interrupted)
  }

  async function drain(handshake, save) {
    const next = handshake.request.Get()
    if (!next) return
    handshake.request.Set(null)
    const pending = handshake.state.Get()
    if (!pending.busy || pending.revision !== next.revision) return
    let result
    try {
      result = await save(next)
    } catch {
      result = { error: "The change could not be made in secure credential storage." }
    }
    finishCredentialUpdate(handshake, pending.revision, result)
  }

  recover(deepSeek)
  recover(customQuota)
  // The public wake function neither accepts nor returns credentials; requests live in this plugin's private Store.
  Contracts.Provide(CREDENTIAL_WORKER, {
    wake: () => {
      task.spawn(() => drain(deepSeek, saveDeepSeek))
      task.spawn(() => drain(customQuota, saveCustom))
      return true
    },
  })
})

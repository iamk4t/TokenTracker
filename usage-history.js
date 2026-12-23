const DAY_MS = 24 * 60 * 60 * 1000
const STATS_PATH = "/api/experimental/session/stats?tools=none"
const STATS_RANGES = [
  { id: "today", label: "Today", days: 1 },
  { id: "week", label: "7 days", days: 7 },
  { id: "month", label: "30 days", days: 30 },
  { id: "all", label: "All time", days: 0 },
]

function statsPeriod(range, now) {
  const today = Math.floor(now / DAY_MS) * DAY_MS
  const from = range.days ? today - (range.days - 1) * DAY_MS : null
  return {
    today,
    chartFrom: from ?? today - 29 * DAY_MS,
    path: from == null ? STATS_PATH : `${STATS_PATH}&from=${from}`,
  }
}

function chartTicks(max, isCost) {
  const rawStep = Math.max(isCost ? 0.01 : 1, max / 4)
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= rawStep) ?? 10) * magnitude
  const count = Math.max(1, Math.ceil(max / step))
  return Array.from({ length: count + 1 }, (_, index) => index * step)
}

function chartTickLabel(value, isCost) {
  const units = ["", "k", "mil", "bil", "tril", "quad", "quint"]
  const unit = value < 1000 ? 0 : Math.min(Math.floor(Math.log10(value) / 3), units.length - 1)
  const amount = Number((value / 1000 ** unit).toPrecision(6))
  return `${amount}${units[unit]}${isCost ? "$" : ""}`
}

function csvCell(value) {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : ""
  let text = String(value ?? "")
  // Spreadsheet apps can evaluate formulas even in quoted CSV cells.
  if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function usageCsv(stats, readUsage) {
  const header = [
    "scope", "range_from_utc", "range_to_utc_exclusive", "provider", "model", "variant",
    "steps", "total_tokens", "input_tokens", "output_tokens", "thinking_tokens",
    "cache_read_tokens", "cache_write_tokens", "reported_cost_usd",
  ]
  const date = (value) => Number.isFinite(value) ? new Date(value).toISOString() : ""
  const range = [date(stats.range?.from), date(stats.range?.to)]
  const row = (scope, model, entry) => {
    const u = readUsage(entry)
    return [
      scope, ...range, model?.providerID, model?.id ?? model?.modelID, model?.variant, entry.steps,
      u.total, u.input, u.output, u.reasoning, u.cacheRead, u.cacheWrite, u.cost,
    ]
  }
  const rows = [header, row("total", null, stats)]
  for (const entry of Array.isArray(stats.models) ? stats.models : []) {
    if (entry) rows.push(row("model", entry.model, entry))
  }
  return `${rows.map((entry) => entry.map(csvCell).join(",")).join("\r\n")}\r\n`
}

function quotaSamples(previous, reset, time, used) {
  if (!Number.isFinite(reset) || reset <= time || !Number.isFinite(time) || time <= 0
    || !Number.isFinite(used) || used < 0 || used > 100) return null
  const last = previous?.samples[previous.samples.length - 1]
  if (last && time <= last.time) return previous
  if (previous?.reset !== reset || !last || used < last.used) return { reset, samples: [{ time, used }] }
  return { reset, samples: [...previous.samples.slice(-15), { time, used }] }
}

function quotaForecast(window, now) {
  const samples = window?.samples
  if (!samples || samples.length < 3 || window.reset <= now) return null
  const first = samples[0]
  const last = samples[samples.length - 1]
  const elapsed = last.time - first.time
  const used = last.used - first.used
  if (elapsed < 120000 || used < 1 || last.used >= 100 || last.time > now) return null
  const eta = last.time + (100 - last.used) * elapsed / used
  return { eta, reset: window.reset }
}

function quotaTokenSample(previous, reset, time, percent, uncached) {
  if (!Number.isFinite(reset) || reset <= time || !Number.isFinite(time)
    || !Number.isFinite(percent) || percent < 0 || percent > 100
    || !Number.isFinite(uncached) || uncached < 0) return previous
  if (previous && time <= previous.time) return previous
  if (previous?.reset !== reset || percent < previous.percent || uncached < previous.uncached
    || (percent > previous.percent && uncached === previous.uncached)) {
    return {
      ...previous, reset, time, percent, uncached, startPercent: percent, startTokens: uncached,
    }
  }
  const points = percent - previous.startPercent
  const tokens = uncached - previous.startTokens
  // Don't recalibrate while the meter is unchanged, or infer a conversion from
  // quota movement that has no matching local usage.
  const updated = { ...previous, time, percent, uncached }
  if (percent > previous.percent && points >= 5) {
    return { ...updated, capacity: tokens * 100 / points, calibratedAt: time }
  }
  return updated
}

function quotaTokensRemaining(sample, percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null
  if (percent === 100) return 0
  if (!Number.isFinite(sample?.capacity) || sample.capacity <= 0) return null
  return sample.capacity * (100 - percent) / 100
}

function quotaTotalTokensEstimate(sample, percent, uncachedUsed, totalUsed) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null
  if (!Number.isFinite(sample?.capacity) || sample.capacity <= 0) return null
  if (!Number.isFinite(uncachedUsed) || uncachedUsed <= 0) return null
  if (!Number.isFinite(totalUsed) || totalUsed <= uncachedUsed) return null
  const capacity = sample.capacity * (totalUsed / uncachedUsed)
  if (!Number.isFinite(capacity) || capacity <= 0) return null
  return { capacity, remaining: capacity * (100 - percent) / 100 }
}

function contextTurns(steps, timeline) {
  const measured = Array.isArray(steps) ? steps.filter((step) =>
    Number.isFinite(step?.prompt) && step.prompt > 0 && Number.isFinite(step.delta)) : []
  const turns = []
  const groups = new Map()
  const stepIndex = new Map(measured.map((step, index) => [step.messageID, index]))
  const anchors = []
  let userIndex = 0
  for (const turn of timeline) {
    if (turn.role === "user") userIndex += 1
    if (turn.role !== "assistant" || !userIndex || !turn.completed) continue
    const start = stepIndex.get(turn.messageId)
    if (start != null) anchors.push({ start, size: turn.steps, index: userIndex })
  }
  for (let i = 0; i < anchors.length; i += 1) {
    const { start, size, index } = anchors[i]
    const end = anchors[i + 1]?.start ?? measured.length
    // Timeline names the first assistant message only. Group the remaining
    // steps when the two surfaces agree on the span, or show them individually.
    groups.set(start, index)
    if (end - start === size) {
      for (let step = start + 1; step < end; step += 1) groups.set(step, index)
    }
  }
  for (let i = 0; i < measured.length; i += 1) {
    const step = measured[i]
    const index = groups.get(i)
    const key = index ? `turn-${index}` : `step-${step.seq}`
    let turn = turns[turns.length - 1]
    // The host emits delta === prompt for the first measurement of each model.
    const baseline = step.delta === step.prompt
    if (turn?.key !== key) {
      turn = { key, label: index ? `Turn ${index}` : `Request ${step.seq}`, delta: 0 }
      turns.push(turn)
    }
    if (baseline) {
      turn.baseline = true
      turn.delta = 0
    } else {
      turn.delta += step.delta
    }
    turn.prompt = step.prompt
  }
  return turns.slice(-6).reverse()
}

function observeCompaction(previous, data) {
  const prompt = data?.window?.measured
  const count = data?.compactionCount
  const seq = data?.throughSeq
  const model = data?.window?.model
  if (!(prompt > 0) || !Number.isFinite(count) || !Number.isFinite(seq) || !model?.providerID || !model?.id) return previous
  const modelKey = `${model.providerID}/${model.id}/${model.variant ?? ""}`
  if (previous && seq <= previous.seq) return previous
  const sameModel = previous?.modelKey === modelKey
  const first = data.steps?.[0]
  const reclaimed = sameModel && count === previous.count + 1 && first?.seq > previous.seq
    && first.prompt > 0 && previous.prompt > first.prompt
    ? previous.prompt - first.prompt
    : sameModel && count === previous.count ? previous.reclaimed : null
  return { seq, count, modelKey, prompt, reclaimed }
}

module.exports = {
  DAY_MS, STATS_PATH, STATS_RANGES, statsPeriod, chartTicks, chartTickLabel,
  usageCsv, quotaSamples, quotaForecast, quotaTokenSample, quotaTokensRemaining, quotaTotalTokensEstimate, contextTurns, observeCompaction,
}

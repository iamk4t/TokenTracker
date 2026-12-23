const assert = require("node:assert/strict")
const { test } = require("node:test")
const {
  DAY_MS, STATS_RANGES, statsPeriod, chartTicks, chartTickLabel,
  usageCsv, quotaSamples, quotaForecast, quotaTokenSample, quotaTokensRemaining, quotaTotalTokensEstimate, contextTurns, observeCompaction,
} = require("../usage-history")

test("date filters use inclusive UTC midnights across a month and year boundary", () => {
  const now = Date.parse("2026-01-03T03:30:00Z")
  const [today, week, month, all] = STATS_RANGES.map((range) => statsPeriod(range, now))
  assert.equal(today.today, Date.parse("2026-01-03T00:00:00Z"))
  assert.equal(today.path, `/api/experimental/session/stats?tools=none&from=${today.today}`)
  assert.equal(week.chartFrom, Date.parse("2025-12-28T00:00:00Z"))
  assert.equal(month.chartFrom, today.today - 29 * DAY_MS)
  assert.equal(all.chartFrom, month.chartFrom)
  assert.equal(all.path, "/api/experimental/session/stats?tools=none")
})

test("daily chart ticks abbreviate large token and dollar values without losing cents", () => {
  assert.deepEqual(chartTicks(400_000_000, false).map((tick) => chartTickLabel(tick, false)),
    ["0", "100mil", "200mil", "300mil", "400mil"])
  assert.deepEqual(chartTicks(4000, true).map((tick) => chartTickLabel(tick, true)),
    ["0$", "1k$", "2k$", "3k$", "4k$"])
  assert.deepEqual(chartTicks(0.10, true).map((tick) => chartTickLabel(tick, true)),
    ["0$", "0.025$", "0.05$", "0.075$", "0.1$"])
  assert.equal(chartTickLabel(1_500, false), "1.5k")
  assert.equal(chartTickLabel(1_000_000, false), "1mil")
  assert.equal(chartTickLabel(1_000_000_000, false), "1bil")
  assert.equal(chartTickLabel(1_000_000_000_000, false), "1tril")
  assert.equal(chartTickLabel(54_000, true), "54k$")
  assert.deepEqual(chartTicks(0, false), [0, 1])
})

test("quota forecasts require distinct fresh samples within one reset window", () => {
  const start = 1000000
  const reset = start + 3600000
  const first = quotaSamples(null, reset, start, 20)
  assert.equal(quotaSamples(first, reset, start, 20), first)
  const second = quotaSamples(first, reset, start + 60000, 25)
  assert.equal(quotaForecast(second, start + 60000), null)
  const third = quotaSamples(second, reset, start + 120000, 30)
  assert.deepEqual(quotaForecast(third, start + 120000), { eta: start + 960000, reset })
  assert.equal(quotaSamples(third, reset, start + 50000, 17), third)
  assert.equal(quotaSamples(third, reset, start + 180000, 28).samples.length, 1)
  assert.equal(quotaSamples(third, reset + 3600000, start + 180000, 1).samples.length, 1)
  assert.equal(quotaForecast(third, reset), null)
  assert.equal(quotaSamples(third, reset, reset, 0), null)
})

test("CSV keeps host totals, model variants, numbers and a half-open range", () => {
  const stats = {
    range: { from: 0, to: DAY_MS },
    steps: 2,
    usage: { total: 25, input: 5, output: 10, reasoning: 1, cacheRead: 7, cacheWrite: 2, cost: 0.0123 },
    models: [{
      model: { providerID: " =SUM(A1)", id: 'my,"model"', variant: "high" },
      steps: 1,
      usage: { total: 20, input: 4, output: 10, reasoning: 1, cacheRead: 5, cacheWrite: 0, cost: 0.009 },
      text: "not exported",
    }],
  }
  const csv = usageCsv(stats, (row) => row.usage)
  const [, total, model, end] = csv.split("\r\n")
  assert.match(total, /"total","1970-01-01T00:00:00.000Z","1970-01-02T00:00:00.000Z","","","",2,25,5,10,1,7,2,0.0123$/)
  assert.match(model, /"' =SUM\(A1\)","my,""model""","high",1,20,4,10,1,5,0,0.009$/)
  assert.ok(!csv.includes("not exported"))
  assert.equal(end, "")
})

test("quota estimates retain the last calibrated capacity when readings lag or temporarily disagree", () => {
  const reset = 1_000
  const first = quotaTokenSample(null, reset, 100, 24, 200_000)
  assert.equal(quotaTokensRemaining(first, 24), null)
  const second = quotaTokenSample(first, reset, 200, 66, 900_000)
  assert.equal(Math.round(quotaTokensRemaining(second, 66)), 566_667)
  assert.equal(Math.round(quotaTokensRemaining(second, 67)), 550_000)
  const delayedMeter = quotaTokenSample(second, reset, 300, 66, 2_000_000)
  assert.equal(quotaTokensRemaining(delayedMeter, 66), quotaTokensRemaining(second, 66))
  assert.equal(quotaTokenSample(delayedMeter, reset, 250, 70, 5_000_000), delayedMeter)
  assert.equal(quotaTokenSample(delayedMeter, reset, 350, 67, undefined), delayedMeter)
  const externalUsage = quotaTokenSample(delayedMeter, reset, 400, 80, 2_000_000)
  assert.equal(externalUsage.calibratedAt, second.calibratedAt)
  assert.equal(Math.round(quotaTokensRemaining(externalUsage, 80)), 333_333)
  assert.equal(quotaTokensRemaining(externalUsage, 100), 0)
  const recovered = quotaTokenSample(externalUsage, reset, 500, 90, 2_100_000)
  assert.equal(quotaTokensRemaining(recovered, 90), 100_000)
})

test("quota total estimates scale uncached capacity by the current cache ratio", () => {
  const sample = { capacity: 1_000_000 }
  assert.deepEqual(quotaTotalTokensEstimate(sample, 60, 200_000, 800_000), {
    capacity: 4_000_000,
    remaining: 1_600_000,
  })
  assert.equal(quotaTotalTokensEstimate(sample, 60, 200_000, 200_000), null)
  assert.equal(quotaTotalTokensEstimate(sample, 60, 0, 800_000), null)
  assert.equal(quotaTotalTokensEstimate({ capacity: 0 }, 60, 200_000, 800_000), null)
  assert.equal(quotaTotalTokensEstimate(sample, 100, 200_000, 800_000).remaining, 0)
})

test("serialized quota calibration survives a reload and is refined after the next reset", () => {
  const first = quotaTokenSample(undefined, 1_000, 100, 10, 100_000)
  const calibrated = quotaTokenSample(first, 1_000, 200, 20, 200_000)
  const reloaded = JSON.parse(JSON.stringify(calibrated))
  const nextWindow = quotaTokenSample(reloaded, 2_000, 1_010, 1, 50)
  assert.equal(quotaTokensRemaining(nextWindow, 1), 990_000)
  const early = quotaTokenSample(nextWindow, 2_000, 1_100, 3, 10_050)
  assert.equal(early.calibratedAt, 200)
  assert.equal(quotaTokensRemaining(early, 3), 970_000)
  const refined = quotaTokenSample(early, 2_000, 1_200, 11, 150_050)
  assert.equal(refined.calibratedAt, 1_200)
  assert.equal(quotaTokensRemaining(refined, 11), 1_335_000)
})

test("context groups corroborated turn steps and resets the delta at a new baseline", () => {
  const steps = [
    { seq: 4, messageID: "a1", prompt: 100, delta: 100 },
    { seq: 5, messageID: "a2", prompt: 118, delta: 18 },
    { seq: 8, messageID: "a3", prompt: 70, delta: 70 },
    { seq: 9, messageID: "a4", prompt: 60, delta: -10 },
  ]
  const timeline = [
    { role: "user" },
    { role: "assistant", messageId: "a1", steps: 2, completed: true },
    { role: "user" },
    { role: "assistant", messageId: "a3", steps: 2, completed: true },
  ]
  const [latest, earlier] = contextTurns(steps, timeline)
  assert.deepEqual(latest, { key: "turn-2", label: "Turn 2", baseline: true, delta: -10, prompt: 60 })
  assert.equal(earlier.delta, 18)
  const ungrouped = contextTurns(steps, [])
  assert.equal(ungrouped.length, 4)
  assert.equal(ungrouped.find((row) => row.key === "step-5")?.label, "Request 5")
  assert.equal(contextTurns(steps, timeline.slice(0, 2)).some((row) => row.key === "step-5"), true)
})

test("compaction savings require an observed boundary and the same model", () => {
  const data = (seq, count, measured, first, id = "m") => ({
    throughSeq: seq, compactionCount: count, steps: [first],
    window: { measured, model: { providerID: "p", id } },
  })
  const before = observeCompaction(null, data(40, 1, 18000, { seq: 10, prompt: 200 }))
  const after = data(55, 2, 9000, { seq: 50, prompt: 7000 })
  assert.equal(observeCompaction(before, after).reclaimed, 11000)
  assert.equal(observeCompaction(null, after).reclaimed, null)
  assert.equal(observeCompaction(before, { ...after, compactionCount: 3 }).reclaimed, null)
  assert.equal(observeCompaction(before, data(55, 2, 9000, { seq: 50, prompt: 7000 }, "other")).reclaimed, null)
  assert.equal(observeCompaction(before, data(55, 2, 0, { seq: 50, prompt: 7000 })), before)
  assert.equal(observeCompaction(before, data(35, 2, 9000, { seq: 30, prompt: 7000 })), before)
})

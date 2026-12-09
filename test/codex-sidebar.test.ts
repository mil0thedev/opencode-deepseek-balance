import assert from "node:assert/strict"
import test from "node:test"
import type { Dialog, KeymapLayer } from "@opencode/plugin/tui/context"
import { testRender, useRenderer, type JSX } from "@opentui/solid"
import { createStore, produce } from "solid-js/store"
import type { CodexWindow } from "../src/codex.js"

process.env.DEEPSEEK_API_KEY = "sk-placeholder"
process.env.OPENCODE_AUTH_FILE = process.execPath + "-missing-auth.json"
process.env.TZ = "America/Lima"
const { start } = await import(new URL("../dist/tui.js", import.meta.url).href)

test("switches the sidebar by arrow, caches quota separately and isolates Codex failures", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-03T19:16:00Z") })
  const now = Date.now() / 1_000
  const hourlyWindow: CodexWindow = { label: "5h", remainingPercent: 70, resetsAt: now + 8_040 }
  const weeklyWindow: CodexWindow = { label: "Weekly", remainingPercent: 40, resetsAt: now + 277_200 }
  let quotaWindows: CodexWindow[] | undefined = [hourlyWindow, weeklyWindow]
  let multipleAccounts = false
  const originalFetch = globalThis.fetch
  let cleanup: (() => void) | undefined
  let render: (() => JSX.Element) | undefined
  const keymaps: KeymapLayer[] = []
  let reads = 0
  let aliasReads = 0
  let identityQuotaReads = 0
  let aliasQuotaIdentityAvailable = true
  let aliasStatus: "missing" | "ready" = "missing"
  let aliasInput = "Sidework"
  const aliasKey = "a".repeat(64)
  const [aliasState, setAliasState] = createStore({ aliases: {} as Record<string, string> })
  const alerts: string[] = []
  const pickerEmails: string[] = []
  const dialog = {
    alert: async ({ message }) => { alerts.push(message) },
    select: async ({ options }) => {
      pickerEmails.push(...options.map((option) => option.description ?? ""))
      return options[0]?.value
    },
    prompt: async () => aliasInput,
  } satisfies Partial<Dialog>
  const balance = { is_available: true, balance_infos: [{ currency: "USD", total_balance: "9.98" }] }
  globalThis.fetch = async () => Response.json(balance)
  try {
    const ui = await testRender(() => {
      cleanup = start({
        renderer: useRenderer(),
        theme: { text: {
          base: "#eeeeee", muted: "#999999",
          feedback: {
            error: { base: "#ff0000" }, warning: { base: "#ffff00" }, success: { base: "#00ff00" },
            info: { base: "#0000ff" },
          },
        } },
        storage: { store: (key: string) => key === "codex-aliases"
          ? [aliasState, async (update: (draft: typeof aliasState) => void) => setAliasState(produce(update))]
          : [{ cache: null }, async () => {}] },
        data: { on: () => () => {} },
        keymap: { layer: (factory: () => KeymapLayer) => { keymaps.push(factory()) } },
        ui: { dialog, slot: (claim: { render: () => JSX.Element }) => {
          render = claim.render
          return () => {}
        } },
      }, async (options: { identifyAccounts?: boolean } = {}) => {
        reads++
        if (options.identifyAccounts) identityQuotaReads++
        if (!quotaWindows) return { status: "unavailable" }
        const personal = { ...(options.identifyAccounts && aliasQuotaIdentityAvailable ? { id: aliasKey } : {}), label: "Personal", usage: { status: "ready" as const, windows: quotaWindows } }
        return { status: "ready", accounts: multipleAccounts ? [personal, {
          label: "Work", usage: { status: "ready", windows: [{ ...hourlyWindow, remainingPercent: 20 }] },
        }, { label: "Team", usage: { status: "unavailable" } }] : [personal] }
      }, async () => {
        aliasReads++
        return aliasStatus === "missing" ? { status: "missing" } : { status: "ready", accounts: [
          { id: aliasKey, label: "Personal", email: "personal@example.com" },
        ] }
      }, async () => ({ status: "missing" as const }))
      return render?.()
    }, { width: 32, height: 9, useMouse: true })
    try {
      const clickArrow = async (arrow = "›") => {
        const column = ui.captureCharFrame().split("\n")[0].indexOf(arrow)
        assert.ok(column >= 0, "the header has a switch arrow")
        await ui.mockMouse.click(column, 0)
      }

      await ui.waitForFrame((frame) => frame.includes("$9.98"))
      const deepSeekHeader = ui.captureCharFrame().split("\n")[0]
      assert.match(deepSeekHeader, /DeepSeek Usage/)
      assert.equal(reads, 0)
      const keymap = keymaps.find((layer) => layer.commands?.some((command) => command.bind === "alt+u"))
      const aliasKeymap = keymaps.find((layer) => layer.commands?.some((command) => command.slash?.name === "codex-alias"))
      assert.equal(aliasKeymap?.mode, "global")
      const aliasCommand = aliasKeymap?.commands?.find((command) => command.slash?.name === "codex-alias")
      assert.equal(aliasCommand?.palette, true)
      assert.equal(aliasCommand?.group, "Deepseek Usage")
      await aliasCommand?.run()
      assert.match(alerts[0] ?? "", /Install oc-codex-multi-auth/)
      assert.deepEqual(pickerEmails, [])
      await clickArrow()
      const quota = await ui.waitForFrame((frame) => frame.includes("70% left"))
      const lines = quota.split("\n")
      const codexHeader = lines[0]
      const hourly = lines.find((line) => line.startsWith("5 Hours")) ?? ""
      const weekly = lines.find((line) => line.startsWith("Weekly")) ?? ""
      await t.test("spells out the five-hour unit", () => {
        assert.match(hourly, /^5 Hours\s+/)
      })
      await t.test("uses compact square markers for both quota bars", () => {
        assert.match(hourly, /^5 Hours\s+▪▪▪▪▪▪▪▫▫▫\s+70% left/)
        assert.match(weekly, /^Weekly\s+▪▪▪▪▫▫▫▫▫▫\s+40% left/)
      })
      await t.test("combines both countdowns in one unlabeled Reset row below the bars", () => {
        assert.equal(lines.filter((line) => line.startsWith("Reset")).length, 1)
        assert.match(lines[3], /^Reset\s+2h 14m · 3d 5h/)
        const resetSpan = ui.captureSpans().lines[3].spans.find((span) => span.text.includes("Reset"))
        assert.deepEqual(resetSpan?.fg.toInts().slice(0, 3), [255, 255, 0])
      })
      await t.test("puts the arrow and aligned local reset times in the Next row", () => {
        assert.match(lines[4], /^→ Next\s+16:30\s+· Sun 19:16/)
        assert.equal(lines[4].indexOf("16:30"), lines[3].indexOf("2h 14m"))
        assert.equal(lines[4].indexOf("·"), lines[3].indexOf("·"))
      })
      await t.test("shows the Next arrow and label in green", () => {
        const next = ui.captureSpans().lines[4].spans.find((span) => span.text.includes("→ Next"))
        assert.deepEqual(next?.fg.toInts().slice(0, 3), [0, 255, 0])
      })
      await t.test("uses blue for both quota bars and percentages", () => {
        for (const row of [lines.indexOf(hourly), lines.indexOf(weekly)]) {
          const { spans } = ui.captureSpans().lines[row]
          assert.deepEqual(spans.find((span) => span.text.includes("▪"))?.fg.toInts().slice(0, 3), [0, 0, 255])
          assert.deepEqual(spans.find((span) => span.text.includes("% left"))?.fg.toInts().slice(0, 3), [0, 0, 255])
        }
      })
      await t.test("shows the same plugin version in both headers", () => {
        const version = deepSeekHeader.trim().split(/\s+/).at(-1)
        assert.match(version ?? "", /^\d+\.\d+\.\d+$/)
        assert.equal(codexHeader.trim(), `‹ Codex Usage › ${version}`)
      })
      await t.test("uses white for both arrows", () => {
        const header = ui.captureSpans().lines[0].spans
        for (const arrow of ["‹", "›"]) {
          assert.deepEqual(header.find((span) => span.text.includes(arrow))?.fg.toInts().slice(0, 3), [255, 255, 255])
        }
      })
      assert.doesNotMatch(quota, /Balance|\$9\.98/)
      await t.test("registers Alt+U to cycle between all views", async () => {
        const command = keymap?.commands?.find((candidate) => candidate.bind === "alt+u")
        assert.ok(command?.id)
        assert.ok(keymap?.bindings?.includes(command.id))
        await command.run()
        await ui.waitForFrame((frame) => frame.includes("OpenCode Usage"))
        await command.run()
        await ui.waitForFrame((frame) => frame.includes("$9.98"))
        await command.run()
        await ui.waitForFrame((frame) => frame.includes("70% left"))
      })
      const toDeepSeek = async () => {
        await clickArrow("‹")
        await ui.waitForFrame((frame) => frame.includes("OpenCode Usage"))
        await clickArrow("‹")
        await ui.waitForFrame((frame) => frame.includes("$9.98"))
      }
      await toDeepSeek()
      await clickArrow()
      await ui.waitForFrame((frame) => frame.includes("70% left"))
      assert.equal(reads, 1)
      const refreshWith = async (windows?: CodexWindow[]) => {
        await toDeepSeek()
        quotaWindows = windows
        t.mock.timers.setTime(Date.now() + 60_001)
        await clickArrow()
      }
      await t.test("preserves the empty slot when one reset is missing and hides both rows when neither exists", async () => {
        await refreshWith([{ ...hourlyWindow, remainingPercent: 65, resetsAt: undefined }, weeklyWindow])
        const partial = await ui.waitForFrame((frame) => frame.includes("65% left"))
        assert.match(partial, /^Reset\s+— · 3d 5h/m)
        assert.match(partial, /^→ Next\s+— · Sun 19:16/m)

        await refreshWith([{ ...hourlyWindow, remainingPercent: 60, resetsAt: undefined }])
        const noResets = await ui.waitForFrame((frame) => frame.includes("60% left"))
        assert.doesNotMatch(noResets, /Reset|→ Next/)
      })
      await refreshWith()
      const unavailable = await ui.waitForFrame((frame) => frame.includes("Quota unavailable"))
      assert.doesNotMatch(unavailable, /70% left/)
      await toDeepSeek()
      assert.equal(reads, 4)
      await t.test("uses the existing arrows and Alt+U to browse one account at a time", async () => {
        multipleAccounts = true
        quotaWindows = [hourlyWindow, weeklyWindow]
        t.mock.timers.setTime(Date.now() + 60_001)
        await clickArrow()
        const personal = await ui.waitForFrame((frame) => frame.includes("70% left"))
        assert.match(personal.split("\n")[0], /^‹ Codex Usage · Personal › \d+\.\d+\.\d+\s*$/)
        assert.doesNotMatch(personal, /20% left|\$9\.98/)

        const command = keymap?.commands?.find((candidate) => candidate.bind === "alt+u")
        assert.ok(command)
        await command.run()
        const work = await ui.waitForFrame((frame) => frame.includes("20% left"))
        assert.match(work, /‹ Codex Usage · Work ›/)
        assert.doesNotMatch(work, /70% left/)

        await clickArrow("‹")
        const team = await ui.waitForFrame((frame) => frame.includes("Quota unavailable"))
        assert.match(team, /‹ Codex Usage · Team ›/)
        assert.doesNotMatch(team, /% left/)

        await clickArrow()
        await ui.waitForFrame((frame) => frame.includes("OpenCode Usage"))
        await clickArrow()
        await ui.waitForFrame((frame) => frame.includes("$9.98"))
        assert.equal(reads, 5)
      })
      await t.test("shows the 30-day bar and separates the reset countdown from the local date", async () => {
        multipleAccounts = false
        const monthlyWindow: CodexWindow = {
          label: "30 Days", remainingPercent: 99,
          resetsAt: Date.parse("2026-12-30T22:30:00Z") / 1000,
        }
        quotaWindows = [monthlyWindow]
        t.mock.timers.setTime(Date.now() + 60_001)
        await clickArrow()
        const monthly = await ui.waitForFrame((frame) => frame.includes("99% left"))
        assert.match(monthly, /^30 Days\s+▪▪▪▪▪▪▪▪▪▪\s+99% left/m)
        assert.match(monthly, /^Reset\s+27d 3h\s*$/m)
        assert.match(monthly, /^→ Next\s+30 Dec 17:30\s*$/m)
        assert.doesNotMatch(monthly, /5 Hours|Weekly/)

        await refreshWith([{ label: "30 Days", remainingPercent: 100 }])
        const withoutReset = await ui.waitForFrame((frame) => frame.includes("100% left"))
        assert.match(withoutReset, /^30 Days\s+▪▪▪▪▪▪▪▪▪▪\s+100% left/m)
        assert.doesNotMatch(withoutReset, /Reset|→ Next/)
      })
      await t.test("does not save an alias when the quota report cannot identify the account", async () => {
        aliasStatus = "ready"
        aliasQuotaIdentityAvailable = false
        try {
          await aliasCommand!.run()
          assert.deepEqual(aliasState.aliases, {})
          assert.match(alerts.at(-1) ?? "", /Could not match this account to the quota report/)
        } finally {
          aliasQuotaIdentityAvailable = true
        }
      })
      await t.test("shows email only in the alias picker and updates a single-account footer", async () => {
        aliasStatus = "ready"
        const before = identityQuotaReads
        pickerEmails.length = 0
        await aliasCommand?.run()
        assert.deepEqual(pickerEmails, ["personal@example.com"])
        assert.deepEqual(aliasState.aliases, { [aliasKey]: "Sidework" })
        assert.equal(identityQuotaReads, before + 1)
        const aliased = await ui.waitForFrame((frame) => frame.includes("Codex Usage · Sidework"))
        assert.doesNotMatch(aliased, /personal@example\.com/)
        // The 30 s in-memory alias cache now serves this run from the pool read by the
        // previous test (the clock did not advance), so it needs no third read.
        assert.equal(aliasReads, 2)
      })
      await t.test("renaming an identified account accepts accented aliases after one fresh identity check", async () => {
        const before = identityQuotaReads
        aliasInput = "ééééé"
        await aliasCommand!.run()
        assert.equal(aliasState.aliases[aliasKey], "ééééé")
        assert.equal(identityQuotaReads, before + 1)
        assert.match(await ui.waitForFrame((frame) => frame.includes("Codex Usage · ééééé")), /100% left/)
      })
      await t.test("fits a twelve-column alias and both arrows on one line", async () => {
        aliasInput = "LongWorkName"
        await aliasCommand!.run()
        assert.equal(aliasState.aliases[aliasKey], "LongWorkName")
        const frame = await ui.waitForFrame((value) => value.includes("LongWorkName"))
        const [header, quotaRow] = frame.split("\n")
        assert.equal(header.trim(), "‹ Codex Usage · LongWorkName ›")
        assert.match(quotaRow, /^30 Days .*100% left/)

        aliasInput = "LongWorkNames"
        await aliasCommand!.run()
        assert.equal(aliasState.aliases[aliasKey], "LongWorkName")
        assert.match(alerts.at(-1) ?? "", /12 columns/)
      })
      await t.test("does not trust identities already on screen when the fresh report becomes partial", async () => {
        aliasQuotaIdentityAvailable = false
        aliasInput = "Invisible"
        try {
          await aliasCommand!.run()
          assert.equal(aliasState.aliases[aliasKey], "LongWorkName")
          assert.match(alerts.at(-1) ?? "", /Could not match this account to the quota report/)
        } finally {
          aliasQuotaIdentityAvailable = true
        }
      })
      await t.test("clears a saved alias when the prompt is submitted empty", async () => {
        aliasInput = ""
        await aliasCommand!.run()
        assert.equal(aliasState.aliases[aliasKey], undefined)
        const frame = await ui.waitForFrame((value) => value.includes("Codex Usage ›"))
        assert.doesNotMatch(frame, /LongWorkName/)
      })
    } finally {
      cleanup?.()
      cleanup = undefined
      await ui.dispose()
    }
  } finally {
    cleanup?.()
    globalThis.fetch = originalFetch
  }
})

test("Codex pool refresh and account names preserve navigable quota views", async (t) => {
  const { spawn } = await import("node:child_process")
  const { readCodexUsage } = await import(new URL("../dist/codex.js", import.meta.url).href)
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-03T19:16:00Z") })
  let entries = ["Engineering Team - East", "Engineering Team - West"].map((label, index) => ({
    index, label, limits: [{ windowMinutes: 300, leftPercent: 43 + index }],
  }))
  let pending: Promise<unknown> | undefined
  let close: (() => void) | undefined
  let render!: () => JSX.Element
  let switchView!: () => void
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({ is_available: true, balance_infos: [{ currency: "USD", total_balance: "6.17" }] })
  const ui = await testRender(() => {
    close = start({
      theme: { text: { base: "#eeeeee", muted: "#999999", feedback: Object.fromEntries(
        ["error", "warning", "success", "info"].map((key) => [key, { base: "#eeeeee" }])) } },
      storage: { store: () => [{ cache: null }, async () => {}] }, data: { on: () => () => {} },
      keymap: { layer: (factory: () => KeymapLayer) => {
        const command = factory().commands?.find((command) => command.bind === "alt+u")
        if (command) switchView = () => command.run()
      } },
      ui: { slot: (claim: { render: () => JSX.Element }) => { render = claim.render; return () => {} } },
    }, () => pending = readCodexUsage({ start: () => spawn(process.execPath,
      ["-e", "process.stdout.write(process.argv[1])", JSON.stringify({ command: "limits", accounts: entries })],
      { stdio: ["ignore", "pipe", "ignore"] }) }), async () => ({ status: "missing" as const }), async () => ({ status: "missing" as const }))
    return render()
  }, { width: 32, height: 9 })
  try {
    await ui.waitForFrame((frame) => frame.includes("$6.17"))
    switchView()
    await pending
    const first = await ui.waitForFrame((frame) => frame.includes("43% left"))
    switchView()
    const second = await ui.waitForFrame((frame) => frame.includes("44% left"))
    switchView()
    switchView()
    entries = [{ index: 0, label: "Survivor", limits: [{ windowMinutes: 300, leftPercent: 87 }] }]
    t.mock.timers.setTime(Date.now() + 60_001)
    switchView()
    await pending
    await t.test("refresh selects a real account", async () => {
      await ui.waitForFrame((frame) => frame.includes("87% left"))
    })
    await t.test("headers distinguish accounts without moving the quota row", () => {
      assert.match(first.split("\n")[0], /^‹ Codex Usage #1 ›/)
      assert.match(second.split("\n")[0], /^‹ Codex Usage #2 ›/)
      for (const frame of [first, second]) assert.match(frame.split("\n")[1], /^5 Hours/)
    })
  } finally {
    close?.()
    await ui.dispose()
    globalThis.fetch = originalFetch
  }
})

test("caches the alias picker pool for 30 seconds with stale-while-revalidate", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-03T19:16:00Z") })
  const balance = { is_available: true, balance_infos: [{ currency: "USD", total_balance: "9.98" }] }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json(balance)
  const deferred = <T,>() => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((res) => { resolve = res })
    return { promise, resolve }
  }
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  const pool = (id: string, email: string) => ({ status: "ready" as const, accounts: [{ id, label: "Personal", email }] })
  const poolA = pool("id-a", "a@example.com")
  const poolB = pool("id-b", "b@example.com")
  const poolC = pool("id-c", "c@example.com")
  const poolD = pool("id-d", "d@example.com")
  type AliasResult = typeof poolA | { status: "missing" | "login" | "unavailable" | "aborted" }
  let aliasImpl: (signal?: AbortSignal) => Promise<AliasResult> = async () => ({ status: "missing" })
  let aliasReads = 0
  const alerts: string[] = []
  const pickerRuns: string[][] = []
  let promptImpl: () => Promise<string | undefined> = async () => undefined
  const dialog = {
    alert: async ({ message }: { message: string }) => { alerts.push(message) },
    select: async ({ options }) => {
      pickerRuns.push(options.map((option) => option.description ?? ""))
      return options[0]?.value
    },
    prompt: async () => promptImpl(),
  } satisfies Partial<Dialog>
  let cleanup: (() => void) | undefined
  let render: (() => JSX.Element) | undefined
  const keymaps: KeymapLayer[] = []
  const [aliasState, setAliasState] = createStore({ aliases: {} as Record<string, string> })
  try {
    const ui = await testRender(() => {
      cleanup = start({
        renderer: useRenderer(),
        theme: { text: {
          base: "#eeeeee", muted: "#999999",
          feedback: {
            error: { base: "#ff0000" }, warning: { base: "#ffff00" }, success: { base: "#00ff00" },
            info: { base: "#0000ff" },
          },
        } },
        storage: { store: (key: string) => key === "codex-aliases"
          ? [aliasState, async (update: (draft: typeof aliasState) => void) => setAliasState(produce(update))]
          : [{ cache: null }, async () => {}] },
        data: { on: () => () => {} },
        keymap: { layer: (factory: () => KeymapLayer) => { keymaps.push(factory()) } },
        ui: { dialog, slot: (claim: { render: () => JSX.Element }) => {
          render = claim.render
          return () => {}
        } },
      }, async () => ({ status: "ready", accounts: [{ id: "id-a", label: "Personal", usage: { status: "ready", windows: [] } }] }),
      async (options: { signal?: AbortSignal } = {}) => {
        aliasReads++
        return aliasImpl(options.signal)
      }, async () => ({ status: "missing" as const }))
      return render?.()
    }, { width: 32, height: 9 })
    try {
      await ui.waitForFrame((frame) => frame.includes("$9.98"))
      const layer = keymaps.find((candidate) => candidate.commands?.some((command) => command.slash?.name === "codex-alias"))
      const aliasCommand = layer?.commands?.find((command) => command.slash?.name === "codex-alias")
      assert.ok(aliasCommand)
      const run = () => aliasCommand.run()

      await t.test("never caches a non-ready pool", async () => {
        await run()
        await run()
        assert.equal(aliasReads, 2)
        assert.match(alerts.at(-1) ?? "", /Install oc-codex-multi-auth/)
        assert.deepEqual(pickerRuns, [])
      })

      await t.test("cold start reads once and a fresh cache avoids a second read", async () => {
        aliasImpl = async () => poolA
        await run()
        assert.equal(aliasReads, 3)
        assert.deepEqual(pickerRuns.at(-1), ["a@example.com"])
        await run()
        assert.equal(aliasReads, 3)
        assert.deepEqual(pickerRuns.at(-1), ["a@example.com"])
      })

      await t.test("stale cache serves instantly, refreshes once in the background and then serves the new pool", async () => {
        t.mock.timers.setTime(Date.now() + 31_000)
        const pendingB = deferred<AliasResult>()
        aliasImpl = () => pendingB.promise
        await run()
        assert.deepEqual(pickerRuns.at(-1), ["a@example.com"])
        assert.equal(aliasReads, 4)
        await run()
        assert.deepEqual(pickerRuns.at(-1), ["a@example.com"])
        assert.equal(aliasReads, 4)
        pendingB.resolve(poolB)
        await flush()
        await run()
        assert.deepEqual(pickerRuns.at(-1), ["b@example.com"])
        assert.equal(aliasReads, 4)
      })

      await t.test("a failed background refresh keeps the previous good pool", async () => {
        t.mock.timers.setTime(Date.now() + 31_000)
        aliasImpl = async () => ({ status: "unavailable" })
        await run()
        assert.deepEqual(pickerRuns.at(-1), ["b@example.com"])
        assert.equal(aliasReads, 5)
        await flush()
        const pendingC = deferred<AliasResult>()
        aliasImpl = () => pendingC.promise
        await run()
        assert.deepEqual(pickerRuns.at(-1), ["b@example.com"])
        assert.equal(aliasReads, 6)
        pendingC.resolve(poolC)
        await flush()
        await run()
        assert.deepEqual(pickerRuns.at(-1), ["c@example.com"])
        assert.equal(aliasReads, 6)
      })

      await t.test("dispose aborts an in-flight background refresh and ignores its late result", async () => {
        t.mock.timers.setTime(Date.now() + 31_000)
        const pendingD = deferred<AliasResult>()
        const pendingPrompt = deferred<string | undefined>()
        let refreshSignal: AbortSignal | undefined
        aliasImpl = (signal) => {
          refreshSignal = signal
          return pendingD.promise
        }
        promptImpl = () => pendingPrompt.promise
        const running = run()
        await flush()
        await flush()
        assert.ok(refreshSignal)
        assert.equal(refreshSignal.aborted, false)
        const pickersBeforeDispose = pickerRuns.length
        cleanup?.()
        assert.equal(refreshSignal.aborted, true)
        pendingD.resolve(poolD)
        pendingPrompt.resolve("ShouldNotSave")
        await flush()
        await running
        assert.deepEqual(aliasState.aliases, {})
        assert.equal(pickerRuns.length, pickersBeforeDispose)
      })
    } finally {
      cleanup?.()
      cleanup = undefined
      await ui.dispose()
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("appends the accent-colored OpenCode Usage view after Codex accounts without changing Codex rendering", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-03T19:16:00Z") })
  const now = Date.now() / 1_000
  const hourlyWindow: CodexWindow = { label: "5h", remainingPercent: 70, resetsAt: now + 8_040 }
  const weeklyWindow: CodexWindow = { label: "Weekly", remainingPercent: 40, resetsAt: now + 277_200 }
  let codexWindows: CodexWindow[] = [hourlyWindow, weeklyWindow]
  const openCodeWindows: CodexWindow[] = [
    { label: "5h", remainingPercent: 82, resetsAt: now + 11_520 },
    { label: "Weekly", remainingPercent: 61, resetsAt: now + 187_200 },
    { label: "Monthly", remainingPercent: 33, resetsAt: Date.parse("2027-01-01T18:00:00Z") / 1000 },
  ]
  type OpenCodeResult =
    | { status: "ready"; windows: CodexWindow[] }
    | { status: "missing" | "reconnect" | "forbidden" | "unavailable" }
  let openCodeResult: OpenCodeResult = { status: "ready", windows: openCodeWindows }
  let resolveOpenCode!: (value: OpenCodeResult) => void
  let openCodePending: Promise<OpenCodeResult> | undefined = new Promise((resolve) => { resolveOpenCode = resolve })
  let codexReads = 0
  let openCodeReads = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({ is_available: true, balance_infos: [{ currency: "USD", total_balance: "9.98" }] })
  let cleanup: (() => void) | undefined
  let render: (() => JSX.Element) | undefined
  try {
    const ui = await testRender(() => {
      cleanup = start({
        renderer: useRenderer(),
        theme: { text: {
          base: "#eeeeee", muted: "#999999",
          action: { primary: { base: "#ff00ff" } },
          feedback: {
            error: { base: "#ff0000" }, warning: { base: "#ffff00" }, success: { base: "#00ff00" },
            info: { base: "#0000ff" },
          },
        } },
        storage: { store: () => [{ cache: null }, async () => {}] },
        data: { on: () => () => {} },
        keymap: { layer: () => {} },
        ui: { slot: (claim: { render: () => JSX.Element }) => {
          render = claim.render
          return () => {}
        } },
      }, async () => {
        codexReads++
        return { status: "ready" as const, accounts: [{ label: "Personal", usage: { status: "ready" as const, windows: codexWindows } }] }
      }, async () => ({ status: "missing" as const }), async () => {
        openCodeReads++
        return openCodePending ?? openCodeResult
      })
      return render?.()
    }, { width: 32, height: 9, useMouse: true })
    try {
      const clickArrow = async (arrow = "›") => {
        const column = ui.captureCharFrame().split("\n")[0].indexOf(arrow)
        assert.ok(column >= 0, "the header has a switch arrow")
        await ui.mockMouse.click(column, 0)
      }

      await ui.waitForFrame((frame) => frame.includes("$9.98"))
      await clickArrow()
      const codexFrame = await ui.waitForFrame((frame) => frame.includes("70% left"))
      const codexLines = codexFrame.split("\n")
      await t.test("keeps the Codex 5h and weekly rendering unchanged and blue", () => {
        assert.match(codexFrame, /^Reset\s+2h 14m · 3d 5h/m)
        assert.match(codexFrame, /^→ Next\s+16:30\s+· Sun 19:16/m)
        const reset = codexLines.findIndex((line) => line.startsWith("Reset"))
        const next = codexLines.findIndex((line) => line.startsWith("→ Next"))
        assert.equal(codexLines[next].indexOf("16:30"), codexLines[reset].indexOf("2h 14m"))
        assert.equal(codexLines[next].indexOf("·"), codexLines[reset].indexOf("·"))
        const hourly = ui.captureSpans().lines[codexLines.findIndex((line) => line.startsWith("5 Hours"))]
        assert.deepEqual(hourly.spans.find((span) => span.text.includes("▪"))?.fg.toInts().slice(0, 3), [0, 0, 255])
        assert.deepEqual(hourly.spans.find((span) => span.text.includes("% left"))?.fg.toInts().slice(0, 3), [0, 0, 255])
        assert.equal(codexReads, 1)
        assert.equal(openCodeReads, 0)
      })

      await clickArrow()
      const checking = await ui.waitForFrame((frame) => frame.includes("Checking quota…"))
      assert.match(checking.split("\n")[0], /^‹ OpenCode Usage ›/)
      assert.equal(openCodeReads, 1)
      assert.equal(codexReads, 1)
      resolveOpenCode({ status: "ready", windows: openCodeWindows })
      openCodePending = undefined
      const openCodeFrame = await ui.waitForFrame((frame) => frame.includes("82% left"))
      const lines = openCodeFrame.split("\n")
      await t.test("shows the OpenCode meters in the theme primary color with one-line Reset and Next rows", () => {
        assert.match(lines[0], /^‹ OpenCode Usage › \d+\.\d+\.\d+\s*$/)
        assert.match(openCodeFrame, /^5 Hours\s+▪▪▪▪▪▪▪▪▫▫\s+82% left/m)
        assert.match(openCodeFrame, /^Weekly\s+▪▪▪▪▪▪▫▫▫▫\s+61% left/m)
        assert.match(openCodeFrame, /^Monthly\s+▪▪▪▫▫▫▫▫▫▫\s+33% left/m)
        const resetLines = lines.filter((line) => line.startsWith("Reset"))
        const nextLines = lines.filter((line) => line.startsWith("→ Next"))
        assert.equal(resetLines.length, 1)
        assert.equal(nextLines.length, 1)
        assert.match(resetLines[0], /^Reset\s+3h 12m · 2d 4h · 28d 22h\s*$/)
        assert.match(nextLines[0], /^→ Next\s+17:28 · Sat · 01 Jan\s*$/)
        assert.doesNotMatch(nextLines[0], /01 Jan \d{2}:\d{2}|30d ·/)
        const hourly = ui.captureSpans().lines[lines.findIndex((line) => line.startsWith("5 Hours"))]
        assert.deepEqual(hourly.spans.find((span) => span.text.includes("▪"))?.fg.toInts().slice(0, 3), [204, 0, 204])
        assert.deepEqual(hourly.spans.find((span) => span.text.includes("% left"))?.fg.toInts().slice(0, 3), [204, 0, 204])
      })

      await clickArrow()
      await ui.waitForFrame((frame) => frame.includes("$9.98"))
      const statuses: Array<[OpenCodeResult, string]> = [
        [{ status: "missing" }, "No OpenCode credentials"],
        [{ status: "reconnect" }, "Reconnect OpenCode"],
        [{ status: "forbidden" }, "No OpenCode Go plan"],
        [{ status: "unavailable" }, "Quota unavailable"],
      ]
      for (const [result, text] of statuses) {
        openCodeResult = result
        const beforeCodex: number = codexReads
        const beforeOpenCode: number = openCodeReads
        t.mock.timers.setTime(Date.now() + 60_001)
        await clickArrow()
        await ui.waitForFrame((frame) => frame.includes("70% left"))
        assert.equal(codexReads, beforeCodex + 1)
        assert.equal(openCodeReads, beforeOpenCode)
        await clickArrow()
        const frame = await ui.waitForFrame((candidate) => candidate.includes(text))
        assert.match(frame.split("\n")[0], /^‹ OpenCode Usage ›/)
        assert.equal(openCodeReads, beforeOpenCode + 1)
        assert.equal(codexReads, beforeCodex + 1)
        await clickArrow()
        await ui.waitForFrame((frame) => frame.includes("$9.98"))
      }

      await t.test("keeps the Codex monthly-only rendering unchanged", async () => {
        codexWindows = [{ label: "30 Days", remainingPercent: 99, resetsAt: Date.parse("2026-12-30T22:30:00Z") / 1000 }]
        t.mock.timers.setTime(Date.now() + 60_001)
        await clickArrow()
        const monthly = await ui.waitForFrame((frame) => frame.includes("99% left"))
        assert.match(monthly, /^30 Days\s+▪▪▪▪▪▪▪▪▪▪\s+99% left/m)
        assert.match(monthly, /^Reset\s+27d 3h\s*$/m)
        assert.match(monthly, /^→ Next\s+30 Dec 17:30\s*$/m)
        assert.doesNotMatch(monthly, /30d ·/)
      })
    } finally {
      cleanup?.()
      cleanup = undefined
      await ui.dispose()
    }
  } finally {
    cleanup?.()
    globalThis.fetch = originalFetch
  }
})

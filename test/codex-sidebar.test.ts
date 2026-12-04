import assert from "node:assert/strict"
import test from "node:test"
import type { KeymapLayer } from "@opencode/plugin/tui/context"
import { testRender, type JSX } from "@opentui/solid"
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
  const originalFetch = globalThis.fetch
  let cleanup: (() => void) | undefined
  let render: (() => JSX.Element) | undefined
  let keymap: KeymapLayer | undefined
  let reads = 0
  const balance = { is_available: true, balance_infos: [{ currency: "USD", total_balance: "9.98" }] }
  globalThis.fetch = async () => Response.json(balance)
  try {
    const ui = await testRender(() => {
      cleanup = start({
        theme: { text: {
          base: "#eeeeee", muted: "#999999",
          feedback: {
            error: { base: "#ff0000" }, warning: { base: "#ffff00" }, success: { base: "#00ff00" },
            info: { base: "#0000ff" },
          },
        } },
        storage: { store: () => [{ cache: null }, async () => {}] },
        data: { on: () => () => {} },
        keymap: { layer: (factory: () => KeymapLayer) => { keymap = factory() } },
        ui: { slot: (claim: { render: () => JSX.Element }) => {
          render = claim.render
          return () => {}
        } },
      }, async () => {
        reads++
        return quotaWindows ? { status: "ready", windows: quotaWindows } : { status: "unavailable" }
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
      const deepSeekHeader = ui.captureCharFrame().split("\n")[0]
      assert.match(deepSeekHeader, /DeepSeek Usage/)
      assert.equal(reads, 0)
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
      await t.test("registers Alt+U to alternate between both views", async () => {
        const command = keymap?.commands?.find((candidate) => candidate.bind === "alt+u")
        assert.ok(command?.id)
        assert.ok(keymap?.bindings?.includes(command.id))
        await command.run()
        await ui.waitForFrame((frame) => frame.includes("$9.98"))
        await command.run()
        await ui.waitForFrame((frame) => frame.includes("70% left"))
      })
      await clickArrow("‹")
      await ui.waitForFrame((frame) => frame.includes("$9.98"))
      await clickArrow()
      await ui.waitForFrame((frame) => frame.includes("70% left"))
      assert.equal(reads, 1)
      const refreshWith = async (windows?: CodexWindow[]) => {
        await clickArrow("‹")
        await ui.waitForFrame((frame) => frame.includes("$9.98"))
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
      await clickArrow("‹")
      await ui.waitForFrame((frame) => frame.includes("$9.98"))
      assert.equal(reads, 4)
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

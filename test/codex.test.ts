import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import test from "node:test"

const { readCodexUsage } = await import(new URL("../dist/codex.js", import.meta.url).href)

const fixture = `
const assert = require("node:assert/strict")
const { createInterface } = require("node:readline")
const mode = process.argv[1]
const seen = []
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n")
for (const input of [createInterface({ input: process.stdin })]) {
  input.on("line", (line) => {
    const request = JSON.parse(line)
    seen.push(request.method)
    if (request.method === "initialize") {
      // Codex's generated InitializeParams schema requires both name and version.
      const info = request.params?.clientInfo
      if (typeof info?.name !== "string" || typeof info?.version !== "string") {
        send({ id: request.id, error: { code: -32602, message: "Invalid clientInfo" } })
        return
      }
      send({ id: request.id, result: {} })
    } else if (request.method === "account/rateLimits/read") {
      assert.deepEqual(seen, ["initialize", "initialized", "account/rateLimits/read"])
      send({ method: "account/rateLimits/updated", params: {} })
      if (mode === "hang") return
      if (mode === "logged-out") {
        send({ id: request.id, error: { code: -32600, message: "chatgpt authentication required to read rate limits" } })
      } else if (mode === "empty") {
        send({ id: request.id, result: { rateLimits: { primary: null, secondary: null } } })
      } else {
        send({ id: request.id, result: {
          rateLimits: { limitId: "other", primary: { windowDurationMins: 300, usedPercent: 99 } },
          rateLimitsByLimitId: { codex: {
            primary: { windowDurationMins: 10080, usedPercent: 60 },
            secondary: { windowDurationMins: 300, usedPercent: 30, resetsAt: 1800000000 },
          } },
        } })
      }
    }
  })
}
`

function launch(mode: string) {
  return spawn(process.execPath, ["-e", fixture, mode], { stdio: ["pipe", "pipe", "ignore"] })
}

test("reads the Codex quota bucket over stdio and identifies each window by duration", async () => {
  const child = launch("ready")
  const closed = once(child, "close")
  assert.deepEqual(await readCodexUsage({ start: () => child }), {
    status: "ready",
    windows: [
      { label: "5h", remainingPercent: 70, resetsAt: 1800000000 },
      { label: "Weekly", remainingPercent: 40 },
    ],
  })
  assert.deepEqual(await closed, [0, null])
})

test("keeps missing windows, missing Codex, and missing ChatGPT sign-in distinct", async () => {
  assert.deepEqual(await readCodexUsage({ start: () => launch("empty") }), {
    status: "ready",
    windows: [],
  })
  assert.deepEqual(await readCodexUsage({ start: () => launch("logged-out") }), { status: "login" })
  assert.deepEqual(await readCodexUsage({
    start: () => spawn(process.execPath + "-missing", [], { stdio: ["pipe", "pipe", "ignore"] }),
  }), { status: "missing" })
})

test("times out or aborts a stalled read and closes its subprocess", { timeout: 5_000 }, async () => {
  const stalled = launch("hang")
  const stalledClosed = once(stalled, "close")
  assert.deepEqual(await readCodexUsage({ start: () => stalled, timeoutMs: 100 }), { status: "unavailable" })
  await stalledClosed

  const child = launch("hang")
  const closed = once(child, "close")
  const controller = new AbortController()
  const reading = readCodexUsage({ start: () => child, signal: controller.signal })
  controller.abort()
  assert.deepEqual(await reading, { status: "aborted" })
  await closed
})

test("abort during initialize reaps a child that ignores EOF", { timeout: 5_000 }, async () => {
  const child = spawn(process.execPath, ["-e", `
    setInterval(() => {}, 10_000)
    process.stdin.once("data", () => process.stdout.write('{"method":"waiting"}\\n'))
  `], { stdio: ["pipe", "pipe", "ignore"] })
  const closed = once(child, "close")
  const waiting = once(child.stdout, "data")
  const controller = new AbortController()
  try {
    const reading = readCodexUsage({ start: () => child, signal: controller.signal })
    await waiting
    controller.abort()
    assert.deepEqual(await reading, { status: "aborted" })
    assert.deepEqual(await closed, [null, "SIGKILL"])
  } finally {
    controller.abort()
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
  }
})

import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

const {
  OpenCodeError,
  fetchOpenCodeUsage,
  parseOpenCodeUsage,
  readOpenCodeUsage,
  resolveOpenCodeToken,
} = await import(new URL("../dist/opencode.js", import.meta.url).href) as typeof import("../src/opencode.ts")

const TOKEN = "secret-opencode-token-12345"

function tempAuth(content: string): { dir: string; authFile: string } {
  const dir = mkdtempSync(join(tmpdir(), "opencode-deepseek-balance-"))
  const authFile = join(dir, "auth.json")
  writeFileSync(authFile, content)
  return { dir, authFile }
}

const usageBody = {
  usage: {
    rolling: { status: "ok", percent: 30, resetsAt: "2026-12-03T22:28:00Z" },
    weekly: { status: "ok", percent: 40, resetsAt: "2026-12-05T23:16:00Z" },
    monthly: { status: "rate-limited", percent: 70, resetsAt: "2027-01-01T18:00:00Z" },
  },
}

test("parseOpenCodeUsage maps used percent to remaining and ISO resets to epoch seconds", () => {
  assert.deepEqual(parseOpenCodeUsage(usageBody), [
    { label: "5h", remainingPercent: 70, resetsAt: Date.parse("2026-12-03T22:28:00Z") / 1000 },
    { label: "Weekly", remainingPercent: 60, resetsAt: Date.parse("2026-12-05T23:16:00Z") / 1000 },
    { label: "Monthly", remainingPercent: 30, resetsAt: Date.parse("2027-01-01T18:00:00Z") / 1000 },
  ])
})

test("parseOpenCodeUsage clamps remaining to 0-100", () => {
  const windows = parseOpenCodeUsage({
    usage: {
      rolling: { status: "ok", percent: 130 },
      weekly: { status: "ok", percent: -20 },
      monthly: { status: "ok", percent: 100 },
    },
  })
  assert.deepEqual(windows?.map((window) => window.remainingPercent), [0, 100, 0])
})

test("parseOpenCodeUsage skips malformed windows and rejects malformed top-level shapes", () => {
  assert.deepEqual(
    parseOpenCodeUsage({
      usage: {
        rolling: { status: "ok", percent: "30" },
        weekly: { status: "bogus", percent: 40 },
        monthly: { status: "ok", percent: 25, resetsAt: "not-a-date" },
      },
    }),
    [{ label: "Monthly", remainingPercent: 75 }],
  )
  assert.equal(parseOpenCodeUsage(undefined), undefined)
  assert.equal(parseOpenCodeUsage({}), undefined)
  assert.equal(parseOpenCodeUsage({ usage: "nope" }), undefined)
  assert.deepEqual(parseOpenCodeUsage({ usage: {} }), [])
})

test("fetchOpenCodeUsage sends the bearer token only to the OpenCode usage endpoint", async () => {
  const calls: Array<{ url: string; authorization?: string; redirect?: string }> = []
  const windows = await fetchOpenCodeUsage(TOKEN, {
    fetchImpl: async (url, init) => {
      const headers = init?.headers as Record<string, string> | undefined
      calls.push({ url: String(url), authorization: headers?.Authorization, redirect: init?.redirect })
      return Response.json(usageBody)
    },
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, "https://opencode.ai/inference/go/v1/usage")
  assert.equal(calls[0].authorization, `Bearer ${TOKEN}`)
  assert.equal(calls[0].redirect, "error")
  assert.deepEqual(windows.map((window) => window.label), ["5h", "Weekly", "Monthly"])
})

test("fetchOpenCodeUsage maps 401 and 403 to typed errors without leaking the token", async () => {
  for (const [status, kind] of [[401, "unauthorized"], [403, "forbidden"]] as const) {
    await assert.rejects(
      fetchOpenCodeUsage(TOKEN, { fetchImpl: async () => new Response("nope", { status }) }),
      (error: unknown) => {
        assert.ok(error instanceof OpenCodeError)
        assert.equal(error.kind, kind)
        assert.equal(error.status, status)
        assert.doesNotMatch(`${error.message}\n${String(error)}`, new RegExp(TOKEN))
        return true
      },
    )
  }
})

test("fetchOpenCodeUsage times out, distinguishes caller abort and rejects malformed or oversized bodies", async () => {
  await assert.rejects(
    fetchOpenCodeUsage(TOKEN, {
      timeoutMs: 20,
      fetchImpl: (_url, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("signal aborted")))
      }),
    }),
    (error: unknown) => error instanceof OpenCodeError && error.kind === "timeout" && !error.message.includes(TOKEN),
  )

  let called = false
  await assert.rejects(
    fetchOpenCodeUsage(TOKEN, {
      signal: AbortSignal.abort(),
      fetchImpl: async () => { called = true; return Response.json(usageBody) },
    }),
    (error: unknown) => error instanceof OpenCodeError && error.kind === "aborted",
  )
  assert.equal(called, false)

  await assert.rejects(
    fetchOpenCodeUsage(TOKEN, { fetchImpl: async () => new Response("{not-json", { status: 200 }) }),
    (error: unknown) => error instanceof OpenCodeError && error.kind === "invalid-response",
  )
  await assert.rejects(
    fetchOpenCodeUsage(TOKEN, { fetchImpl: async () => new Response("x".repeat(1_100_000), { status: 200 }) }),
    (error: unknown) => error instanceof OpenCodeError && error.kind === "invalid-response",
  )
  await assert.rejects(
    fetchOpenCodeUsage(TOKEN, { fetchImpl: async () => new Response("🙂".repeat(300_000), { status: 200 }) }),
    (error: unknown) => error instanceof OpenCodeError && error.kind === "invalid-response",
  )
  await assert.rejects(
    fetchOpenCodeUsage(TOKEN, { fetchImpl: async () => Response.json({ usage: {} }) }),
    (error: unknown) => error instanceof OpenCodeError && error.kind === "invalid-response",
  )
})

test("resolveOpenCodeToken prefers the environment over the auth file and the client", async (t) => {
  const { dir, authFile } = tempAuth(JSON.stringify({ opencode: { type: "api", key: "auth-key" } }))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let clientCalled = false
  const resolved = await resolveOpenCodeToken({
    env: { OPENCODE_API_KEY: " env-key " },
    authFile,
    client: { credential: { list: async () => { clientCalled = true; return [] } } },
  })
  assert.deepEqual(resolved, { status: "ready", token: "env-key", source: "env" })
  assert.equal(clientCalled, false)
})

test("resolveOpenCodeToken reads opencode api and key entries from both auth layouts before the client", async (t) => {
  const documents = [
    { opencode: { type: "api", key: "object-key" } },
    { opencode: { type: "key", key: "key-type-key" } },
    { opencode: { key: "legacy-key" } },
    [{ integrationID: "opencode", value: { type: "api", key: "array-key" } }],
    [{ integrationID: "opencode", type: "key", value: { key: "array-typed-key" } }],
  ]
  const expected = ["object-key", "key-type-key", "legacy-key", "array-key", "array-typed-key"]
  for (const [index, document] of documents.entries()) {
    const { dir, authFile } = tempAuth(JSON.stringify(document))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    let clientCalled = false
    const resolved = await resolveOpenCodeToken({
      env: {},
      authFile,
      client: { credential: { list: async () => { clientCalled = true; return [] } } },
    })
    assert.deepEqual(resolved, { status: "ready", token: expected[index], source: "auth" })
    assert.equal(clientCalled, false)
  }
})

test("resolveOpenCodeToken ignores oauth auth-file entries and unrelated providers", async (t) => {
  const { dir, authFile } = tempAuth(JSON.stringify({
    opencode: { type: "oauth", access: "auth-oauth" },
    deepseek: { type: "api", key: "other-key" },
  }))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const resolved = await resolveOpenCodeToken({
    env: {},
    authFile,
    client: { credential: { list: async () => [{ active: true, integrationID: "opencode", value: { type: "key", key: "client-key" } }] } },
  })
  assert.deepEqual(resolved, { status: "ready", token: "client-key", source: "client" })
})

test("resolveOpenCodeToken reads the active client credential and handles oauth expiry", async () => {
  const list = (entries: unknown) => async () => entries
  const base = { env: {}, authFiles: [join(tmpdir(), "opencode-deepseek-balance-missing-auth.json")] }
  const now = Date.parse("2026-12-03T19:16:00Z")

  assert.deepEqual(await resolveOpenCodeToken({
    ...base,
    now,
    client: { credential: { list: list([
      { active: false, integrationID: "opencode", value: { type: "key", key: "inactive" } },
      { active: true, integrationID: "other", value: { type: "key", key: "other" } },
      { active: true, integrationID: "opencode", value: { type: "oauth", access: "access-token", expires: now + 3_600_000 } },
    ]) } },
  }), { status: "ready", token: "access-token", source: "client" })

  assert.deepEqual(await resolveOpenCodeToken({
    ...base,
    now,
    client: { credential: { list: list([
      { active: true, integrationID: "opencode", value: { type: "oauth", access: "stale-token", expires: now - 1_000 } },
    ]) } },
  }), { status: "reconnect" })

  assert.deepEqual(await resolveOpenCodeToken({
    ...base,
    now,
    client: { credential: { list: list([
      { active: true, integrationID: "opencode", value: { type: "oauth", access: "seconds-token", expires: now / 1000 + 3_600 } },
    ]) } },
  }), { status: "ready", token: "seconds-token", source: "client" })

  assert.deepEqual(await resolveOpenCodeToken({
    ...base,
    client: { credential: { list: list([
      { active: true, integrationID: "opencode", value: { type: "external", methodID: "m" } },
    ]) } },
  }), { status: "missing" })
})

test("resolveOpenCodeToken treats absent or throwing clients as missing", async () => {
  const base = { env: {}, authFiles: [join(tmpdir(), "opencode-deepseek-balance-missing-auth.json")] }
  assert.deepEqual(await resolveOpenCodeToken({ ...base }), { status: "missing" })
  assert.deepEqual(await resolveOpenCodeToken({ ...base, client: undefined }), { status: "missing" })
  assert.deepEqual(await resolveOpenCodeToken({
    ...base,
    client: { credential: { list: async () => { throw new Error("boom") } } },
  }), { status: "missing" })
  assert.deepEqual(await resolveOpenCodeToken({ ...base, listCredentials: async () => "nope" }), { status: "missing" })
})

test("readOpenCodeUsage maps token and HTTP outcomes to typed statuses", async () => {
  const missing = join(tmpdir(), "opencode-deepseek-balance-missing-auth.json")
  let called = false
  assert.deepEqual(await readOpenCodeUsage({
    env: {},
    authFiles: [missing],
    fetchImpl: async () => { called = true; return Response.json(usageBody) },
  }), { status: "missing" })
  assert.equal(called, false)

  assert.deepEqual(await readOpenCodeUsage({
    env: {},
    authFiles: [missing],
    client: { credential: { list: async () => [
      { active: true, integrationID: "opencode", value: { type: "oauth", access: "stale", expires: 1 } },
    ] } },
    fetchImpl: async () => { called = true; return Response.json(usageBody) },
  }), { status: "reconnect" })
  assert.equal(called, false)

  assert.deepEqual(await readOpenCodeUsage({
    token: TOKEN,
    signal: AbortSignal.abort(),
    fetchImpl: async () => Response.json(usageBody),
  }), { status: "aborted" })

  assert.deepEqual(await readOpenCodeUsage({
    token: TOKEN,
    fetchImpl: async () => new Response("nope", { status: 401 }),
  }), { status: "reconnect" })

  assert.deepEqual(await readOpenCodeUsage({
    token: TOKEN,
    fetchImpl: async () => new Response("nope", { status: 403 }),
  }), { status: "forbidden" })

  assert.deepEqual(await readOpenCodeUsage({
    token: TOKEN,
    fetchImpl: async () => new Response("nope", { status: 500 }),
  }), { status: "unavailable" })

  assert.deepEqual(await readOpenCodeUsage({
    token: TOKEN,
    fetchImpl: async () => new Response("{broken", { status: 200 }),
  }), { status: "unavailable" })

  const ready = await readOpenCodeUsage({
    token: TOKEN,
    fetchImpl: async () => Response.json(usageBody),
  })
  assert.equal(ready.status, "ready")
  assert.deepEqual(ready.windows?.map((window) => window.label), ["5h", "Weekly", "Monthly"])
})

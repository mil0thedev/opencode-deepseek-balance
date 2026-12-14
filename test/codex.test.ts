import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import test from "node:test"

const { readCodexAliasAccounts, readCodexUsage } = await import(new URL("../dist/codex.js", import.meta.url).href)

// Test the default local path here; the subprocess fixture opts into keychain separately.
delete process.env.CODEX_KEYCHAIN

function launch(report: unknown, exitCode = 0) {
  return spawn(process.execPath, ["-e", `
    process.exitCode = Number(process.argv[2]);
    process.stdout.write(process.argv[1]);
  `, JSON.stringify(report), String(exitCode)], { stdio: ["ignore", "pipe", "ignore"] })
}

const report = (accounts: unknown[]) => ({ command: "limits", accounts })

test("reads accounts and Codex windows from a partial limits report", async () => {
  const child = launch(report([
    { index: 2, label: "Work", readFailure: { since: 1700000000000 }, limits: [
      { windowMinutes: 300, leftPercent: 95 },
    ] },
    { index: 0, label: "Personal", email: "private@example.com", limits: [
      { windowMinutes: 10080, leftPercent: 40 },
      { windowMinutes: 300, leftPercent: 70, resetAtMs: 1800000000000 },
      { windowMinutes: 60, leftPercent: 99 },
    ] },
    { index: 1, label: "Team", error: "Internal authentication details" },
  ]), 1)
  assert.deepEqual(await readCodexUsage({ start: () => child }), {
    status: "ready",
    accounts: [
      { label: "Personal", usage: { status: "ready", windows: [
        { label: "5h", remainingPercent: 70, resetsAt: 1800000000 },
        { label: "Weekly", remainingPercent: 40 },
      ] } },
      { label: "Team", usage: { status: "unavailable" } },
      { label: "Work", usage: { status: "unavailable" } },
    ],
  })
})

test("reads the 30-day quota and reset from a Free account", async () => {
  const monthly = { windowMinutes: 43_200, leftPercent: 99, resetAtMs: 1800000000000 }
  assert.deepEqual(await readCodexUsage({ start: () => launch(report([
    { index: 0, label: "Personal", planType: "free", limits: [monthly] },
    { index: 1, label: "New", planType: "free", limits: [{ ...monthly, leftPercent: 100, notStarted: true }] },
  ])) }), { status: "ready", accounts: [
    { label: "Personal", usage: { status: "ready", windows: [
      { label: "30 Days", remainingPercent: 99, resetsAt: 1800000000 },
    ] } },
    { label: "New", usage: { status: "ready", windows: [
      { label: "30 Days", remainingPercent: 100 },
    ] } },
  ] })
})

test("keeps alias identity independent of account order and excludes ambiguous emails", async () => {
  const storagePath = join(tmpdir(), "codex-pool.json")
  const personal = { index: 2, label: "Personal", email: "Personal@example.com", limits: [] }
  const first = { command: "list", accounts: [
    { ...personal, enabled: true },
    { index: 0, label: "Work", email: "work@example.com", enabled: true },
    { index: 1, label: "Team", email: "WORK@example.com", enabled: true },
  ], storagePath, totalAccounts: 3, shownAccounts: 3 }
  const picker = await readCodexAliasAccounts({ start: () => launch(first) })
  assert.equal(picker.status, "ready")
  assert.equal(picker.accounts.length, 1)
  const [{ id }] = picker.accounts
  assert.match(id, /^[a-f0-9]{64}$/)
  assert.deepEqual(picker.accounts, [{ id, label: "Personal", email: "Personal@example.com" }])

  const second = { ...report([{ ...personal, index: 0 }]), storagePath, totalAccounts: 1, shownAccounts: 1 }
  assert.deepEqual(await readCodexUsage({ start: () => launch(second), identifyAccounts: true }), {
    status: "ready", accounts: [{ id, label: "Personal", usage: { status: "ready", windows: [] } }],
  })
  assert.deepEqual(await readCodexUsage({ start: () => launch(second) }), {
    status: "ready", accounts: [{ label: "Personal", usage: { status: "ready", windows: [] } }],
  })
  const otherPool = await readCodexAliasAccounts({ start: () => launch({ ...first, storagePath: `${storagePath}.other` }) })
  assert.equal(otherPool.status, "ready")
  assert.notEqual(otherPool.accounts[0].id, id)
  const disabledPool = { ...first, accounts: first.accounts.map((entry, index) => ({ ...entry, enabled: index !== 2 })) }
  const disabledPicker = await readCodexAliasAccounts({ start: () => launch(disabledPool) })
  assert.equal(disabledPicker.status, "ready")
  assert.deepEqual(disabledPicker.accounts.map((account: { id?: string }) => account.id), [id])
})

test("does not bind a mailbox to a workspace from a partial limits report", async () => {
  for (const index of [0, 1]) {
    const data = {
      ...report([{ index, label: "a@b.co", email: "same@example.test", enabled: true, limits: [] }]),
      storagePath: join(tmpdir(), "pool.json"), totalAccounts: 2, shownAccounts: 1,
    }
    assert.deepEqual(await readCodexAliasAccounts({ start: () => launch({ ...data, command: "list" }) }), { status: "ready", accounts: [] })
    assert.deepEqual(await readCodexUsage({ start: () => launch(data), identifyAccounts: true }), {
      status: "ready", accounts: [{ label: `Account ${index + 1}`, usage: { status: "ready", windows: [] } }],
    })
  }
})

test("a disabled account does not block aliases for enabled accounts", async () => {
  const result = await readCodexAliasAccounts({ start: () => launch({
    command: "list", storagePath: join(tmpdir(), "pool.json"), totalAccounts: 2, shownAccounts: 2,
    accounts: [
      { index: 0, label: "Work", email: "work@example.test", enabled: true },
      { index: 1, label: "Disabled", email: "disabled@example.test", enabled: false },
    ],
  }) })
  assert.equal(result.status, "ready")
  assert.equal(result.accounts.length, 1)
  assert.equal(result.accounts[0].email, "work@example.test")
})

test("preserves upstream handles without rendering email-valued labels", async () => {
  const quota = await readCodexUsage({ start: () => launch(report([
    { index: 0, label: "a@b.co", limits: [] },
    { index: 1, label: "@oncall", limits: [] },
    { index: 2, label: "Work (a@b.co)", limits: [] },
    { index: 3, label: "backup@", limits: [] },
    { index: 4, label: "\"a\"@x.co", limits: [] },
    { index: 5, label: "[Work]", limits: [] },
    { index: 6, label: "QA  EU", limits: [] },
    { index: 7, label: "{a@x.co}", limits: [] },
    { index: 8, label: "Team <\"a\"@x.co>", limits: [] },
    { index: 9, label: "[a@x.co] Ops", limits: [] },
  ])) })
  assert.equal(quota.status, "ready")
  assert.deepEqual(quota.accounts.map((account: { label: string }) => account.label), [
    "Account 1", "@oncall", "Work", "backup@", "Account 5", "[Work]", "QA  EU", "Account 8", "Team", "Ops",
  ])
})

test("quota identities follow both mailboxes when picker slots swap", async () => {
  const pool = {
    storagePath: join(tmpdir(), "two-mailbox-pool.json"),
    totalAccounts: 2,
    shownAccounts: 2,
  }
  const rows = ["one@example.invalid", "two@example.invalid"].map((email, index) => ({
    index, email, label: email, enabled: true, limits: [],
  }))
  const picker = await readCodexAliasAccounts({
    start: () => launch({ ...pool, command: "list", accounts: rows }),
  })
  assert.equal(picker.status, "ready")
  assert.equal(picker.accounts.length, 2)
  const [first, second] = picker.accounts
  assert.notEqual(first.id, second.id)

  const swapped = {
    ...pool, command: "limits",
    accounts: rows.map((row) => ({ ...row, index: 1 - row.index })),
  }
  const quota = await readCodexUsage({ identifyAccounts: true, start: () => launch(swapped) })
  assert.equal(quota.status, "ready")
  assert.deepEqual(quota.accounts.map((account: { id?: string }) => account.id), [second.id, first.id])
  assert.ok(!JSON.stringify(quota).includes("@"))

  const previous = process.env.CODEX_KEYCHAIN
  try {
    process.env.CODEX_KEYCHAIN = "1"
    const keyed = await readCodexAliasAccounts({ start: () => launch(swapped) })
    assert.equal(keyed.status, "ready")
    assert.deepEqual(keyed.accounts.map((account: { id: string }) => account.id), [second.id, first.id])
  } finally {
    if (previous === undefined) delete process.env.CODEX_KEYCHAIN
    else process.env.CODEX_KEYCHAIN = previous
  }
})

test("distinguishes an empty pool, an empty account, missing CLI, and invalid output", async () => {
  assert.deepEqual(await readCodexUsage({ start: () => launch(report([])) }), { status: "login" })
  assert.deepEqual(await readCodexUsage({ start: () => launch(report([
    { index: 0, label: "\u001b\n", limits: [] },
  ])) }), { status: "ready", accounts: [
    { label: "Account 1", usage: { status: "ready", windows: [] } },
  ] })
  assert.deepEqual(await readCodexUsage({ start: () => launch({ command: "limits", error: "not a pool" }, 1) }), {
    status: "unavailable",
  })
  assert.deepEqual(await readCodexUsage({
    start: () => spawn(process.execPath + "-missing", [], { stdio: ["ignore", "pipe", "ignore"] }),
  }), { status: "missing" })
})

test("the quota launcher ignores relative search paths and does not require a shell", async () => {
  const dir = await mkdtemp(join(tmpdir(), "codex-limits-"))
  const marker = join(dir, "invocation.json")
  try {
    let launcher = join(dir, "oc-codex-multi-auth")
    if (process.platform === "win32") {
      await writeFile(`${launcher}.cmd`, "@exit /b 23\r\n")
      launcher = join(dir, "node_modules", "oc-codex-multi-auth", "scripts", "install-oc-codex-multi-auth.js")
      await mkdir(dirname(launcher), { recursive: true })
    }
    await writeFile(launcher, `#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({
  args: process.argv.slice(2), cwd: process.cwd(), pool: process.env.CODEX_AUTH_PER_PROJECT_ACCOUNTS,
  hasKey: Object.hasOwn(process.env, "DEEPSEEK_API_KEY"),
  paths: process.env.PATH.split(require("node:path").delimiter),
}));
if (process.argv.includes("--include-sensitive") && fs.existsSync("legacy-cli")) {
  console.log(JSON.stringify({ command: "limits", error: "Unknown option --include-sensitive" }));
  process.exit(1);
} else if (fs.existsSync("legacy-cli")) {
  console.log(JSON.stringify({ command: "limits", accounts: [{ index: 0, label: "Personal", limits: [
    { windowMinutes: 300, leftPercent: 80 },
  ] }] }));
} else console.log(JSON.stringify({ command: process.argv[2], accounts: [] }));
`, { mode: 0o700 })
    const cli = spawn(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import { readFileSync, writeFileSync } from "node:fs";
      import { isAbsolute } from "node:path";
      import { readCodexAliasAccounts, readCodexUsage } from ${JSON.stringify(new URL("../dist/codex.js", import.meta.url).href)};
      assert.deepEqual(await readCodexUsage(), { status: "login" });
      const { paths, ...invocation } = JSON.parse(readFileSync(${JSON.stringify(marker)}, "utf8"));
      assert.ok(paths.length > 0 && paths.every(isAbsolute));
      assert.deepEqual(invocation, {
        args: ["limits", "--json"], cwd: process.cwd(), pool: "1", hasKey: false,
      });
      assert.deepEqual(await readCodexAliasAccounts(), { status: "login" });
      assert.deepEqual(JSON.parse(readFileSync(${JSON.stringify(marker)}, "utf8")).args,
        ["list", "--json", "--include-sensitive"]);
      process.env.CODEX_KEYCHAIN = "1";
      assert.deepEqual(await readCodexAliasAccounts(), { status: "login" });
      assert.deepEqual(JSON.parse(readFileSync(${JSON.stringify(marker)}, "utf8")).args,
        ["limits", "--json", "--include-sensitive"]);
      writeFileSync("legacy-cli", "");
      assert.deepEqual(await readCodexUsage({ identifyAccounts: true }), {
        status: "ready", accounts: [{ label: "Personal", usage: { status: "ready", windows: [
          { label: "5h", remainingPercent: 80 },
        ] } }],
      });
      assert.deepEqual(JSON.parse(readFileSync(${JSON.stringify(marker)}, "utf8")).args, ["limits", "--json"]);
      process.env.PATH = "./relative-bin";
      assert.deepEqual(await readCodexUsage(), { status: "missing" });
    `], {
      cwd: dir,
      env: {
        PATH: ["./relative-bin", "", dir, dirname(process.execPath), process.env.PATH].join(delimiter),
        CODEX_AUTH_PER_PROJECT_ACCOUNTS: "1",
        DEEPSEEK_API_KEY: "test-placeholder",
      },
      stdio: ["ignore", "ignore", "pipe"],
    })
    let stderr = ""
    cli.stderr.on("data", (chunk) => { stderr += chunk })
    assert.deepEqual(await once(cli, "close"), [0, null], stderr)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("an explicit CLI path bypasses PATH lookup and fails closed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "codex-explicit-"))
  const script = join(dir, "explicit-cli.js")
  const marker = join(dir, "invocation.json")
  try {
    await writeFile(script, `const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ args: process.argv.slice(2) }));
process.stdout.write(JSON.stringify({ command: process.argv[2], accounts: [] }));
`)
    if (process.platform !== "win32") {
      await writeFile(join(dir, "oc-codex-multi-auth"), "#!/bin/sh\nprintf '%s\\n' '{\"command\":\"limits\",\"accounts\":[]}'\n", { mode: 0o700 })
    }
    const child = spawn(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      import { readCodexUsage } from ${JSON.stringify(new URL("../dist/codex.js", import.meta.url).href)};
      process.env.OC_CODEX_MULTI_AUTH_PATH = ${JSON.stringify(script)};
      assert.deepEqual(await readCodexUsage(), { status: "login" });
      assert.deepEqual(JSON.parse(readFileSync(${JSON.stringify(marker)}, "utf8")), {
        args: ["limits", "--json"],
      });
      process.env.PATH = process.cwd();
      process.env.OC_CODEX_MULTI_AUTH_PATH = ${JSON.stringify(join(dir, "missing-cli.js"))};
      assert.deepEqual(await readCodexUsage(), { status: "missing" });
    `], {
      cwd: dir,
      env: { HOME: dir, PATH: "" },
      stdio: ["ignore", "ignore", "pipe"],
    })
    let stderr = ""
    child.stderr.on("data", (chunk) => { stderr += chunk })
    assert.deepEqual(await once(child, "close"), [0, null], stderr)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("an explicit Windows shim path is reported as a missing CLI", async () => {
  const dir = await mkdtemp(join(tmpdir(), "codex-explicit-shim-"))
  try {
    const shims = [join(dir, "oc-codex-multi-auth.cmd"), join(dir, "oc-codex-multi-auth.BAT")]
    for (const shim of shims) {
      await writeFile(shim, "#!/bin/sh\nprintf '%s\\n' '{\"command\":\"limits\",\"accounts\":[]}'\n", { mode: 0o700 })
    }
    const child = spawn(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import { readCodexUsage } from ${JSON.stringify(new URL("../dist/codex.js", import.meta.url).href)};
      for (const shim of ${JSON.stringify(shims)}) {
        process.env.OC_CODEX_MULTI_AUTH_PATH = shim;
        assert.deepEqual(await readCodexUsage(), { status: "missing" }, shim);
      }
    `], {
      cwd: dir,
      env: { HOME: dir, PATH: "" },
      stdio: ["ignore", "ignore", "pipe"],
    })
    let stderr = ""
    child.stderr.on("data", (chunk) => { stderr += chunk })
    assert.deepEqual(await once(child, "close"), [0, null], stderr)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the quota launcher preserves POSIX executable lookup on absolute paths", { skip: process.platform === "win32" }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "codex-path-"))
  const name = "oc-codex-multi-auth"
  const install = async (directory: string, script: string, mode = 0o700) => {
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, name), script, { mode })
  }
  const run = async (path: string, expected = "login") => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", `
      import { readCodexUsage } from ${JSON.stringify(new URL("../dist/codex.js", import.meta.url).href)};
      process.stdout.write(JSON.stringify(await readCodexUsage()));
    `], { cwd: dir, env: { HOME: dir, PATH: path }, stdio: ["ignore", "pipe", "ignore"] })
    const closed = once(child, "close")
    let output = ""
    for await (const chunk of child.stdout) output += chunk
    assert.deepEqual(await closed, [0, null])
    assert.deepEqual(JSON.parse(output), { status: expected })
  }
  const working = `#!/bin/sh\nprintf '%s\\n' '{"command":"limits","accounts":[]}'\n`
  try {
    await t.test("tries the next installation when the first interpreter is missing", async () => {
      const first = join(dir, "first")
      const second = join(dir, "second")
      await install(first, `#!${join(dir, "missing-interpreter")}\n`)
      await install(second, working)
      await run([first, second].join(delimiter))
    })
    await t.test("does not collapse a parent segment after a symlink", async () => {
      const target = join(dir, "target", "nested")
      const link = join(dir, "link")
      await mkdir(target, { recursive: true })
      await install(join(dir, "target", "bin"), working)
      await symlink(target, link)
      await run(`${link}/../bin`)
    })
    await t.test("reports a non-executable installation as missing", async () => {
      const directory = join(dir, "not-executable")
      await install(directory, working, 0o600)
      await run(directory, "missing")
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

function launchStalled() {
  return spawn(process.execPath, ["-e", `
    process.on("SIGTERM", () => {});
    process.stdout.write("waiting");
    setInterval(() => {}, 10_000);
  `], { stdio: ["ignore", "pipe", "ignore"] })
}

test("times out or aborts a stalled read and reaps the child", { timeout: 5_000 }, async () => {
  // Windows terminates the process on the initial SIGTERM request.
  const expectedSignal = process.platform === "win32" ? "SIGTERM" : "SIGKILL"
  const stalled = launchStalled()
  const stalledClosed = once(stalled, "close")
  await once(stalled.stdout, "data")
  assert.deepEqual(await readCodexUsage({ start: () => stalled, timeoutMs: 100 }), { status: "unavailable" })
  assert.deepEqual(await stalledClosed, [null, expectedSignal])

  const child = launchStalled()
  const closed = once(child, "close")
  const controller = new AbortController()
  await once(child.stdout, "data")
  const reading = readCodexUsage({ start: () => child, signal: controller.signal })
  controller.abort()
  assert.deepEqual(await reading, { status: "aborted" })
  assert.deepEqual(await closed, [null, expectedSignal])
})

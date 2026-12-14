import { spawn } from "node:child_process"
import type { ChildProcessByStdio } from "node:child_process"
import { createHash } from "node:crypto"
import { accessSync, constants, statSync } from "node:fs"
import { delimiter, extname, isAbsolute, join, parse } from "node:path"
import type { Readable } from "node:stream"

export type CodexWindow = {
  label: "5h" | "Weekly" | "30 Days" | "Monthly"
  remainingPercent: number
  resetsAt?: number
}

type Unavailable = { status: "missing" | "login" | "unavailable" | "aborted" }
export type CodexUsage = { status: "ready"; windows: CodexWindow[] } | Unavailable
type CodexAccount = { id?: string; label: string; usage: CodexUsage }
type AliasIdentity = { id: string; email: string }
type AliasAccount = AliasIdentity & { label: string }
type Pool<T> = { status: "ready"; accounts: T[] } | Unavailable
type CodexPool = Pool<CodexAccount>
type CodexCommand = "list" | "limits"

type LimitsProcess = ChildProcessByStdio<null, Readable, null>
const MAX_OUTPUT = 1024 * 1024
const CLOSE_GRACE_MS = 1_000
const CODEX_TIMEOUT_MS = 5_000
const EMAIL_IN_LABEL = /(?:"(?:\\.|[^"\\])*"|[\p{L}\p{N}.!#$%&'*+\/=?^_`{|}~-]+)@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?)(?:\.(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?))+/gu

function record(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return
  return value as Record<string, unknown>
}

function readWindows(limits: unknown[]): CodexWindow[] {
  const windows: CodexWindow[] = []
  for (const [label, minutes] of [["5h", 300], ["Weekly", 10080], ["30 Days", 43_200]] as const) {
    const limit = limits.map(record).find((entry) => entry?.windowMinutes === minutes)
    const remainingPercent = limit?.leftPercent
    if (typeof remainingPercent !== "number" || !(remainingPercent >= 0 && remainingPercent <= 100)) continue
    const window: CodexWindow = { label, remainingPercent }
    const reset = limit?.resetAtMs
    if (limit?.notStarted !== true && typeof reset === "number" && reset > 0 && reset <= 8.64e15) {
      window.resetsAt = reset / 1000
    }
    windows.push(window)
  }
  return windows
}

function readAccounts<T>(
  command: CodexCommand,
  value: unknown,
  project: (entry: Record<string, unknown>, label: string, identity?: AliasIdentity) => T | undefined,
  identify = false,
): Pool<T> {
  const report = record(value)
  if (report?.command !== command || report.error || !Array.isArray(report.accounts)) {
    return { status: "unavailable" }
  }
  if (report.accounts.length === 0) return { status: "login" }

  // Limits can omit disabled duplicates. Do not establish identity from a partial pool.
  const completePool = report.totalAccounts === report.accounts.length && report.shownAccounts === report.accounts.length
  const poolPath = identify && completePool && typeof report.storagePath === "string" && isAbsolute(report.storagePath)
    ? report.storagePath : undefined
  const entries = new Map<number, Record<string, unknown>>()
  const emails = new Map<string, number>()
  const emailOf = (entry: Record<string, unknown>) => {
    const email = typeof entry.email === "string" ? entry.email.trim() : ""
    return /^[^@\s\p{C}]+@[^@\s\p{C}]+$/u.test(email) ? email : undefined
  }
  for (const item of report.accounts) {
    const entry = record(item)
    const index = entry?.index
    if (!entry || typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || entries.has(index)) {
      return { status: "unavailable" }
    }
    entries.set(index, entry)
    const email = poolPath ? emailOf(entry)?.toLowerCase() : undefined
    if (email) emails.set(email, (emails.get(email) ?? 0) + 1)
  }
  const accounts: T[] = []
  for (const [index, entry] of [...entries].sort(([a], [b]) => a - b)) {
    if (identify && command === "list" && entry.enabled === false) continue
    const name = typeof entry.label === "string" ? entry.label.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim() : ""
    const redacted = name.includes("@") ? name.replace(EMAIL_IN_LABEL, "") : name
    const safeName = redacted === name ? name : redacted.replace(/[()[\]{}<>]/g, " ").replace(/\s+/g, " ").trim()
    const label = [...safeName].slice(0, 16).join("") || `Account ${index + 1}`
    const email = poolPath ? emailOf(entry) : undefined
    const normalized = email?.toLowerCase()
    // A mailbox is useful only when the pool reports it for a single entry.
    const identity = poolPath && normalized && email && emails.get(normalized) === 1
      ? { id: createHash("sha256").update(JSON.stringify([poolPath, normalized])).digest("hex"), email } : undefined
    const account = project(entry, label, identity)
    if (account !== undefined) accounts.push(account)
  }
  return { status: "ready", accounts }
}

function readPool(value: unknown, identify: boolean): CodexPool {
  return readAccounts("limits", value, (entry, label, identity) => {
    const usage: CodexUsage = entry.error || entry.readFailure || !Array.isArray(entry.limits)
      ? { status: "unavailable" }
      : { status: "ready", windows: readWindows(entry.limits) }
    return identity ? { id: identity.id, label, usage } : { label, usage }
  }, identify)
}

function isFile(path: string, mode = constants.F_OK): boolean {
  try {
    accessSync(path, mode)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function startCodex(command: CodexCommand, identify = false): LimitsProcess | undefined {
  // Let the installed CLI resolve its own pool and keychain without inheriting API keys.
  const keys = [
    "PATH", "HOME", "USERPROFILE", "SystemRoot", "APPDATA", "LOCALAPPDATA", "LANG",
    "TMPDIR", "TMP", "TEMP", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME",
    "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OPENCODE_STATE_DIR",
    "CODEX_AUTH_PER_PROJECT_ACCOUNTS", "CODEX_KEYCHAIN",
  ]
  const windows = process.platform === "win32"
  const stdio = ["ignore", "pipe", "ignore"] as ["ignore", "pipe", "ignore"]
  const args = [command, "--json"]
  if (identify) args.push("--include-sensitive")
  const dirs = (process.env.PATH ?? "").split(delimiter).filter((path) =>
    isAbsolute(path) && (!windows || parse(path).root.length > 1))
  const env = { ...Object.fromEntries(keys.map((name) => [name, process.env[name]])), PATH: dirs.join(delimiter) }

  // An explicit executable path avoids PATH lookup entirely. It is intentionally
  // fail-closed: an invalid configured path never falls back to ambient PATH entries.
  const configured = process.env.OC_CODEX_MULTI_AUTH_PATH?.trim()
  if (configured) {
    const absolute = isAbsolute(configured) && (!windows || parse(configured).root.length > 1)
    if (!absolute || !isFile(configured)) return
    const extension = extname(configured).toLowerCase()
    // Windows shims need a shell to run, so they are reported as a missing CLI
    // instead of failing at spawn time. Point the variable at the JS entrypoint.
    if (extension === ".cmd" || extension === ".bat") return
    if (extension === ".js") return spawn(process.execPath, [configured, ...args], { env, stdio })
    if (!isFile(configured, constants.X_OK)) return
    return spawn(configured, args, { env, stdio })
  }

  if (!dirs.length) return
  // Preserve POSIX PATH order and filesystem resolution after filtering out relative entries.
  if (!windows) return spawn("oc-codex-multi-auth", args, { env, stdio })

  for (const dir of dirs) {
    const executable = join(dir, "oc-codex-multi-auth.exe")
    if (isFile(executable, constants.X_OK)) return spawn(executable, args, { env, stdio })
    if (!isFile(join(dir, "oc-codex-multi-auth.cmd"))) continue

    // An npm global install puts the package next to the Windows shim. Run the
    // published JS entry with Node, rather than interpreting the shim in a shell.
    const script = join(dir, "node_modules", "oc-codex-multi-auth", "scripts", "install-oc-codex-multi-auth.js")
    const node = dirs.map((path) => join(path, "node.exe")).find((path) => isFile(path, constants.X_OK))
    if (node && isFile(script)) return spawn(node, [script, ...args], { env, stdio })
  }
}

type ReadCodexUsageOptions = {
  signal?: AbortSignal
  timeoutMs?: number
  start?: () => LimitsProcess | undefined
  identifyAccounts?: boolean
}

export async function readCodexUsage(options: ReadCodexUsageOptions = {}): Promise<CodexPool> {
  const identify = options.identifyAccounts === true
  const deadline = performance.now() + (options.timeoutMs ?? CODEX_TIMEOUT_MS)
  const result = await runCodex("limits", options, (value) => readPool(value, identify))
  if (!identify || result.status !== "unavailable") return result

  // Older CLIs may reject the identity flag. Keep quota usable without aliases.
  const timeoutMs = deadline - performance.now()
  if (timeoutMs <= 0) return result
  return runCodex("limits", { ...options, identifyAccounts: false, timeoutMs }, (value) => readPool(value, false))
}

export function readCodexAliasAccounts(options: ReadCodexUsageOptions = {}): Promise<Pool<AliasAccount>> {
  // The standalone list command reads local metadata, but cannot read the keychain pool.
  const command = process.env.CODEX_KEYCHAIN === "1" ? "limits" : "list"
  return runCodex(command, { ...options, identifyAccounts: true }, (value) =>
    readAccounts(command, value, (_entry, label, identity) => identity && { label, ...identity }, true))
}

async function runCodex<T>(
  command: CodexCommand,
  { signal, timeoutMs = CODEX_TIMEOUT_MS, start, identifyAccounts }: ReadCodexUsageOptions,
  parseReport: (value: unknown) => Pool<T>,
): Promise<Pool<T>> {
  if (signal?.aborted) return { status: "aborted" }
  let child: LimitsProcess | undefined
  try {
    child = start ? start() : startCodex(command, identifyAccounts)
  } catch {
    return { status: "unavailable" }
  }
  if (!child) return { status: "missing" }

  return new Promise((resolve) => {
    let completed = false
    let killTimer: ReturnType<typeof setTimeout> | undefined
    let output = ""
    const finish = (result: Pool<T>, terminate = false) => {
      if (completed) return
      completed = true
      clearTimeout(timer)
      signal?.removeEventListener("abort", abort)
      if (terminate) {
        child.kill()
        killTimer = setTimeout(() => child.kill("SIGKILL"), CLOSE_GRACE_MS)
        killTimer.unref()
      }
      resolve(result)
    }
    const unavailable = () => finish({ status: "unavailable" }, true)
    const abort = () => finish({ status: "aborted" }, true)
    const timer = setTimeout(unavailable, timeoutMs)

    child.once("error", (error: NodeJS.ErrnoException) => {
      // POSIX PATH lookup can return EACCES when no candidate can be executed.
      const missing = error.code === "ENOENT" ||
        (error.code === "EACCES" && !start && process.platform !== "win32")
      finish({ status: missing ? "missing" : "unavailable" })
    })
    child.once("close", (code) => {
      clearTimeout(killTimer)
      if (completed) return
      try {
        // Exit 1 can carry good quota for some accounts and errors for others.
        finish(code === 0 || code === 1 ? parseReport(JSON.parse(output)) : { status: "unavailable" })
      } catch {
        finish({ status: "unavailable" })
      }
    })
    child.stdout.on("error", unavailable)
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (completed) return
      if (output.length + chunk.length > MAX_OUTPUT) return unavailable()
      output += chunk
    })
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
  })
}

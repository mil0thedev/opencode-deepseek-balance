import { spawn } from "node:child_process"
import type { ChildProcessByStdio } from "node:child_process"
import { accessSync, constants, statSync } from "node:fs"
import { delimiter, isAbsolute, join, parse } from "node:path"
import type { Readable } from "node:stream"

export type CodexWindow = {
  label: "5h" | "Weekly" | "30 Days"
  remainingPercent: number
  resetsAt?: number
}

type Unavailable = { status: "missing" | "login" | "unavailable" | "aborted" }
export type CodexUsage = { status: "ready"; windows: CodexWindow[] } | Unavailable
type CodexAccount = { label: string; usage: CodexUsage; isEmailPreview?: true }
type CodexPool = { status: "ready"; accounts: CodexAccount[] } | Unavailable

type LimitsProcess = ChildProcessByStdio<null, Readable, null>
const MAX_OUTPUT = 1024 * 1024
const CLOSE_GRACE_MS = 1_000
const TIMEOUT_MS = 5_000
export const CODEX_EMAIL_PREVIEW_LENGTH = 12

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

function readPool(value: unknown, includeEmail: boolean): CodexPool {
  const report = record(value)
  if (report?.command !== "limits" || report.error || !Array.isArray(report.accounts)) {
    return { status: "unavailable" }
  }
  if (report.accounts.length === 0) return { status: "login" }

  const accounts = new Map<number, CodexAccount>()
  for (const item of report.accounts) {
    const entry = record(item)
    const index = entry?.index
    if (!entry || typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || accounts.has(index)) {
      return { status: "unavailable" }
    }
    const email = includeEmail && typeof entry.email === "string" ? entry.email.trim() : ""
    const preview = /^[^@\s\p{C}]+@[^@\s\p{C}]+$/u.test(email)
      ? [...email].slice(0, CODEX_EMAIL_PREVIEW_LENGTH).join("") : ""
    const name = typeof entry.label === "string" ? entry.label.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim() : ""
    const label = [...name].slice(0, 16).join("") || `Account ${index + 1}`
    const usage: CodexUsage = entry.error || entry.readFailure || !Array.isArray(entry.limits)
      ? { status: "unavailable" }
      : { status: "ready", windows: readWindows(entry.limits) }
    accounts.set(index, preview ? { label: preview, isEmailPreview: true, usage } : { label, usage })
  }
  return { status: "ready", accounts: [...accounts].sort(([a], [b]) => a - b).map(([, account]) => account) }
}

function isFile(path: string, mode = constants.F_OK): boolean {
  try {
    accessSync(path, mode)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function startLimits(includeEmail: boolean): LimitsProcess | undefined {
  // Let the installed CLI resolve its own pool and keychain without inheriting API keys.
  const keys = [
    "PATH", "HOME", "USERPROFILE", "SystemRoot", "APPDATA", "LOCALAPPDATA", "LANG",
    "TMPDIR", "TMP", "TEMP", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME",
    "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OPENCODE_STATE_DIR",
    "CODEX_AUTH_PER_PROJECT_ACCOUNTS", "CODEX_KEYCHAIN",
  ]
  const windows = process.platform === "win32"
  const dirs = (process.env.PATH ?? "").split(delimiter).filter((path) =>
    isAbsolute(path) && (!windows || parse(path).root.length > 1))
  if (!dirs.length) return
  const env = { ...Object.fromEntries(keys.map((name) => [name, process.env[name]])), PATH: dirs.join(delimiter) }
  const stdio = ["ignore", "pipe", "ignore"] as ["ignore", "pipe", "ignore"]
  const args = ["limits", "--json"]
  if (includeEmail) args.push("--include-sensitive")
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
}

export async function readCodexUsage(options: ReadCodexUsageOptions = {}): Promise<CodexPool> {
  const deadline = performance.now() + (options.timeoutMs ?? TIMEOUT_MS)
  const result = await readLimits(options, true)
  if (options.start || result.status !== "unavailable") return result
  const timeoutMs = deadline - performance.now()
  return timeoutMs > 0 ? readLimits({ ...options, timeoutMs }, false) : result
}

async function readLimits({ signal, timeoutMs = TIMEOUT_MS, start }: ReadCodexUsageOptions, includeEmail: boolean): Promise<CodexPool> {
  if (signal?.aborted) return { status: "aborted" }
  let child: LimitsProcess | undefined
  try {
    child = start ? start() : startLimits(includeEmail)
  } catch {
    return { status: "unavailable" }
  }
  if (!child) return { status: "missing" }

  return new Promise((resolve) => {
    let completed = false
    let killTimer: ReturnType<typeof setTimeout> | undefined
    let output = ""
    const finish = (result: CodexPool, terminate = false) => {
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
        finish(code === 0 || code === 1 ? readPool(JSON.parse(output), includeEmail) : { status: "unavailable" })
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

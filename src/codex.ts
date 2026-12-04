import { spawn, type ChildProcessByStdio } from "node:child_process"
import { homedir } from "node:os"
import type { Readable, Writable } from "node:stream"
import { readPluginVersion } from "./version.js"

export type CodexWindow = {
  label: "5h" | "Weekly"
  remainingPercent: number
  resetsAt?: number
}

export type CodexUsage =
  | { status: "ready"; windows: CodexWindow[] }
  | { status: "missing" | "login" | "unavailable" | "aborted" }

type ServerProcess = ChildProcessByStdio<Writable, Readable, null>
const MAX_FRAME = 1024 * 1024
const CLOSE_GRACE_MS = 1_000

function record(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function readWindows(value: unknown): CodexUsage {
  const result = record(value)
  const snapshot = record(record(result?.rateLimitsByLimitId)?.codex) ?? record(result?.rateLimits)
  if (!snapshot) return { status: "unavailable" }
  if (snapshot.limitId != null && snapshot.limitId !== "codex") return { status: "ready", windows: [] }

  const sources = [record(snapshot.primary), record(snapshot.secondary)]
  const windows: CodexWindow[] = []
  for (const [duration, label] of [[300, "5h"], [10_080, "Weekly"]] as const) {
    const window = sources.find((entry) => entry?.windowDurationMins === duration)
    const used = window?.usedPercent
    if (typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > 100) continue
    const resetsAt = window?.resetsAt
    windows.push({
      label,
      remainingPercent: 100 - used,
      ...(typeof resetsAt === "number" && Number.isFinite(new Date(resetsAt * 1_000).getTime())
        ? { resetsAt }
        : {}),
    })
  }
  return { status: "ready", windows }
}

function startServer(): ServerProcess {
  const env = { ...process.env }
  delete env.DEEPSEEK_API_KEY
  return spawn("codex", ["app-server", "--listen", "stdio://", "-c", 'model_provider="openai"'], {
    cwd: homedir(),
    env,
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  })
}

export type ReadCodexUsageOptions = {
  signal?: AbortSignal
  timeoutMs?: number
  start?: () => ServerProcess
}

export async function readCodexUsage({
  signal,
  timeoutMs = 5_000,
  start = startServer,
}: ReadCodexUsageOptions = {}): Promise<CodexUsage> {
  if (signal?.aborted) return { status: "aborted" }
  let child: ServerProcess
  try {
    child = start()
  } catch {
    return { status: "unavailable" }
  }

  return new Promise((resolve) => {
    let completed = false
    let closed = false
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let stage = 1
    let buffer = ""

    const finish = (result: CodexUsage) => {
      if (completed) return
      completed = true
      clearTimeout(timer)
      signal?.removeEventListener("abort", abort)
      if (!closed) {
        child.stdin.end()
        closeTimer = setTimeout(() => child.kill("SIGKILL"), CLOSE_GRACE_MS)
        closeTimer.unref()
      }
      resolve(result)
    }
    const abort = () => finish({ status: "aborted" })
    const unavailable = () => finish({ status: "unavailable" })
    const timer = setTimeout(unavailable, timeoutMs)

    child.once("error", (error: NodeJS.ErrnoException) => {
      finish({ status: error.code === "ENOENT" ? "missing" : "unavailable" })
    })
    child.once("close", () => {
      closed = true
      clearTimeout(closeTimer)
      unavailable()
    })
    child.stdin.on("error", unavailable)
    child.stdout.on("error", unavailable)
    const send = (message: object) => child.stdin.write(JSON.stringify(message) + "\n")

    const receive = (line: string) => {
      const message = record(JSON.parse(line))
      if (message?.id !== stage || typeof message.method === "string") return
      const error = record(message.error)
      if (error) {
        const login = stage === 2 && typeof error.message === "string" &&
          /authentication required/i.test(error.message)
        finish({ status: login ? "login" : "unavailable" })
      } else if (stage === 1 && record(message.result)) {
        stage = 2
        send({ method: "initialized" })
        send({ id: 2, method: "account/rateLimits/read", params: null })
      } else {
        finish(stage === 2 ? readWindows(message.result) : { status: "unavailable" })
      }
    }

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (completed) return
      buffer += chunk
      let newline: number
      try {
        while (!completed && (newline = buffer.indexOf("\n")) !== -1) {
          if (newline > MAX_FRAME) return unavailable()
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          if (line) receive(line)
        }
        if (!completed && buffer.length > MAX_FRAME) unavailable()
      } catch {
        unavailable()
      }
    })
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) return abort()
    send({
      id: 1,
      method: "initialize",
      params: {
        clientInfo: { name: "opencode-deepseek-balance", version: readPluginVersion() ?? "0.0.0" },
      },
    })
  })
}

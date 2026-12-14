import { readFileSync, statSync } from "node:fs"
import { authFilePaths } from "./balance.js"
import type { CodexWindow } from "./codex.js"

export type OpenCodeUsageStatus = "missing" | "reconnect" | "forbidden" | "unavailable" | "aborted"
export type OpenCodeUsage = { status: "ready"; windows: CodexWindow[] } | { status: OpenCodeUsageStatus }

export type OpenCodeTokenResolution =
  | { status: "ready"; token: string; source: "env" | "auth" | "client" }
  | { status: "missing" }
  | { status: "reconnect" }

export type OpenCodeErrorKind =
  | "unauthorized"
  | "forbidden"
  | "rate-limited"
  | "network"
  | "timeout"
  | "server"
  | "http"
  | "invalid-response"
  | "aborted"

export type OpenCodeErrorOptions = {
  status?: number
  cause?: unknown
}

export class OpenCodeError extends Error {
  readonly kind: OpenCodeErrorKind
  readonly status?: number

  constructor(kind: OpenCodeErrorKind, message: string, options: OpenCodeErrorOptions = {}) {
    super(message, { cause: options.cause })
    this.name = "OpenCodeError"
    this.kind = kind
    this.status = options.status
  }
}

export type ResolveOpenCodeTokenOptions = {
  authFile?: string
  authFiles?: string[]
  env?: NodeJS.ProcessEnv
  client?: unknown
  listCredentials?: () => Promise<unknown>
  now?: number
}

export type FetchOpenCodeUsageOptions = {
  signal?: AbortSignal
  timeoutMs?: number
  baseUrl?: string
  fetchImpl?: typeof fetch
}

export type ReadOpenCodeUsageOptions = ResolveOpenCodeTokenOptions & FetchOpenCodeUsageOptions & {
  token?: string
}

const DEFAULT_BASE_URL = "https://opencode.ai/inference/go/v1"
const MAX_RESPONSE_BYTES = 1024 * 1024

type AuthCache = {
  mtimeMs: number
  size: number
  token?: string
}

const authCache = new Map<string, AuthCache>()

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function acceptsApiType(record: Record<string, unknown>): boolean {
  return !Object.hasOwn(record, "type") || record.type === "api" || record.type === "key"
}

function keyFromRecord(record: Record<string, unknown>, depth = 0): string | undefined {
  if (depth > 3 || !acceptsApiType(record)) return undefined
  for (const field of ["key", "apiKey", "token"]) {
    const key = asString(record[field])
    if (key) return key
  }
  for (const field of ["value", "credentials"]) {
    const nested = record[field]
    const direct = asString(nested)
    if (direct) return direct
    const nestedRecord = asRecord(nested)
    if (nestedRecord) {
      const key = keyFromRecord(nestedRecord, depth + 1)
      if (key) return key
    }
  }
  return undefined
}

function extractAuthToken(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const record = asRecord(item)
      if (!record || !acceptsApiType(record)) continue
      const id = [record.integrationID, record.providerID, record.id].find((entry) => asString(entry))
      if (id !== "opencode") continue
      const key = keyFromRecord(record) ?? keyFromRecord(asRecord(record.value) ?? {})
      if (key) return key
    }
    return undefined
  }
  const record = asRecord(value)
  if (!record) return undefined
  const direct = asString(record.opencode)
  if (direct) return direct
  const entry = asRecord(record.opencode)
  return entry ? keyFromRecord(entry) : undefined
}

function readAuthFileToken(path: string): string | undefined {
  try {
    const stat = statSync(path)
    const cached = authCache.get(path)
    if (cached?.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.token
    let token: string | undefined
    try {
      token = extractAuthToken(JSON.parse(readFileSync(path, "utf8")))
    } catch {
      token = undefined
    }
    authCache.set(path, { mtimeMs: stat.mtimeMs, size: stat.size, token })
    return token
  } catch {
    authCache.delete(path)
    return undefined
  }
}

function expiryMs(expires: number): number {
  // Credential expiries arrive as epoch milliseconds; tolerate epoch seconds too.
  return expires < 100_000_000_000 ? expires * 1_000 : expires
}

function credentialList(client: unknown): (() => Promise<unknown>) | undefined {
  const record = asRecord(client)
  const credential = asRecord(record?.credential)
  const list = credential?.list
  if (typeof list !== "function") return undefined
  return () => (list as () => Promise<unknown>).call(credential)
}

async function tokenFromClient(options: ResolveOpenCodeTokenOptions): Promise<OpenCodeTokenResolution> {
  const list = options.listCredentials ?? (options.client === undefined ? undefined : credentialList(options.client))
  if (!list) return { status: "missing" }
  let entries: unknown
  try {
    entries = await list()
  } catch {
    return { status: "missing" }
  }
  if (!Array.isArray(entries)) return { status: "missing" }
  const entry = entries
    .map(asRecord)
    .find((candidate) => candidate?.active === true && candidate.integrationID === "opencode")
  const value = asRecord(entry?.value)
  if (!value) return { status: "missing" }
  if (value.type === "key") {
    const token = asString(value.key)
    return token ? { status: "ready", token, source: "client" } : { status: "missing" }
  }
  if (value.type === "oauth") {
    const token = asString(value.access)
    if (!token) return { status: "missing" }
    const expires = value.expires
    if (typeof expires === "number" && Number.isFinite(expires)) {
      const now = options.now ?? Date.now()
      if (expiryMs(expires) <= now) return { status: "reconnect" }
    }
    return { status: "ready", token, source: "client" }
  }
  return { status: "missing" }
}

export async function resolveOpenCodeToken(options: ResolveOpenCodeTokenOptions = {}): Promise<OpenCodeTokenResolution> {
  const envKey = (options.env ?? process.env).OPENCODE_API_KEY?.trim()
  if (envKey) return { status: "ready", token: envKey, source: "env" }

  const paths = options.authFiles ?? (options.authFile ? [options.authFile] : authFilePaths())
  for (const path of paths) {
    const token = readAuthFileToken(path)
    if (token) return { status: "ready", token, source: "auth" }
  }

  return tokenFromClient(options)
}

function parseWindow(value: unknown, label: CodexWindow["label"]): CodexWindow | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (record.status !== undefined && record.status !== "ok" && record.status !== "rate-limited") return undefined
  const percent = record.percent
  if (typeof percent !== "number" || !Number.isFinite(percent)) return undefined
  const window: CodexWindow = {
    label,
    remainingPercent: Math.min(100, Math.max(0, 100 - percent)),
  }
  if (typeof record.resetsAt === "string") {
    const resetMs = Date.parse(record.resetsAt)
    if (Number.isFinite(resetMs)) window.resetsAt = resetMs / 1_000
  }
  return window
}

export function parseOpenCodeUsage(value: unknown): CodexWindow[] | undefined {
  const usage = asRecord(asRecord(value)?.usage)
  if (!usage) return undefined
  const windows: CodexWindow[] = []
  for (const [field, label] of [["rolling", "5h"], ["weekly", "Weekly"], ["monthly", "Monthly"]] as const) {
    const window = parseWindow(usage[field], label)
    if (window) windows.push(window)
  }
  return windows
}

function httpError(status: number): OpenCodeError {
  const kind: OpenCodeErrorKind =
    status === 401
      ? "unauthorized"
      : status === 403
        ? "forbidden"
        : status === 429
          ? "rate-limited"
          : status >= 500
            ? "server"
            : "http"
  return new OpenCodeError(kind, `OpenCode usage request failed with HTTP ${status}`, { status })
}

export async function fetchOpenCodeUsage(token: string, options: FetchOpenCodeUsageOptions = {}): Promise<CodexWindow[]> {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 5_000
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "")

  if (options.signal?.aborted) throw new OpenCodeError("aborted", "OpenCode usage request was aborted")

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  options.signal?.addEventListener("abort", onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(`${baseUrl}/usage`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: controller.signal,
      redirect: "error",
    })
    if (!response.ok) throw httpError(response.status)

    const contentLength = Number(response.headers.get("content-length"))
    if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
      throw new OpenCodeError("invalid-response", "OpenCode returned an unexpected usage response")
    }

    let body: unknown
    if (typeof response.text === "function") {
      const text = await response.text()
      if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
        throw new OpenCodeError("invalid-response", "OpenCode returned an unexpected usage response")
      }
      try {
        body = JSON.parse(text)
      } catch (cause) {
        throw new OpenCodeError("invalid-response", "OpenCode returned invalid JSON", { cause })
      }
    } else {
      try {
        body = await response.json()
      } catch (cause) {
        throw new OpenCodeError("invalid-response", "OpenCode returned invalid JSON", { cause })
      }
    }
    const windows = parseOpenCodeUsage(body)
    if (!windows?.length) {
      throw new OpenCodeError("invalid-response", "OpenCode returned an unexpected usage response")
    }
    return windows
  } catch (error) {
    if (error instanceof OpenCodeError) throw error
    if (options.signal?.aborted) {
      throw new OpenCodeError("aborted", "OpenCode usage request was aborted", { cause: error })
    }
    if (controller.signal.aborted) {
      throw new OpenCodeError("timeout", `OpenCode usage request timed out after ${timeoutMs}ms`, { cause: error })
    }
    throw new OpenCodeError("network", "OpenCode usage request failed", { cause: error })
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener("abort", onAbort)
  }
}

export async function readOpenCodeUsage(options: ReadOpenCodeUsageOptions = {}): Promise<OpenCodeUsage> {
  if (options.signal?.aborted) return { status: "aborted" }
  const explicit = options.token?.trim()
  let token = explicit
  if (!token) {
    let resolved: OpenCodeTokenResolution
    try {
      resolved = await resolveOpenCodeToken(options)
    } catch {
      return { status: "unavailable" }
    }
    if (resolved.status !== "ready") return { status: resolved.status }
    token = resolved.token
  }
  try {
    const windows = await fetchOpenCodeUsage(token, options)
    return windows.length ? { status: "ready", windows } : { status: "unavailable" }
  } catch (error) {
    if (error instanceof OpenCodeError) {
      if (error.kind === "unauthorized") return { status: "reconnect" }
      if (error.kind === "forbidden") return { status: "forbidden" }
      if (error.kind === "aborted") return { status: "aborted" }
    }
    return { status: "unavailable" }
  }
}

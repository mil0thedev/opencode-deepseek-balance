/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"

import { TextBuffer, TextBufferView } from "@opentui/core"
import { For, createSignal } from "solid-js"
import {
  BalanceError,
  fetchBalance,
  formatMoney,
  isBalanceCache,
  primaryEntry,
  resolveApiKey,
  type Balance,
  type BalanceCache,
  type BalanceErrorKind,
} from "./balance.js"
import { readCodexAliasAccounts, readCodexUsage, type CodexUsage, type CodexWindow } from "./codex.js"
import { readOpenCodeUsage, type OpenCodeUsage, type ReadOpenCodeUsageOptions } from "./opencode.js"
import {
  billingState,
  countdown,
  formatChangeTime,
  holidayCalendarStatus,
  holidayFor,
  nextPeakChange,
} from "./peak.js"
import { retryDelay } from "./retry.js"
import { readPluginVersion } from "./version.js"

const REFRESH_MS = 60_000
const REFRESH_JITTER_MS = 5_000
const CLOCK_MS = 30_000
const CODEX_REFRESH_MS = 60_000
const OPENCODE_REFRESH_MS = 60_000
const OPENCODE_TITLE = "OpenCode Usage"
const ALIAS_CACHE_MS = 30_000
const STORAGE_KEY = "balance"
const LABEL_WIDTH = 10
const CODEX_LABEL_WIDTH = 7
const CODEX_BAR_WIDTH = 10
const CODEX_GAP = 1
const CODEX_TITLE = "Codex Usage"
const CODEX_ALIAS_WIDTH = 12
const CODEX_HEADER_WIDTH = 32
const CODEX_HEADER_CHROME_WIDTH = 5 // Two arrows and three gaps.
const SWITCH_VIEW_COMMAND = "deepseek-balance.switch-view"
const RENAME_CODEX_ALIAS_COMMAND = "deepseek-balance.codex-alias"

type ViewState =
  | { status: "loading" }
  | { status: "ready"; balance: Balance; updatedAt: number }
  | { status: "stale"; balance: Balance; updatedAt: number; error?: BalanceError }
  | { status: "error"; error: BalanceError }

type CacheStore = {
  cache: BalanceCache | null
}

type AliasStore = { aliases: Record<string, string> }
const estimatedLabelWidth = (label: string) => [...label].reduce((width, char) => width + (char <= "\x7e" ? 1 : 2), 0)

function labelWidth(label: string, renderer: Context["renderer"] | undefined): number {
  if (!renderer || /^[\x20-\x7e]*$/.test(label)) return estimatedLabelWidth(label)
  const buffer = TextBuffer.create(renderer.widthMethod, renderer.nativeScene)
  try {
    buffer.setText(label)
    const view = TextBufferView.create(buffer)
    try {
      return view.measureForDimensions(0, 0)?.widthColsMax ?? estimatedLabelWidth(label)
    } finally {
      view.destroy()
    }
  } finally {
    buffer.destroy()
  }
}

function formatAge(updatedAt: number, now: Date): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - updatedAt) / 1_000))
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function errorLabel(error: BalanceError): string {
  const labels: Record<BalanceErrorKind, string> = {
    "no-key": "no key",
    unauthorized: "invalid key",
    insufficient: "insufficient",
    "rate-limited": "rate limited",
    network: "network error",
    timeout: "timeout",
    server: "API error",
    http: error.status ? `HTTP ${error.status}` : "HTTP error",
    "invalid-response": "bad response",
    aborted: "cancelled",
  }
  return labels[error.kind]
}

function quotaBar(window: CodexWindow): string {
  const filled = Math.round(window.remainingPercent * CODEX_BAR_WIDTH / 100)
  return `${"▪".repeat(filled)}${"▫".repeat(CODEX_BAR_WIDTH - filled)}`
}

function quotaReset(window: CodexWindow | undefined, now: Date, variant: "codex" | "opencode" = "codex") {
  if (window?.resetsAt === undefined) return
  const reset = new Date(window.resetsAt * 1_000)
  if (reset <= now) return { remaining: "passed", next: undefined }
  let next: string
  if (window.label === "Monthly") {
    next = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(reset)
  } else if (window.label === "30 Days") {
    next = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(reset).replace(",", "")
  } else if (window.label === "Weekly" && variant === "opencode") {
    next = new Intl.DateTimeFormat("en-GB", { weekday: "short" }).format(reset)
  } else {
    next = formatChangeTime(reset, now, { locale: "en-GB" })
  }
  return { remaining: countdown(reset, now), next }
}

function CodexQuota(props: {
  usage: CodexUsage | OpenCodeUsage | undefined
  now: Date
  theme: Context["theme"]
  accent?: string | Context["theme"]["text"]["muted"]
  variant?: "codex" | "opencode"
}) {
  const windows = () => props.usage?.status === "ready" ? props.usage.windows : []
  const resetRows = () => {
    const quota = windows()
    const now = props.now
    const variant = props.variant ?? "codex"
    const { warning, success } = props.theme.text.feedback
    const resets = quota.map((window) => quotaReset(window, now, variant))
    if (!resets.some((reset) => reset)) return []
    const rows = [{
      label: "Reset", values: resets.map((reset) => reset?.remaining ?? "—"), color: warning.base,
    }]
    if (resets.some((reset) => reset?.next)) {
      rows.push({
        label: "→ Next", values: resets.map((reset) => reset?.next ?? "—"), color: success.base,
      })
    }
    if (variant === "opencode") {
      return rows.map(({ label, values, color }) => ({ label, detail: values.join(" · "), color }))
    }
    const widths = quota.map((_window, index) => Math.max(...rows.map((row) => row.values[index].length)))
    return rows.map(({ label, values, color }) => ({
      label,
      detail: values.map((value, index) => index < values.length - 1 ? value.padEnd(widths[index]) : value).join(" · "),
      color,
    }))
  }
  const status = () => {
    if ((props.variant ?? "codex") === "opencode") {
      switch (props.usage?.status) {
        case "missing": return "No OpenCode credentials"
        case "reconnect": return "Reconnect OpenCode"
        case "forbidden": return "No OpenCode Go plan"
        case undefined: return "Checking quota…"
        default: return "Quota unavailable"
      }
    }
    switch (props.usage?.status) {
      case "missing": return "Install oc-codex-multi-auth"
      case "login": return "No Codex accounts"
      case "ready": return "No 5h or weekly quota"
      case undefined: return "Checking quota…"
      default: return "Quota unavailable"
    }
  }
  return (
    <>
      <For each={windows()} fallback={<text fg={props.theme.text.muted}>{status()}</text>}>
        {(window) => (
          <box flexDirection="row" gap={CODEX_GAP} flexShrink={0}>
            <text fg={props.theme.text.muted} width={CODEX_LABEL_WIDTH} flexShrink={0}>
              {window.label === "5h" ? "5 Hours" : window.label}
            </text>
            <text fg={props.accent ?? props.theme.text.feedback.info.base} width={CODEX_BAR_WIDTH} flexShrink={0} opacity={props.accent ? 0.8 : 1}>
              {quotaBar(window)}
            </text>
            <text fg={props.accent ?? props.theme.text.feedback.info.base} opacity={props.accent ? 0.8 : 1}>
              {window.remainingPercent}% left
            </text>
          </box>
        )}
      </For>
      <For each={resetRows()}>
        {(row) => (
          <box flexDirection="row" gap={CODEX_GAP} flexShrink={0}>
            <text fg={row.color} width={CODEX_LABEL_WIDTH} flexShrink={0}>
              {row.label}
            </text>
            <text fg={props.theme.text.muted}>{row.detail}</text>
          </box>
        )}
      </For>
    </>
  )
}

/**
 * Starts the sidebar widget. Only the TUI entrypoint calls this function; the
 * server entrypoint stays a no-op and never imports this module statically.
 */
export const start = (
  context: Context,
  readUsage = readCodexUsage,
  readAliasAccounts = readCodexAliasAccounts,
  readOpenCode: (options?: ReadOpenCodeUsageOptions) => Promise<OpenCodeUsage> =
    (options = {}) => readOpenCodeUsage({ ...options, client: context.client }),
) => {
  const version = readPluginVersion()
  const [stored, updateStored] = context.storage.store<CacheStore>(STORAGE_KEY, {
    initial: { cache: null },
  })
  const cached = stored.cache
  const [aliasStore, updateAliases] = context.storage.store<AliasStore>("codex-aliases", { initial: { aliases: {} } })
  const initial: ViewState = isBalanceCache(cached)
    ? { status: "stale", balance: cached.balance, updatedAt: cached.updatedAt }
    : { status: "loading" }

  const [state, setState] = createSignal<ViewState>(initial)
  const [now, setNow] = createSignal(new Date())
  type Quota = Awaited<ReturnType<typeof readCodexUsage>>
  const [quotaState, setQuotaState] = createSignal<{ view: number; quota?: Quota }>({ view: 0 })
  const view = () => quotaState().view
  const quota = () => quotaState().quota
  const setQuota = (next: Quota) => {
    const lastView = (next.status === "ready" ? Math.max(1, next.accounts.length) : 1) + 1
    setQuotaState((previous) => ({ view: Math.min(previous.view, lastView), quota: next }))
  }
  const [openCodeState, setOpenCodeState] = createSignal<{ usage?: OpenCodeUsage }>({})
  const openCodeUsage = () => openCodeState().usage
  const codexSlots = () => {
    const current = quota()
    return current?.status === "ready" ? Math.max(1, current.accounts.length) : 1
  }
  const opencodeViewIndex = () => codexSlots() + 1
  const opencodeView = () => view() === opencodeViewIndex()
  const quotaView = () => view() !== 0
  const codexView = () => quotaView() && !opencodeView()
  const accounts = () => {
    const current = quota()
    return current?.status === "ready" ? current.accounts : []
  }
  const account = () => accounts()[view() - 1]
  const aliasFor = (id?: string) => id ? aliasStore.aliases?.[id] : undefined
  const accountLabel = (account: { id?: string; label: string }) => aliasFor(account.id) ?? account.label
  const usageTitle = () => {
    if (!quotaView()) return "DeepSeek Usage"
    if (opencodeView()) return OPENCODE_TITLE
    const selected = account()
    const pool = accounts()
    if (!selected) return CODEX_TITLE
    const alias = aliasFor(selected.id)
    if (pool.length === 1 && !alias) return CODEX_TITLE
    const label = accountLabel(selected)
    // The 12-column budget fits the header for aliases and for fallback names like "Account 10".
    return labelWidth(label, context.renderer) > CODEX_ALIAS_WIDTH || pool.some((other) => other !== selected && accountLabel(other) === label)
      ? `${CODEX_TITLE} #${view()}` : `${CODEX_TITLE} · ${label}`
  }
  const showHeaderStatus = () => !quotaView() || Boolean(version &&
    labelWidth(usageTitle(), context.renderer) + CODEX_HEADER_CHROME_WIDTH + version.length <= CODEX_HEADER_WIDTH)
  const usage = (): CodexUsage | undefined => {
    const current = quota()
    return current?.status === "ready" ? account()?.usage ?? { status: "unavailable" } : current
  }
  let quotaController: AbortController | undefined
  let openCodeController: AbortController | undefined
  let aliasController: AbortController | undefined
  // In-memory only: the pool carries email addresses, so it is never persisted to storage.
  type AliasPool = Awaited<ReturnType<typeof readCodexAliasAccounts>>
  let aliasCache: { pool: Extract<AliasPool, { status: "ready" }>; fetchedAt: number } | undefined
  let aliasRefreshController: AbortController | undefined
  let aliasRefreshPromise: Promise<void> | undefined
  let reloadAliases = false
  let quotaExpiresAt = 0
  let openCodeExpiresAt = 0
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let clockTimer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined
  let inFlight: Promise<BalanceError | undefined> | undefined
  let attempt = 0

  const refreshQuota = async () => {
    if (disposed || !codexView() || quotaController || Date.now() < quotaExpiresAt) return
    const controller = new AbortController()
    quotaController = controller
    try {
      const identifyAccounts = Object.keys(aliasStore.aliases ?? {}).length > 0
      const result = await readUsage({ signal: controller.signal, identifyAccounts })
      if (!disposed && result.status !== "aborted") setQuota(result)
    } catch {
      if (!disposed) setQuota({ status: "unavailable" })
    } finally {
      quotaExpiresAt = Date.now() + CODEX_REFRESH_MS
      quotaController = undefined
      if (reloadAliases) {
        reloadAliases = false
        quotaExpiresAt = 0
        void refreshQuota()
      }
    }
  }

  const refreshOpenCode = async () => {
    if (disposed || !opencodeView() || openCodeController || Date.now() < openCodeExpiresAt) return
    const controller = new AbortController()
    openCodeController = controller
    try {
      const result = await readOpenCode({ signal: controller.signal })
      if (!disposed && result.status !== "aborted") setOpenCodeState({ usage: result })
    } catch {
      if (!disposed) setOpenCodeState({ usage: { status: "unavailable" } })
    } finally {
      openCodeExpiresAt = Date.now() + OPENCODE_REFRESH_MS
      openCodeController = undefined
    }
  }

  const switchView = () => {
    if (disposed) return
    const lastView = opencodeViewIndex()
    setQuotaState((previous) => ({ ...previous, view: previous.view < lastView ? previous.view + 1 : 0 }))
    void refreshQuota()
    void refreshOpenCode()
  }

  const cacheAliasPool = (pool: AliasPool) => {
    // Only a ready pool with accounts is cacheable; non-ready and empty pools
    // must never replace (or become) the cached picker list.
    if (pool.status === "ready" && pool.accounts.length) {
      aliasCache = { pool, fetchedAt: Date.now() }
    }
  }

  const refreshAliasCache = () => {
    if (disposed || aliasRefreshPromise) return aliasRefreshPromise
    const refreshController = new AbortController()
    aliasRefreshController = refreshController
    const refreshPromise = (async () => {
      try {
        const pool = await readAliasAccounts({ signal: refreshController.signal })
        if (disposed || refreshController.signal.aborted) return
        cacheAliasPool(pool)
      } catch {
        // A failed background refresh keeps the previous good pool.
      } finally {
        if (aliasRefreshController === refreshController) {
          aliasRefreshController = undefined
          aliasRefreshPromise = undefined
        }
      }
    })()
    aliasRefreshPromise = refreshPromise
    return refreshPromise
  }

  const renameCodexAlias = async () => {
    if (disposed || aliasController) return
    const controller = new AbortController()
    aliasController = controller
    const dialog = context.ui.dialog
    const alert = (message: string) => dialog.alert({ title: "Rename Codex alias", message })
    try {
      let pool: AliasPool
      if (aliasCache) {
        // Stale-while-revalidate: serve the cached pool immediately and refresh
        // in the background only once it is older than the TTL.
        pool = aliasCache.pool
        if (Date.now() - aliasCache.fetchedAt >= ALIAS_CACHE_MS) void refreshAliasCache()
      } else {
        // Cold start: the dialog API has no dedicated loading state, so read first
        // and only then open the picker. The await does not block the render loop,
        // and warming on first use (instead of at startup) keeps this deterministic
        // and avoids spawning the account CLI when the picker is never opened.
        pool = await readAliasAccounts({ signal: controller.signal })
        if (disposed || pool.status === "aborted") return
        cacheAliasPool(pool)
      }
      if (disposed || pool.status === "aborted") return
      if (pool.status === "missing") return await alert("Install oc-codex-multi-auth and make it available on PATH.")
      if (pool.status === "login") return await alert("No Codex accounts are configured in the pool.")
      if (pool.status !== "ready") return await alert("Could not read the Codex account pool.")
      if (!pool.accounts.length) return await alert("Could not identify an account by a unique email in a complete pool report.")
      const id = await dialog.select({ title: "Choose a Codex account", options: pool.accounts.map((account) => ({
        value: account.id, title: accountLabel(account), description: account.email,
      })) })
      if (disposed || !id || !pool.accounts.some((account) => account.id === id)) return
      const input = await dialog.prompt({ title: "Codex alias", description: `Use a short name (up to ${CODEX_ALIAS_WIDTH} columns).`, value: aliasFor(id) })
      if (disposed || input === undefined) return
      const alias = input.trim()
      if (!alias) {
        await updateAliases((draft) => { delete draft.aliases?.[id] })
        return
      }
      if (/[@\p{C}\p{Zl}\p{Zp}]/u.test(alias) || labelWidth(alias, context.renderer) > CODEX_ALIAS_WIDTH) {
        return await alert(`Enter an alias up to ${CODEX_ALIAS_WIDTH} columns without an email address or control characters.`)
      }
      // A complete picker report can still yield a partial quota report with no identities.
      // Never trust identities already on screen: revalidate against a fresh report before saving.
      const identifiedQuota = await readUsage({ signal: controller.signal, identifyAccounts: true })
      if (disposed || identifiedQuota.status === "aborted") return
      if (identifiedQuota.status !== "ready" || !identifiedQuota.accounts.some((account) => account.id === id)) {
        return await alert("Could not match this account to the quota report. Its alias was not saved.")
      }
      await updateAliases((draft) => { (draft.aliases ??= {})[id] = alias })
      if (disposed) return
      if (quotaController) reloadAliases = true
      else {
        setQuota(identifiedQuota)
        quotaExpiresAt = Date.now() + CODEX_REFRESH_MS
      }
    } catch {
      if (!disposed) await alert("Could not rename the Codex alias.")
    } finally {
      aliasController = undefined
    }
  }

  context.keymap.layer(() => ({
    bindings: [SWITCH_VIEW_COMMAND],
    commands: [{
      id: SWITCH_VIEW_COMMAND,
      title: "Switch usage view",
      bind: "alt+u",
      palette: true,
      run: switchView,
    }],
  }))

  context.keymap.layer(() => ({
    mode: "global",
    commands: [{
      id: RENAME_CODEX_ALIAS_COMMAND,
      title: "Rename Codex alias",
      group: "Deepseek Usage",
      palette: true,
      slash: { name: "codex-alias" },
      run: renameCodexAlias,
    }],
  }))

  const setFailure = (error: BalanceError) => {
    setState((previous) => {
      if (previous.status === "ready" || previous.status === "stale") {
        return {
          status: "stale",
          balance: previous.balance,
          updatedAt: previous.updatedAt,
          error,
        }
      }
      return { status: "error", error }
    })
  }

  const refresh = async (): Promise<BalanceError | undefined> => {
    if (inFlight) return inFlight

    const resolved = resolveApiKey()
    if (!resolved) {
      const error = new BalanceError("no-key", "No DeepSeek API key configured")
      setFailure(error)
      return error
    }

    const requestController = new AbortController()
    controller = requestController
    const request = (async () => {
      try {
        const balance = await fetchBalance(resolved.key, { signal: requestController.signal })
        if (disposed) return
        const updatedAt = Date.now()
        setState({ status: "ready", balance, updatedAt })
        const cache: BalanceCache = { balance, updatedAt }
        void updateStored((draft) => {
          draft.cache = cache
        }).catch(() => {
          // The cache is an optimization; a write failure must not hide a valid balance.
        })
        return
      } catch (error) {
        const balanceError =
          error instanceof BalanceError
            ? error
            : new BalanceError("network", "Unexpected balance error", { cause: error })
        if (disposed || balanceError.kind === "aborted") return balanceError
        setFailure(balanceError)
        return balanceError
      }
    })()

    inFlight = request
    try {
      return await request
    } finally {
      if (inFlight === request) inFlight = undefined
      if (controller === requestController) controller = undefined
    }
  }

  const scheduleNext = (error?: BalanceError) => {
    if (disposed) return
    let delay: number
    if (error) {
      attempt += 1
      delay = retryDelay(error.kind, { attempt, retryAfterMs: error.retryAfterMs })
    } else {
      attempt = 0
      delay = REFRESH_MS + Math.floor(Math.random() * REFRESH_JITTER_MS)
    }
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void runRefresh(), delay)
  }

  const runRefresh = async () => {
    if (disposed) return
    if (inFlight) {
      await inFlight
      return
    }
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    let error: BalanceError | undefined
    try {
      error = await refresh()
    } catch (cause) {
      error = new BalanceError("network", "Unexpected refresh error", { cause })
      setFailure(error)
    }
    if (disposed || error?.kind === "aborted") return
    scheduleNext(error)
  }

  const tick = () => {
    if (disposed) return
    const current = new Date()
    setNow(current)
    void refreshQuota()
    void refreshOpenCode()
    const change = nextPeakChange(current)
    const untilChange = change ? change.getTime() - current.getTime() : CLOCK_MS
    const delay = Math.max(250, Math.min(CLOCK_MS, untilChange + 100))
    clockTimer = setTimeout(tick, delay)
  }

  void runRefresh()
  clockTimer = setTimeout(tick, CLOCK_MS)
  const offIdle = context.data.on("session.idle", () => void runRefresh())

  const unregister = context.ui.slot({
    append: "sidebar.footer",
    render: () => {
      const theme = context.theme

      const statusColor = () => {
        const current = state()
        if (current.status === "error") return theme.text.feedback.error.base
        if (current.status === "stale" && current.error) return theme.text.feedback.warning.base
        return theme.text.muted
      }

      const statusText = () => {
        const current = state()
        if (current.status === "loading") return "checking…"
        if (current.status === "error") return "retrying"
        const age = formatAge(current.updatedAt, now())
        if (current.status === "stale") {
          return current.error ? `${errorLabel(current.error)} · ${age}` : `cached · ${age}`
        }
        return version ? `${version}` : `updated ${age}`
      }

      const balanceText = () => {
        const current = state()
        if (current.status === "loading") return "…"
        if (current.status === "error") return errorLabel(current.error)
        if (!current.balance.isAvailable) return "insufficient"
        const entry = primaryEntry(current.balance)
        return entry ? formatMoney(entry.total, entry.currency) : "n/a"
      }

      const balanceColor = () => {
        const current = state()
        if (current.status === "loading") return theme.text.muted
        if (current.status === "error") return theme.text.feedback.error.base
        if (!current.balance.isAvailable) return theme.text.feedback.error.base
        if (current.status === "stale") return theme.text.feedback.warning.base
        return theme.text.feedback.success.base
      }

      const billing = () => billingState(now())
      const holiday = () => holidayFor(now())
      const peakLabel = () => {
        if (billing() === "peak") return "Peak"
        if (billing() === "holiday") return holiday()?.provisional ? "Holiday*" : "Holiday"
        return "Off-peak"
      }
      const peakColor = () =>
        billing() === "peak" ? theme.text.feedback.warning.base : theme.text.feedback.success.base
      const price = () => {
        const mode = billing()
        return mode === "peak" ? "2× rate" : mode === "holiday" ? "off-peak all day" : "50% off"
      }
      const next = () => {
        const change = nextPeakChange(now())
        if (!change) return undefined
        const peak = billingState(change) === "peak"
        return {
          label: peak ? "→ Peak" : "→ Off-peak",
          color: peak ? theme.text.feedback.warning.base : theme.text.feedback.success.base,
          detail: `${countdown(change, now())} · ${formatChangeTime(change, now())}`,
        }
      }
      const calendarNote = () => {
        const status = holidayCalendarStatus(now())
        if (status === "missing") return "holiday calendar outdated"
        if (status === "provisional" && billing() === "holiday") return "holiday dates provisional"
        return undefined
      }

      const deepSeekRows = () => (
        <>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <text fg={theme.text.muted} width={LABEL_WIDTH}>
              Balance
            </text>
            <text fg={balanceColor()}>{balanceText()}</text>
          </box>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <text fg={peakColor()} width={LABEL_WIDTH}>
              {peakLabel()}
            </text>
            <text fg={theme.text.muted}>{price()}</text>
          </box>
          {(() => {
            const change = next()
            if (!change) return null
            return (
              <box flexDirection="row" gap={1} flexShrink={0}>
                <text fg={change.color} width={LABEL_WIDTH}>
                  {change.label}
                </text>
                <text fg={theme.text.muted}>{change.detail}</text>
              </box>
            )
          })()}
          {calendarNote() ? (
            <text fg={theme.text.feedback.warning.base} opacity={0.8}>
              {calendarNote()}
            </text>
          ) : null}
        </>
      )

      const arrow = (label: string) => (
        <text
          fg="#ffffff"
          selectable={false}
          onMouseUp={(event) => { if (event.button === 0) switchView() }}
        >
          {label}
        </text>
      )

      return (
        <box flexDirection="column" flexShrink={0}>
          <box flexDirection="row" gap={1} flexShrink={0}>
            {arrow("‹")}
            <text fg={theme.text.base}>
              <strong>{usageTitle()}</strong>
            </text>
            {arrow("›")}
            {showHeaderStatus() ? (
              <text fg={quotaView() ? theme.text.muted : statusColor()} opacity={0.7} selectable={false}>
                {quotaView() ? version : statusText()}
              </text>
            ) : null}
          </box>
          {opencodeView()
            ? <CodexQuota usage={openCodeUsage()} now={now()} theme={theme} accent={theme.text.action.primary.base} variant="opencode" />
            : codexView() ? <CodexQuota usage={usage()} now={now()} theme={theme} /> : deepSeekRows()}
        </box>
      )
    },
  })

  return () => {
    disposed = true
    if (timer) clearTimeout(timer)
    if (clockTimer) clearTimeout(clockTimer)
    controller?.abort()
    quotaController?.abort()
    openCodeController?.abort()
    aliasController?.abort()
    aliasRefreshController?.abort()
    offIdle()
    unregister()
  }
}

export default Plugin.define({
  id: "deepseek-balance",
  setup: (context) => start(context),
})

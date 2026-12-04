import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { memo as _$memo } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { effect as _$effect } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { createComponent as _$createComponent } from "@opentui/solid";
/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import { For, createSignal } from "solid-js";
import { BalanceError, fetchBalance, formatMoney, isBalanceCache, primaryEntry, resolveApiKey } from "./balance.js";
import { readCodexUsage } from "./codex.js";
import { billingState, countdown, formatChangeTime, holidayCalendarStatus, holidayFor, nextPeakChange } from "./peak.js";
import { retryDelay } from "./retry.js";
import { readPluginVersion } from "./version.js";
const REFRESH_MS = 60_000;
const REFRESH_JITTER_MS = 5_000;
const CLOCK_MS = 30_000;
const CODEX_REFRESH_MS = 60_000;
const STORAGE_KEY = "balance";
const LABEL_WIDTH = 10;
const CODEX_LABEL_WIDTH = 7;
const CODEX_BAR_WIDTH = 10;
const CODEX_GAP = 1;
const SWITCH_VIEW_COMMAND = "deepseek-balance.switch-view";
function formatAge(updatedAt, now) {
  const seconds = Math.max(0, Math.floor((now.getTime() - updatedAt) / 1_000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
function errorLabel(error) {
  const labels = {
    "no-key": "no key",
    unauthorized: "invalid key",
    insufficient: "insufficient",
    "rate-limited": "rate limited",
    network: "network error",
    timeout: "timeout",
    server: "API error",
    http: error.status ? `HTTP ${error.status}` : "HTTP error",
    "invalid-response": "bad response",
    aborted: "cancelled"
  };
  return labels[error.kind];
}
function quotaBar(window) {
  const filled = Math.round(window.remainingPercent * CODEX_BAR_WIDTH / 100);
  return `${"▪".repeat(filled)}${"▫".repeat(CODEX_BAR_WIDTH - filled)}`;
}
function quotaReset(window, now) {
  if (window?.resetsAt === undefined) return;
  const reset = new Date(window.resetsAt * 1_000);
  if (reset <= now) return {
    remaining: "passed",
    next: undefined
  };
  return {
    remaining: countdown(reset, now),
    next: formatChangeTime(reset, now, {
      locale: "en-GB"
    })
  };
}
function CodexQuota(props) {
  const windows = () => props.usage?.status === "ready" ? props.usage.windows : [];
  const resetRows = () => {
    const quota = windows();
    const now = props.now;
    const hourly = quotaReset(quota.find(window => window.label === "5h"), now);
    const weekly = quotaReset(quota.find(window => window.label === "Weekly"), now);
    if (!hourly && !weekly) return [];
    const {
      warning,
      success
    } = props.theme.text.feedback;
    const rows = [{
      label: "Reset",
      left: hourly?.remaining ?? "—",
      right: weekly?.remaining ?? "—",
      color: warning.base
    }];
    if (hourly?.next || weekly?.next) {
      rows.push({
        label: "→ Next",
        left: hourly?.next ?? "—",
        right: weekly?.next ?? "—",
        color: success.base
      });
    }
    const width = Math.max(...rows.map(row => row.left.length));
    return rows.map(({
      label,
      left,
      right,
      color
    }) => ({
      label,
      detail: `${left.padEnd(width)} · ${right}`,
      color
    }));
  };
  const status = () => {
    switch (props.usage?.status) {
      case "missing":
        return "Install Codex CLI";
      case "login":
        return "Sign in: codex login";
      case "ready":
        return "No 5h or weekly quota";
      case undefined:
        return "Checking quota…";
      default:
        return "Quota unavailable";
    }
  };
  return [_$createComponent(For, {
    get each() {
      return windows();
    },
    get fallback() {
      return (() => {
        var _el$ = _$createElement("text");
        _$insert(_el$, status);
        _$effect(_$p => _$setProp(_el$, "fg", props.theme.text.muted, _$p));
        return _el$;
      })();
    },
    children: window => (() => {
      var _el$2 = _$createElement("box"),
        _el$3 = _$createElement("text"),
        _el$4 = _$createElement("text"),
        _el$5 = _$createElement("text"),
        _el$6 = _$createTextNode(`% left`);
      _$insertNode(_el$2, _el$3);
      _$insertNode(_el$2, _el$4);
      _$insertNode(_el$2, _el$5);
      _$setProp(_el$2, "flexDirection", "row");
      _$setProp(_el$2, "gap", 1);
      _$setProp(_el$2, "flexShrink", 0);
      _$setProp(_el$3, "width", 7);
      _$setProp(_el$3, "flexShrink", 0);
      _$insert(_el$3, (() => {
        var _c$ = _$memo(() => window.label === "5h");
        return () => _c$() ? "5 Hours" : window.label;
      })());
      _$setProp(_el$4, "width", 10);
      _$setProp(_el$4, "flexShrink", 0);
      _$insert(_el$4, () => quotaBar(window));
      _$insertNode(_el$5, _el$6);
      _$insert(_el$5, () => window.remainingPercent, _el$6);
      _$effect(_p$ => {
        var _v$ = props.theme.text.muted,
          _v$2 = props.theme.text.feedback.info.base,
          _v$3 = props.theme.text.feedback.info.base;
        _v$ !== _p$.e && (_p$.e = _$setProp(_el$3, "fg", _v$, _p$.e));
        _v$2 !== _p$.t && (_p$.t = _$setProp(_el$4, "fg", _v$2, _p$.t));
        _v$3 !== _p$.a && (_p$.a = _$setProp(_el$5, "fg", _v$3, _p$.a));
        return _p$;
      }, {
        e: undefined,
        t: undefined,
        a: undefined
      });
      return _el$2;
    })()
  }), _$createComponent(For, {
    get each() {
      return resetRows();
    },
    children: row => (() => {
      var _el$7 = _$createElement("box"),
        _el$8 = _$createElement("text"),
        _el$9 = _$createElement("text");
      _$insertNode(_el$7, _el$8);
      _$insertNode(_el$7, _el$9);
      _$setProp(_el$7, "flexDirection", "row");
      _$setProp(_el$7, "gap", 1);
      _$setProp(_el$7, "flexShrink", 0);
      _$setProp(_el$8, "width", 7);
      _$setProp(_el$8, "flexShrink", 0);
      _$insert(_el$8, () => row.label);
      _$insert(_el$9, () => row.detail);
      _$effect(_p$ => {
        var _v$4 = row.color,
          _v$5 = props.theme.text.muted;
        _v$4 !== _p$.e && (_p$.e = _$setProp(_el$8, "fg", _v$4, _p$.e));
        _v$5 !== _p$.t && (_p$.t = _$setProp(_el$9, "fg", _v$5, _p$.t));
        return _p$;
      }, {
        e: undefined,
        t: undefined
      });
      return _el$7;
    })()
  })];
}

/**
 * Starts the sidebar widget. Only the TUI entrypoint calls this function; the
 * server entrypoint stays a no-op and never imports this module statically.
 */
export const start = (context, readUsage = readCodexUsage) => {
  const version = readPluginVersion();
  const [stored, updateStored] = context.storage.store(STORAGE_KEY, {
    initial: {
      cache: null
    }
  });
  const cached = stored.cache;
  const initial = isBalanceCache(cached) ? {
    status: "stale",
    balance: cached.balance,
    updatedAt: cached.updatedAt
  } : {
    status: "loading"
  };
  const [state, setState] = createSignal(initial);
  const [now, setNow] = createSignal(new Date());
  const [codexView, setCodexView] = createSignal(false);
  const [usage, setUsage] = createSignal();
  let quotaController;
  let quotaExpiresAt = 0;
  let disposed = false;
  let timer;
  let clockTimer;
  let controller;
  let inFlight;
  let attempt = 0;
  const refreshQuota = async () => {
    if (disposed || !codexView() || quotaController || Date.now() < quotaExpiresAt) return;
    const controller = new AbortController();
    quotaController = controller;
    try {
      const result = await readUsage({
        signal: controller.signal
      });
      if (!disposed && result.status !== "aborted") setUsage(result);
    } catch {
      if (!disposed) setUsage({
        status: "unavailable"
      });
    } finally {
      quotaExpiresAt = Date.now() + CODEX_REFRESH_MS;
      quotaController = undefined;
    }
  };
  const switchView = () => {
    if (disposed) return;
    setCodexView(previous => !previous);
    void refreshQuota();
  };
  context.keymap.layer(() => ({
    bindings: [SWITCH_VIEW_COMMAND],
    commands: [{
      id: SWITCH_VIEW_COMMAND,
      title: "Switch usage view",
      bind: "alt+u",
      palette: true,
      run: switchView
    }]
  }));
  const setFailure = error => {
    setState(previous => {
      if (previous.status === "ready" || previous.status === "stale") {
        return {
          status: "stale",
          balance: previous.balance,
          updatedAt: previous.updatedAt,
          error
        };
      }
      return {
        status: "error",
        error
      };
    });
  };
  const refresh = async () => {
    if (inFlight) return inFlight;
    const resolved = resolveApiKey();
    if (!resolved) {
      const error = new BalanceError("no-key", "No DeepSeek API key configured");
      setFailure(error);
      return error;
    }
    const requestController = new AbortController();
    controller = requestController;
    const request = (async () => {
      try {
        const balance = await fetchBalance(resolved.key, {
          signal: requestController.signal
        });
        if (disposed) return;
        const updatedAt = Date.now();
        setState({
          status: "ready",
          balance,
          updatedAt
        });
        const cache = {
          balance,
          updatedAt
        };
        void updateStored(draft => {
          draft.cache = cache;
        }).catch(() => {
          // The cache is an optimization; a write failure must not hide a valid balance.
        });
        return;
      } catch (error) {
        const balanceError = error instanceof BalanceError ? error : new BalanceError("network", "Unexpected balance error", {
          cause: error
        });
        if (disposed || balanceError.kind === "aborted") return balanceError;
        setFailure(balanceError);
        return balanceError;
      }
    })();
    inFlight = request;
    try {
      return await request;
    } finally {
      if (inFlight === request) inFlight = undefined;
      if (controller === requestController) controller = undefined;
    }
  };
  const scheduleNext = error => {
    if (disposed) return;
    let delay;
    if (error) {
      attempt += 1;
      delay = retryDelay(error.kind, {
        attempt,
        retryAfterMs: error.retryAfterMs
      });
    } else {
      attempt = 0;
      delay = REFRESH_MS + Math.floor(Math.random() * REFRESH_JITTER_MS);
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void runRefresh(), delay);
  };
  const runRefresh = async () => {
    if (disposed) return;
    if (inFlight) {
      await inFlight;
      return;
    }
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    let error;
    try {
      error = await refresh();
    } catch (cause) {
      error = new BalanceError("network", "Unexpected refresh error", {
        cause
      });
      setFailure(error);
    }
    if (disposed || error?.kind === "aborted") return;
    scheduleNext(error);
  };
  const tick = () => {
    if (disposed) return;
    const current = new Date();
    setNow(current);
    void refreshQuota();
    const change = nextPeakChange(current);
    const untilChange = change ? change.getTime() - current.getTime() : CLOCK_MS;
    const delay = Math.max(250, Math.min(CLOCK_MS, untilChange + 100));
    clockTimer = setTimeout(tick, delay);
  };
  void runRefresh();
  clockTimer = setTimeout(tick, CLOCK_MS);
  const offIdle = context.data.on("session.idle", () => void runRefresh());
  const unregister = context.ui.slot({
    append: "sidebar.footer",
    render: () => {
      const theme = context.theme;
      const statusColor = () => {
        const current = state();
        if (current.status === "error") return theme.text.feedback.error.base;
        if (current.status === "stale" && current.error) return theme.text.feedback.warning.base;
        return theme.text.muted;
      };
      const statusText = () => {
        const current = state();
        if (current.status === "loading") return "checking…";
        if (current.status === "error") return "retrying";
        const age = formatAge(current.updatedAt, now());
        if (current.status === "stale") {
          return current.error ? `${errorLabel(current.error)} · ${age}` : `cached · ${age}`;
        }
        return version ? `${version}` : `updated ${age}`;
      };
      const balanceText = () => {
        const current = state();
        if (current.status === "loading") return "…";
        if (current.status === "error") return errorLabel(current.error);
        if (!current.balance.isAvailable) return "insufficient";
        const entry = primaryEntry(current.balance);
        return entry ? formatMoney(entry.total, entry.currency) : "n/a";
      };
      const balanceColor = () => {
        const current = state();
        if (current.status === "loading") return theme.text.muted;
        if (current.status === "error") return theme.text.feedback.error.base;
        if (!current.balance.isAvailable) return theme.text.feedback.error.base;
        if (current.status === "stale") return theme.text.feedback.warning.base;
        return theme.text.feedback.success.base;
      };
      const billing = () => billingState(now());
      const holiday = () => holidayFor(now());
      const peakLabel = () => {
        if (billing() === "peak") return "Peak";
        if (billing() === "holiday") return holiday()?.provisional ? "Holiday*" : "Holiday";
        return "Off-peak";
      };
      const peakColor = () => billing() === "peak" ? theme.text.feedback.warning.base : theme.text.feedback.success.base;
      const price = () => {
        const mode = billing();
        return mode === "peak" ? "2× rate" : mode === "holiday" ? "off-peak all day" : "50% off";
      };
      const next = () => {
        const change = nextPeakChange(now());
        if (!change) return undefined;
        const peak = billingState(change) === "peak";
        return {
          label: peak ? "→ Peak" : "→ Off-peak",
          color: peak ? theme.text.feedback.warning.base : theme.text.feedback.success.base,
          detail: `${countdown(change, now())} · ${formatChangeTime(change, now())}`
        };
      };
      const calendarNote = () => {
        const status = holidayCalendarStatus(now());
        if (status === "missing") return "holiday calendar outdated";
        if (status === "provisional" && billing() === "holiday") return "holiday dates provisional";
        return undefined;
      };
      const deepSeekRows = () => [(() => {
        var _el$0 = _$createElement("box"),
          _el$1 = _$createElement("text"),
          _el$11 = _$createElement("text");
        _$insertNode(_el$0, _el$1);
        _$insertNode(_el$0, _el$11);
        _$setProp(_el$0, "flexDirection", "row");
        _$setProp(_el$0, "gap", 1);
        _$setProp(_el$0, "flexShrink", 0);
        _$insertNode(_el$1, _$createTextNode(`Balance`));
        _$setProp(_el$1, "width", 10);
        _$insert(_el$11, balanceText);
        _$effect(_p$ => {
          var _v$6 = theme.text.muted,
            _v$7 = balanceColor();
          _v$6 !== _p$.e && (_p$.e = _$setProp(_el$1, "fg", _v$6, _p$.e));
          _v$7 !== _p$.t && (_p$.t = _$setProp(_el$11, "fg", _v$7, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$0;
      })(), (() => {
        var _el$12 = _$createElement("box"),
          _el$13 = _$createElement("text"),
          _el$14 = _$createElement("text");
        _$insertNode(_el$12, _el$13);
        _$insertNode(_el$12, _el$14);
        _$setProp(_el$12, "flexDirection", "row");
        _$setProp(_el$12, "gap", 1);
        _$setProp(_el$12, "flexShrink", 0);
        _$setProp(_el$13, "width", 10);
        _$insert(_el$13, peakLabel);
        _$insert(_el$14, price);
        _$effect(_p$ => {
          var _v$8 = peakColor(),
            _v$9 = theme.text.muted;
          _v$8 !== _p$.e && (_p$.e = _$setProp(_el$13, "fg", _v$8, _p$.e));
          _v$9 !== _p$.t && (_p$.t = _$setProp(_el$14, "fg", _v$9, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$12;
      })(), _$memo(() => {
        const change = next();
        if (!change) return null;
        return (() => {
          var _el$15 = _$createElement("box"),
            _el$16 = _$createElement("text"),
            _el$17 = _$createElement("text");
          _$insertNode(_el$15, _el$16);
          _$insertNode(_el$15, _el$17);
          _$setProp(_el$15, "flexDirection", "row");
          _$setProp(_el$15, "gap", 1);
          _$setProp(_el$15, "flexShrink", 0);
          _$setProp(_el$16, "width", 10);
          _$insert(_el$16, () => change.label);
          _$insert(_el$17, () => change.detail);
          _$effect(_p$ => {
            var _v$0 = change.color,
              _v$1 = theme.text.muted;
            _v$0 !== _p$.e && (_p$.e = _$setProp(_el$16, "fg", _v$0, _p$.e));
            _v$1 !== _p$.t && (_p$.t = _$setProp(_el$17, "fg", _v$1, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$15;
        })();
      }), _$memo(() => _$memo(() => !!calendarNote())() ? (() => {
        var _el$18 = _$createElement("text");
        _$setProp(_el$18, "opacity", 0.8);
        _$insert(_el$18, calendarNote);
        _$effect(_$p => _$setProp(_el$18, "fg", theme.text.feedback.warning.base, _$p));
        return _el$18;
      })() : null)];
      const arrow = label => (() => {
        var _el$19 = _$createElement("text");
        _$setProp(_el$19, "fg", "#ffffff");
        _$setProp(_el$19, "selectable", false);
        _$setProp(_el$19, "onMouseUp", event => {
          if (event.button === 0) switchView();
        });
        _$insert(_el$19, label);
        return _el$19;
      })();
      return (() => {
        var _el$20 = _$createElement("box"),
          _el$21 = _$createElement("box"),
          _el$22 = _$createElement("text"),
          _el$23 = _$createElement("strong");
        _$insertNode(_el$20, _el$21);
        _$setProp(_el$20, "flexDirection", "column");
        _$setProp(_el$20, "flexShrink", 0);
        _$insertNode(_el$21, _el$22);
        _$setProp(_el$21, "flexDirection", "row");
        _$setProp(_el$21, "gap", 1);
        _$setProp(_el$21, "flexShrink", 0);
        _$insert(_el$21, () => arrow("‹"), _el$22);
        _$insertNode(_el$22, _el$23);
        _$insert(_el$23, () => codexView() ? "Codex Usage" : "DeepSeek Usage");
        _$insert(_el$21, () => arrow("›"), null);
        _$insert(_el$21, (() => {
          var _c$2 = _$memo(() => !!(!codexView() || version));
          return () => _c$2() ? (() => {
            var _el$24 = _$createElement("text");
            _$setProp(_el$24, "opacity", 0.7);
            _$setProp(_el$24, "selectable", false);
            _$insert(_el$24, (() => {
              var _c$4 = _$memo(() => !!codexView());
              return () => _c$4() ? version : statusText();
            })());
            _$effect(_$p => _$setProp(_el$24, "fg", codexView() ? theme.text.muted : statusColor(), _$p));
            return _el$24;
          })() : null;
        })(), null);
        _$insert(_el$20, (() => {
          var _c$3 = _$memo(() => !!codexView());
          return () => _c$3() ? _$createComponent(CodexQuota, {
            get usage() {
              return usage();
            },
            get now() {
              return now();
            },
            theme: theme
          }) : deepSeekRows();
        })(), null);
        _$effect(_$p => _$setProp(_el$22, "fg", theme.text.base, _$p));
        return _el$20;
      })();
    }
  });
  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    if (clockTimer) clearTimeout(clockTimer);
    controller?.abort();
    quotaController?.abort();
    offIdle();
    unregister();
  };
};
export default Plugin.define({
  id: "deepseek-balance",
  setup: context => start(context)
});
//# sourceMappingURL=tui.js.map
<p align="right">
  <a href="README.es.md">Español</a> | <strong>English</strong>
</p>

<p align="center">
  <img src="assets/banner050.en.webp" alt="opencode-deepseek-balance: DeepSeek balance and peak/off-peak pricing in the OpenCode sidebar" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square"></a>
  <a href="https://opencode.ai"><img alt="OpenCode 2.x" src="https://img.shields.io/badge/opencode-2.x-111111?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/opencode-deepseek-balance"><img alt="npm" src="https://img.shields.io/npm/v/opencode-deepseek-balance?style=flat-square"></a>
</p>

<p align="center">
  <img src="https://skillicons.dev/icons?i=ts,solidjs,bun,babel,npm" alt="TypeScript, SolidJS, Bun, Babel, npm">
</p>

Monitor your remaining DeepSeek balance and check peak hours, right from the OpenCode sidebar.

DeepSeek Usage reads the balance from DeepSeek's official API and shows the current peak/off-peak billing window in the sidebar. It uses the DeepSeek credentials already configured in OpenCode, refreshes automatically, keeps the last known balance while offline, and never displays your key.

The pricing row follows DeepSeek's UTC billing windows: `01:00–04:00` and `06:00–10:00`, Monday to Friday. Weekends and Chinese public holidays are off-peak. The bundled calendar contains the official 2026 dates and provisional 2027 dates; provisional holidays are marked with `*`, and the plugin warns when the calendar has no data for the current year.

## Preview

```text
‹ DeepSeek Usage › 0.5.0
Balance    $9.98
Off-peak   50% off
→ Peak     3h 03m · 21:30
```

The `Peak` / `Off-peak` / `Holiday` row shows the current billing window and its rate. The `→` row shows the next window, how long is left until it changes, and the local time of that change in 24-hour format.

Click either arrow in the header or press **Alt+U** to cycle through DeepSeek and the Codex account quota views. This only changes what you see, not your active account or model:

```text
‹ Codex Usage › 0.5.0
5 Hours ▪▪▪▪▪▪▪▫▫▫ 70% left
Weekly  ▪▪▪▪▫▫▫▫▫▫ 40% left
Reset   2h 14m · 3d 5h
→ Next  16:30  · Sun 19:16
```

`Reset` shows the countdowns; `→ Next` shows the local reset times, with the weekday when the reset is not today. The five-hour window is on the left and the weekly window is on the right. A dash marks a missing time.

## Features

- Live balance from DeepSeek's official `GET /user/balance` endpoint.
- Peak/off-peak billing window with a countdown to the next change.
- Chinese public holiday calendar: official 2026 dates and provisional 2027 dates.
- Last known balance persisted and shown while refreshing or offline, with its age.
- Clear error states: `no key`, `invalid key`, `insufficient`, `rate limited`, `network error`, `timeout`, `API error`, `bad response`.
- Five-second request timeout, abort on plugin disposal, and one in-flight request at a time.
- Exponential backoff with jitter for transient failures and `Retry-After` support for rate limits.
- Automatic refresh every 60 seconds and after a session goes idle.
- All `balance_infos` entries are parsed; the sidebar shows the first one and the full breakdown is ready for the dashboard work in [`FUTURES.md`](FUTURES.md).

## Install

Requires OpenCode 2.x. OpenCode 1.x is not supported; install `opencode-deepseek-balance@0.3.0` if you still run 1.x.

```bash
opencode plugin add opencode-deepseek-balance
```

This adds the package to your global OpenCode configuration, and OpenCode loads its TUI entrypoint automatically. Run `/reload` if the sidebar does not update.

If you keep TUI-only plugins in `~/.config/opencode/cli.json`, add `"opencode-deepseek-balance"` to its `plugins` array instead. Do not add it to both the server configuration and `cli.json`, or the block appears twice.

If you point OpenCode at a local checkout instead of the npm package, run `npm ci` and `npm run build` first. Rebuild after changing `src/`; `dist/` is generated locally and included in the npm package, not tracked in Git.

> [!TIP]
> The process is the same on macOS, Linux, and Windows.

Make sure DeepSeek is already configured in OpenCode (`opencode auth login`) or export `DEEPSEEK_API_KEY` before starting OpenCode.

The plugin only selects credentials stored under the exact provider ID `deepseek`. If the stored record declares a credential type, it must be `api`. If there is no matching stored key, the plugin falls back to `DEEPSEEK_API_KEY`.

> [!IMPORTANT]
> The plugin sends your DeepSeek API key only to `api.deepseek.com` over HTTPS and never logs or displays it.

### Optional: Codex usage

Make the [`oc-codex-multi-auth`](https://github.com/ndycode/oc-codex-multi-auth) CLI available on `PATH` on the machine running the OpenCode terminal. The widget shows the ChatGPT subscription quota for accounts already configured in that CLI's pool, not accounts signed in to the standalone Codex CLI. If you use a per-project pool, launch OpenCode from that project so the CLI resolves the same pool.

Use an absolute `PATH` entry for the CLI. On Windows, use an npm global install and make Node.js available on `PATH` as well; the widget runs the package entry point without invoking a shell.

On demand, the widget calls `oc-codex-multi-auth limits --json` and shows the 5-hour, weekly, or 30-day windows reported for one account at a time. A 30-day window displays the local reset date and time when reported. With multiple accounts, the header shows `Codex Usage · <label>`. Long or duplicate labels use the account's position in the view list (for example, `Codex Usage #2`) so the header stays on one line. The widget reuses the pool report briefly and leaves polling and authentication to the quota source. It does not read or store OAuth credentials, install the CLI, force a live pool refresh, or switch the active account. An unavailable account does not hide the others or affect DeepSeek.

## Holiday calendar

DeepSeek bills Chinese public holidays as off-peak for the whole day. The plugin checks the holiday date in `Asia/Shanghai`, because a Chinese calendar day starts at 16:00 UTC of the previous day.

- 2026: official State Council dates.
- 2027: provisional dates until the State Council publishes the official calendar. Holidays from this year are shown as `Holiday*`.
- 2028 and later: the sidebar shows `holiday calendar outdated` until the plugin is updated.

If the calendar warning appears, update the plugin to get the latest dates. The full calendar lives in `src/peak.ts`.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The block does not appear | Confirm the package is in `opencode.json` or `cli.json`, then run `/reload`. |
| `checking…` | The first balance request is still pending; wait a few seconds. |
| `no key` | DeepSeek is not configured in OpenCode and `DEEPSEEK_API_KEY` is not set. |
| `invalid key` | The saved key was rejected. Run `opencode auth login` again or replace `DEEPSEEK_API_KEY`. |
| `insufficient` | DeepSeek reports that the balance cannot cover API calls. Top up your account. |
| `network error`, `timeout`, `API error` | Temporary connectivity or server issue. The plugin retries with backoff. |
| `rate limited` | DeepSeek returned `429`; the plugin respects `Retry-After` and retries later. |
| `bad response` | The API returned JSON the plugin does not understand. Update the plugin. |
| The status shows `cached · …` or an old age | The last known balance is being shown while a refresh fails. Check the connection. |
| `Holiday*` or `holiday dates provisional` | The 2027 calendar is provisional; update the plugin after the official schedule is published. |
| `holiday calendar outdated` | The calendar has no data for the current year. Update the plugin. |
| The balance does not update immediately | The normal refresh is every 60 seconds; `session.idle` also requests one. |
| Two identical blocks appear | The plugin is registered in both `opencode.json` and `cli.json`; keep it in one place. |

## Roadmap

The full V2 checklist — fixes already implemented, features under consideration, architecture work, and the OpenCode V2 migration — is in [`FUTURES.md`](FUTURES.md).

Next goals:

| Status | Goal | Details |
|---|---|---|
| Next | Estimated session spend (USD) | See how much the current session has spent so far, next to your balance. |
| Planned | Preferred display currency | Show your balance in your preferred currency instead of the first API entry. |
| Explore | Dashboard and history | Balance breakdown, spend trend, runway, and peak/off-peak calendar in a dedicated panel. |

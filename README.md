<p align="right">
  <a href="README.es.md">Español</a> | <strong>English</strong>
</p>

<p align="center">
  <img src="assets/banner.en.webp" alt="OpenCode DeepSeek Usage: DeepSeek, OpenCode, and ChatGPT quota in the OpenCode sidebar" width="100%">
</p>

<h1 align="center">OpenCode DeepSeek Usage</h1>

<p align="center">
  An OpenCode 2.x terminal plugin that keeps your usage in the sidebar: DeepSeek balance and billing windows, optional ChatGPT/Codex account quotas, and your OpenCode Go quota.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square"></a>
  <a href="https://opencode.ai"><img alt="OpenCode 2.x" src="https://img.shields.io/badge/opencode-2.x-111111?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/opencode-deepseek-balance"><img alt="npm" src="https://img.shields.io/npm/v/opencode-deepseek-balance?style=flat-square"></a>
</p>

<p align="center">
  <a href="docs/en/installation.md"><strong>Installation</strong></a>
</p>

## What's new

- **OpenCode Usage view.** New last view in the cycle with your OpenCode Go 5-hour, weekly, and monthly quota.
- **Codex alias picker.** Rename Codex accounts with `/codex-alias`; the account list is cached for fast opening and revalidated before saving.

## Install

> [!IMPORTANT]
> **Starting with 0.6.1, this plugin requires OpenCode 2.5.1 or later** (previously 2.2.5). The minimum was raised to pick up security fixes in the OpenCode and OpenTUI dependencies. On OpenCode 2.2.5–2.5.0, update OpenCode or stay on `opencode-deepseek-balance@0.6.0`.

> [!WARNING]
> OpenCode 1.x is not supported; use `opencode-deepseek-balance@0.3.0` for the last 1.x-compatible release.

```bash
opencode plugin add opencode-deepseek-balance
```

> [!TIP]
> Sign in to DeepSeek in OpenCode, or set `DEEPSEEK_API_KEY`, then run `/reload` if the sidebar does not appear.

## Features

- DeepSeek balance from the official API, with the last known value kept visible during connection failures.
- Peak, off-peak, and Chinese holiday pricing, with a countdown to the next billing window.
- Read-only quota views for multiple Codex accounts, one account at a time, including Free-tier 30-day windows.
- An `OpenCode Usage` view at the end of the cycle with the OpenCode Go 5-hour, weekly, and monthly windows (meters in the dimmed theme primary color, one combined Reset and `→ Next` row).
- Automatic refresh, request timeouts, cancellation, and backoff for transient errors.
- Click the sidebar arrows or press **Alt+U** to switch views. This is display-only: it does not change the active model or account.

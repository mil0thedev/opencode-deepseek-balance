<p align="right">
  <a href="README.es.md">Español</a> | <strong>English</strong>
</p>

<p align="center">
  <img src="assets/banner050.en.webp" alt="DeepSeek balance and Codex quota in the OpenCode sidebar" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square"></a>
  <a href="https://opencode.ai"><img alt="OpenCode 2.x" src="https://img.shields.io/badge/opencode-2.x-111111?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/opencode-deepseek-balance"><img alt="npm" src="https://img.shields.io/npm/v/opencode-deepseek-balance?style=flat-square"></a>
</p>

<p align="center">
  <img src="https://skillicons.dev/icons?i=ts,solidjs,bun,babel,npm" alt="TypeScript, SolidJS, Bun, Babel, npm">
</p>

<p align="center">
  <strong>SETUP</strong>&nbsp;
  <a href="docs/en/deepseek-setup.md">DEEPSEEK</a> ·
  <a href="docs/en/codex-quota-setup.md">CODEX</a>
</p>

## What it is

DeepSeek Usage is an OpenCode 2.x terminal plugin that puts DeepSeek balance and billing windows in the sidebar. Optionally, it can show the 5-hour, weekly, and 30-day quota for accounts in `oc-codex-multi-auth`, and the 5-hour, weekly, and monthly quota of an OpenCode Go subscription.

### Install

```bash
opencode plugin add opencode-deepseek-balance
```

Sign in to DeepSeek in OpenCode, or set `DEEPSEEK_API_KEY`, then run `/reload` if the sidebar does not appear.

## Features

- DeepSeek balance from the official API, with the last known value kept visible during connection failures.
- Peak, off-peak, and Chinese holiday pricing, with a countdown to the next billing window.
- Read-only quota views for multiple Codex accounts, one account at a time, including Free-tier 30-day windows.
- An `OpenCode Usage` view at the end of the cycle with the OpenCode Go 5-hour, weekly, and monthly windows (meters in the dimmed theme primary color, one combined Reset and `→ Next` row).
- Automatic refresh, request timeouts, cancellation, and backoff for transient errors.
- Click the sidebar arrows or press **Alt+U** to switch views. This is display-only: it does not change the active model or account.

## Provider setup

- **DeepSeek:** [Connect credentials and configure the API key](docs/en/deepseek-setup.md).
- **Codex quotas:** [Install the quota CLI and connect its account pool](docs/en/codex-quota-setup.md).
- **OpenCode Go quotas:** the token is resolved in this order: `OPENCODE_API_KEY`, the `opencode` entry of type `api`/`key` in `auth.json`, then the active OpenCode credential from `client.credential.list()` (OAuth `access` tokens are used only until they expire). The token is sent only to `opencode.ai` and is never logged or stored by the plugin. States shown in the view: `No OpenCode credentials`, `Reconnect OpenCode` (expired or rejected token), `No OpenCode Go plan` (the account has no Go subscription), and `Quota unavailable`.

## Compatibility

Requires OpenCode 2.x. OpenCode 1.x is not supported; use `opencode-deepseek-balance@0.3.0` for the last 1.x-compatible release.

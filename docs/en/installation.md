# Installation

Install the plugin once, then set up only the providers you use. Every provider is optional except DeepSeek, which is the default view.

```bash
opencode plugin add opencode-deepseek-balance
```

Run `/reload` if the sidebar does not appear.

## Providers

| Provider | What the sidebar shows | Setup guide |
| --- | --- | --- |
| DeepSeek | Balance, peak/off-peak pricing, and the next billing change | [DeepSeek setup](deepseek-setup.md) |
| ChatGPT / Codex | 5-hour, weekly, or 30-day quota per account, one account at a time | [Codex quota setup](codex-quota-setup.md) |
| OpenCode Go | 5-hour, weekly, and monthly quota of your subscription | [OpenCode Usage setup](opencode-usage-setup.md) |

### DeepSeek

Sign in to DeepSeek in OpenCode with `opencode auth login`, or set `DEEPSEEK_API_KEY` before starting OpenCode. See [DeepSeek setup](deepseek-setup.md).

### ChatGPT / Codex

Install the `oc-codex-multi-auth` CLI and connect its account pool. Rename accounts in the sidebar with `/codex-alias`. See [Codex quota setup](codex-quota-setup.md).

### OpenCode Go

Nothing to configure if you are signed in to OpenCode with an active Go subscription. You can also set `OPENCODE_API_KEY`. See [OpenCode Usage setup](opencode-usage-setup.md).

## Switching views

Click the sidebar arrows or press **Alt+U** to cycle DeepSeek → Codex accounts → OpenCode Usage. Switching is display-only: it does not change the active model or account.

[Back to the README](../../README.md)

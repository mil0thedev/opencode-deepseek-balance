# OpenCode Usage setup

OpenCode Usage is optional. It shows the quota of your **OpenCode Go** subscription in the sidebar: the 5-hour, weekly, and monthly windows, with the percentage left in each and when it resets. It is the last view in the cycle (DeepSeek → Codex accounts → OpenCode Usage).

## Requirements

- An active [OpenCode Go](https://opencode.ai/docs/go/) subscription. Without one the view shows `No OpenCode Go plan`.
- A way for the plugin to find your OpenCode credential (see below). If you already signed in to OpenCode, there is nothing to configure.

## Where the token comes from

The plugin looks for a token in this order and uses the first one it finds:

1. The `OPENCODE_API_KEY` environment variable.
2. An `opencode` API key entry in OpenCode's `auth.json` (the same file used for the DeepSeek key; `OPENCODE_AUTH_FILE` overrides its path).
3. The active OpenCode credential from your signed-in session, either OAuth or an API key.

The token is only read in memory and sent to `opencode.ai` to request your usage. It is never logged or saved, and the plugin does not refresh OAuth tokens itself.

## What the view shows

```text
‹ OpenCode Usage ›
5 Hours ▪▪▪▪▪▪▪▪▪▪ 100% left
Weekly  ▪▪▪▪▪▪▪▫▫▫  72% left
Monthly ▪▪▪▪▪▪▪▪▪▫  90% left
Reset   3h 12m · 2d 4h · 12d 4h
→ Next  18:00 · Mon · 08 Jan
```

- The weekly window resets on Mondays at 00:00 UTC; the monthly window resets with your paid period.
- The view refreshes on its own every 60 seconds and independently of the other views.

## Status messages

| Message | Meaning |
| --- | --- |
| `Checking quota…` | The first request is still running. |
| `No OpenCode credentials` | No token was found. Sign in to OpenCode or set `OPENCODE_API_KEY`. |
| `Reconnect OpenCode` | The token expired or was rejected. Sign in to OpenCode again; the next refresh picks it up. |
| `No OpenCode Go plan` | The account has no OpenCode Go subscription. |
| `Quota unavailable` | The request failed or returned an unexpected response. It is retried on the next refresh. |

Only one OpenCode account is shown. Multiple accounts are not supported yet.

# DeepSeek setup

DeepSeek Usage reads credentials already configured in OpenCode. Your API key is sent only to the official DeepSeek API over HTTPS; the widget never displays or logs it.

## Quick setup

1. Install the plugin from the [main README](../../README.md#install).
2. In OpenCode, run `opencode auth login` and select the DeepSeek API-key integration, or set `DEEPSEEK_API_KEY` before starting OpenCode.
3. Run `/reload` if the sidebar does not appear.

The plugin selects credentials with the provider ID `deepseek`. If the OpenCode credential is absent, it falls back to `DEEPSEEK_API_KEY`.

For holiday pricing, see the [calendar notes](../../FUTURES.md#holiday-calendar). If the widget appears twice, register the package in only one OpenCode config: `opencode.json(c)` or `cli.json`.

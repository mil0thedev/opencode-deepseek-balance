# Codex quota setup

Codex quota display is optional. The sidebar reads usage from the local account pool managed by [`oc-codex-multi-auth`](https://github.com/ndycode/oc-codex-multi-auth), an MIT-licensed project by **ndycode**. It only displays quota; switching sidebar views does not switch the active account or model.

## Install the quota CLI

The standalone CLI requires Node.js `>=22.19`. Install the package globally to put its executable on `PATH`:

```bash
npm install --global oc-codex-multi-auth
oc-codex-multi-auth --help
```

On Windows, keep both the npm global command shim and Node.js on `PATH`. The widget invokes the package entrypoint without opening a shell.

For stricter control over which executable runs, set `OC_CODEX_MULTI_AUTH_PATH` to an absolute executable path or to the package's JavaScript entrypoint. When this variable is set, the widget uses only that file and never falls back to searching `PATH`; an invalid path is reported as a missing CLI. Windows `.cmd` shims are not executed directly, so prefer the JavaScript entrypoint there.

Global npm installation adds the CLI, but does not add ChatGPT accounts to its pool. If the upstream plugin is not already configured, follow the upstream [getting-started guide](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/getting-started.md) to connect accounts and initialize the pool. Avoid running its installer again if you only need the standalone CLI; that installer can also change OpenCode plugin or provider configuration.

Run this command in the same project where OpenCode runs to check the account pool and quota windows:

```bash
oc-codex-multi-auth limits --json
```

The widget displays the reported 5-hour, weekly, or 30-day window for one account at a time. A Free-tier 30-day window includes its reset date when the source reports one. The widget never forces a live quota refresh.

## Rename sidebar aliases

Run `/codex-alias` or choose **Rename Codex alias** in `Ctrl+P` → **Deepseek Usage**. The picker shows each account's email to distinguish it. Enter an alias of up to 12 terminal columns; submit an empty alias to clear it. Aliases are associated with a unique email in a complete account pool and do not change the upstream account label; the raw email is not stored as the alias.

Accounts with missing or duplicate emails cannot be safely linked to a persistent alias. If identity lookup is unavailable, the quota can still display without the alias.

See the upstream [CLI guide](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/tools-and-cli.md) for account pool, storage, and keychain details.

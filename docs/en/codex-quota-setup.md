# Codex quota setup

Codex quota display is optional. The sidebar reads usage from the local account pool managed by [`oc-codex-multi-auth`](https://github.com/ndycode/oc-codex-multi-auth), an MIT-licensed project by **ndycode**. It only displays quota; switching sidebar views does not switch the active account or model.

## Install the quota CLI

The standalone CLI requires Node.js `>=22.19`. Install the package globally to put its executable on `PATH`:

```bash
npm install --global oc-codex-multi-auth
oc-codex-multi-auth --help
```

Use an absolute `PATH` entry for the CLI. On Windows, keep both the npm global command shim and Node.js on `PATH`. The widget invokes the package entrypoint without opening a shell.

Global npm installation adds the CLI, but does not add ChatGPT accounts to its pool. If the upstream plugin is not already configured, follow the upstream [getting-started guide](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/getting-started.md) to connect accounts and initialize the pool. Avoid running its installer again if you only need the standalone CLI; that installer can also change OpenCode plugin or provider configuration.

Run this command in the same project where OpenCode runs to check the account pool and quota windows:

```bash
oc-codex-multi-auth limits --json
```

The widget displays the reported 5-hour, weekly, or 30-day window for one account at a time. A Free-tier 30-day window includes its reset date when the source reports one. The widget never forces a live quota refresh.

## Identify accounts in the sidebar

The footer uses the first 12 characters of the account email when available. Shorter addresses may be fully visible. It does not persist the email. If two display names collide or a name is too wide, the footer shows the view number. If email metadata is unavailable, the quota can still be shown without it.

See the upstream [CLI guide](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/tools-and-cli.md) for account pool, storage, and keychain details.

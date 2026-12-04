import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Read from disk on every call: require() caches JSON for the life of the
// process, so a /reload after a version bump would keep showing the old value.
const packagePath = fileURLToPath(new URL("../package.json", import.meta.url))

export function readPluginVersion(): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as { version?: unknown }
    return typeof pkg.version === "string" && pkg.version.length > 0 ? pkg.version : undefined
  } catch {
    return undefined
  }
}

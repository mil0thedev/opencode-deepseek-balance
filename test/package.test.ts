import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  engines?: Record<string, string>
  exports?: Record<string, string>
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  scripts?: Record<string, string>
}

test("package targets a patched OpenCode v2 release", () => {
  assert.equal(pkg.engines?.opencode, ">=2.5.1")
  assert.equal(pkg.peerDependencies?.["@opencode-ai/plugin"], undefined)
  assert.equal(pkg.devDependencies?.["@opencode-ai/plugin"], undefined)
  assert.equal(pkg.peerDependencies?.["@opencode/plugin"], ">=2.5.1 <3")
})

test("package exposes the TUI and universal entrypoints", () => {
  assert.equal(pkg.exports?.["."], "./dist/index.js")
  assert.equal(pkg.exports?.["./tui"], "./dist/tui.js")
})

test("TUI source imports the v2 plugin API", () => {
  const source = readFileSync(new URL("../src/tui.tsx", import.meta.url), "utf8")
  assert.equal(source.includes("@opencode-ai/plugin"), false)
  assert.match(source, /@opencode\/plugin\/tui/)
})

test("CI grants read-only contents access and does not persist checkout credentials", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")

  assert.match(workflow, /^permissions:\r?\n  contents: read\r?\n(?:\r?\n)*jobs:/m)
  assert.match(workflow, /^      - uses: actions\/checkout@v7\r?\n        with:\r?\n          persist-credentials: false$/m)
  assert.match(workflow, /npm audit --omit=dev/)
  assert.match(workflow, /npm audit signatures/)
})

test("dependency updates and the pre-commit hook are configured", () => {
  const dependabot = readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8")
  const hook = readFileSync(new URL("../.husky/pre-commit", import.meta.url), "utf8")

  assert.match(dependabot, /package-ecosystem: npm/)
  assert.match(dependabot, /package-ecosystem: github-actions/)
  assert.equal(existsSync(new URL("../.github/workflows/dependency-review.yml", import.meta.url)), false)
  assert.equal(pkg.scripts?.prepare, "husky")
  assert.match(pkg.devDependencies?.husky ?? "", /^\^9\./)
  assert.equal(hook.trim(), "npm run typecheck")
})

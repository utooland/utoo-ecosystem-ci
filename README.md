<p align="center">
  <a href="https://github.com/utooland/utoo">
    <img src="https://mdn.alipayobjects.com/huamei_botco4/afts/img/357RTIva8S8AAAAAAAAAAAAADnNMAQFr/original" alt="Utoo Logo" height="80" />
  </a>
</p>

<h1 align="center">utoo-ecosystem-ci</h1>

Validates published `@utoo/web` releases against Utoo REPL and an isolated browser Project, and published or source-built `@utoo/pack` candidates against the Pack consumers below. Each suite installs the candidate in a disposable workspace and verifies the build or browser behavior.

## Suites

| Suite | Consumer | E2E coverage |
| --- | --- | --- |
| `utoo-repl` | `utooland/utoo-repl@main` | Builds the Next.js app and checks that saving a TSX edit in Chromium updates the preview while a React modal stays open |
| `web-regressions` | [Local Web fixture](fixtures/web-regressions) | Opt-in [Chromium regression suite](#opt-in-web-project-regressions) for Project, OPFS, Worker and preview behavior |
| `umi` | `umijs/umi@master` | Runs Umi's native utoopack browser E2E, contenthash HMR, framework routing, CLI fallback and dev shutdown regressions, plus its qiankun slave and utoopack master E2Es |
| `ant-design-pro` | `ant-design/ant-design-pro@master` | Runs the production Umi Max + utoopack build and starts its utoopack dev server |
| `ant-design` | `ant-design/ant-design@7793cab` | Runs the production Dumi site build and the exact utoopack dev startup from `utooland/utoo#3332` |
| `ant-design-umd` | `ant-design/ant-design@master` | Mirrors the upstream [`build` and `test-react-latest-dist` jobs](https://github.com/ant-design/ant-design/blob/master/.github/workflows/test.yml). Builds and checks the UMD files with Father and React 18, then tests `dist` and `dist-min` with the default React dependencies. The Actions job summary reports each Jest shard and any failed shard fails the suite. |
| `father` | `umijs/father@master` | Builds Father and its utoopack UMD example; checks minified inline CSS output and runtime with source maps disabled |
| `dumi` | `umijs/dumi@master` | Builds Dumi from source, then builds and starts a minimal site based on Dumi's official template with utoopack |
| `evjs` | `afx-team/evjs@main` | Builds EVJS packages, checks browser HMR recovery after an incremental compile error in its basic app, and runs its `bundler-utoopack` Playwright project |
| `evjs-shared-runtime` | `afx-team/evjs@main` | Enables `sharedRuntime` in the disposable two-page MPA example, runs its Chromium E2E, and verifies both pages load the same runtime asset last |
| `evjs-h5` | `afx-team/evjs@main` | Checks dev SSR with three named server entries and source maps, then builds an Android 5 / iOS 8 MPA and checks `marked` rendering and named RegExp behavior in Chromium |

Every suite verifies that its expected output directory exists and is non-empty. The Ant Design UMD suite uses Node.js 26 to match the upstream build. Other suites use Node.js 22.

Selecting `umi` or `all` also runs Umi's dev/browser E2E on Windows x64 through the same CI matrix and success check. The Linux Umi suite also runs the qiankun E2Es.

Linux builds and browser suites use Ubuntu 24.04 so consumer Playwright versions run on a supported OS when `ubuntu-latest` advances.

The Umi dev E2E targets only the parent CLI PID for termination and checks that both parent and worker exit and that the Umi HTTP port and utoopack's actual server port are reusable. Linux checks graceful parent `SIGINT` shutdown and IPC disconnect after parent `SIGKILL`, including asynchronous `onExit`, existing signal listeners, and completion of the real utoopack `close()`. On Windows, libuv's Job Object can forcibly terminate the non-detached worker when its parent is killed, so the `SIGKILL` case checks process exit and port reuse without requiring JavaScript cleanup hooks. It does not verify Windows graceful shutdown or simulate console Ctrl+C. Temporary plugins and configuration changes are restored after the run.

The routing regressions run on both Linux and Windows. Umi must retain control of
its post-bundler middleware and nested routes, including direct navigation and a
browser refresh when the internal output contains `index.html`. A separate
fixture starts the actual candidate `up dev` binary: SPA fallback must work by
default, `--no-history-api-fallback` must restore the missing-route response, and
missing JS/CSS files must remain errors in both modes. The CLI fixture verifies
that the CLI resolves the same bundler candidate installed for Umi.

The contenthash HMR regression starts the real Umi dev server with hashed async
chunk filenames. The test edits a page twice, an already loaded dynamic component,
and CSS; Chromium checks updated content, preserved React counters, stable HMR
subscriptions and no document reload. Separate cases verify that `hot: false`
does not enable automatic updates and that unaccepted business-module changes
still trigger the normal full reload. The fixture is removed after each run.

For EVJS, the runner also verifies the candidate from `packages/bundler-utoopack`'s module-resolution context. Its upstream lockfile currently contains a workspace-local `@utoo/pack` entry, so the disposable checkout removes that stale generated copy after installation before running E2E; this prevents the root override from producing a false-positive result.

The `evjs-h5` suite uses public EVJS MPA pages with the H5 compilation target `android 5, ios 8`. It copies its fixture workspace before dependency installation so the application imports the real `marked` package. Its production build exercises SWC's RegExp lowering and runtime helper resolution; Chromium then checks Markdown rendering, named groups, backreferences, and replacements. The test also checks the underlying RegExp source to ensure native Chromium support cannot hide a missing transform. A separate assertion resolves `_wrap_reg_exp` from the candidate Pack's dependency context, preventing a newer helpers package hoisted by other EVJS tools from masking an incompatible candidate. Android 5 / iOS 8 specify the compilation target; the browser assertions run in Chromium.

The same fixture has two nested SSR pages, `/effects/first.html` and `/effects/second.html`, importing a shared component, shared CSS, different page CSS, and EVJS server helpers, plus a client page that imports a server function. Its dev check requires exactly two named page server entries plus the server runtime, verifies shared JavaScript chunks and their source maps, and rejects `conflicting effects` even if EVJS still prints its readiness banner. This covers server CSS chunks and maps that previously collided at `index.css` and `index.css.map`. Both pages must return HTTP 200 with their distinct content already rendered in the response HTML. The check then changes one page's CSS and restores it, polling for each emitted change while checking both SSR responses and preserving the sibling's styles.

## Run locally

Requirements: Node.js 22 (26 for `ant-design-umd`), Git, and [Utoo](https://github.com/utooland/utoo) 1.1.8 or newer. The project self-pins to Utoo 1.1.8.

```bash
ut install
ut test
ut lint
ut check:workflow

# Show suites
ut ecosystem -- --list

# Test a published version or dist-tag
ut ecosystem -- --suite father --pack latest
ut ecosystem -- --suite ant-design-pro --pack 1.5.3
ut ecosystem -- --suite ant-design --pack latest
ut ecosystem -- --suite ant-design-umd --pack latest
ut ecosystem -- --suite evjs --pack latest
ut ecosystem -- --suite evjs-h5 --pack latest

# Run the shared runtime regression alone against a candidate containing the feature
ut ecosystem -- --suite evjs-shared-runtime --pack /path/to/utoo-pack.tgz --pack-shared /path/to/utoo-pack-shared.tgz

# Inspect the exact plan without cloning or installing
ut ecosystem -- --suite dumi --pack latest --dry-run
```

To test locally built tarballs:

```bash
node scripts/prepare-candidate.mjs \
  --source /path/to/utoo \
  --out candidate-artifacts

ut ecosystem -- \
  --suite umi \
  --pack candidate-artifacts/utoo-pack.tgz \
  --pack-shared candidate-artifacts/utoo-pack-shared.tgz \
  --pack-cli candidate-artifacts/utoo-pack-cli.tgz
```

Consumer checkouts are disposable and live under `workspace/`. Use `--keep` to reuse an existing checkout, `--ref <branch|tag|commit>` to test a consumer ref, or `--repo <owner/repo>` to test a fork.
When using `--workspace`, keep the suite checkout separate from the repository's `fixtures/` tree. The CLI rejects overlapping paths even with `--keep` or `--dry-run`.

The Umi suite also installs `@utoo/pack-cli`. Registry runs default its version or
tag to `--pack`; local tarball runs require `--pack-cli` explicitly so the CLI
regression cannot accidentally exercise a published CLI instead of the candidate.

## Utoo Web releases

The [Web workflow](.github/workflows/web-ecosystem-ci.yml) runs after the
`utooweb-v*` release publishes to npm. The caller passes the exact version as
`web_spec`. You can also run **Utoo Web ecosystem CI** manually with a version
or dist-tag. The Pack workflow's `all` selector covers only Pack suites.

Run the same check locally with Node.js 22 and Corepack available.

```bash
ut install
node node_modules/@playwright/test/cli.js install --only-shell chromium
ut ecosystem -- --suite utoo-repl --web latest
ut ecosystem -- --suite utoo-repl-evjs --web latest
ut ecosystem -- --suite utoo-repl-react-app --web latest
ut ecosystem -- --suite utoo-repl --web 1.5.17
```

The runner changes the REPL's direct `@utoo/web` dependency, installs with
pnpm using its lockfile and verifies the resolved version before building.
`utoo-repl-evjs` and `utoo-repl-react-app` replace `app/demo_raw` with sanitized
in-repo fixtures (`fixtures/utoo-repl-evjs` and `fixtures/utoo-repl-react-app`)
before building Next.js, covering EVJS 0.2 hash routing, Tailwind CSS v3,
Radix/shadcn UI components, React Router, React Hook Form + Zod, and Fast
Refresh state preservation in Chromium.
Add browser cases in [scripts/utoo-repl](scripts/utoo-repl/).
Each test starts after the demo dependencies finish installing in OPFS.
The workflow uploads a screenshot and Playwright trace on test failure.

### Opt-in Web Project regressions

Select **web-regressions** in **Utoo Web ecosystem CI**, or pass
`suite: web-regressions` and a published version or dist-tag as `web_spec`
to the reusable workflow. The default `all` matrix still runs the four REPL
tests across three suites. A failed assertion in this independent suite
returns a nonzero exit code. Run each command separately on affected releases.

```bash
ut install
node node_modules/@playwright/test/cli.js install --only-shell chromium
ut ecosystem -- --suite web-regressions --web 1.5.18
ut ecosystem -- --suite web-regressions --web 1.5.19-beta.1
```

The CLI copies [the local consumer](fixtures/web-regressions) into
`workspace/web-regressions`, verifies the installed version, then bundles a
browser ESM page. [Playwright](scripts/web-regressions) uses a loopback server
with cross-origin isolation, real OPFS, the package's own Worker, Service
Worker and WASM assets, and synthetic npm metadata and tarballs. Tests get
fresh origins and browser storage. The restart tests keep a temporary
Chromium profile for the duration of one test.

To rerun one issue against the last installed and built consumer, run from
the repository root and keep the issue number quoted.

```bash
cd workspace/web-regressions
node ../../node_modules/@playwright/test/cli.js test \
  --config ../../scripts/web-regressions/playwright.config.mjs --grep '#3556'
```

#### Local Chromium results

Playwright 1.60.0 with Chromium 148.0.7778.96 on macOS arm64 reproduced all
14 issues on **1.5.18** and **1.5.19-beta.1**. Each run had 24 failures and
six passes across 30 tests. The original four REPL tests passed separately on
each version with `utooland/utoo-repl@cbb38a3`.

| Issue | Required behavior | Observed on both releases unless noted |
| --- | --- | --- |
| [#3555](https://github.com/utooland/utoo/issues/3555) | Upgrade v1 to v2 in place with persistence off. Check the tarball, OPFS link, file, JS and fresh iframe. Retry a missing import after install. | Both installed v2 but emitted and ran v1. The file read v1 on 1.5.18 and v2 on the beta. Both still reported the missing import. |
| [#3556](https://github.com/utooland/utoo/issues/3556) | Restart Chromium on the same origin, profile and cwd. Require an unchanged cache hit and compare changed inline and installed loaders against a cold build. | Both loader changes reused A. Ignoring the snapshot emitted B. |
| [#3557](https://github.com/utooland/utoo/issues/3557) | Generate a relative workspace link via `deps()`, install it and execute the local export. | At `/lab` a numeric pin used the registry and `workspace:*` found no member. At `/` the link escaped via `../` and install failed. |
| [#3558](https://github.com/utooland/utoo/issues/3558) | Rebuild on the same Project after deleting or overwriting the entry or removing dist. Check bytes and execution. | All three mutations survived the rebuild. The clean control restored the entry. |
| [#3559](https://github.com/utooland/utoo/issues/3559) | Keep the response, iframe and script bound to A across two same-origin tabs A → B → A and after closing B. | A served and displayed B, then timed out after B closed. |
| [#3560](https://github.com/utooland/utoo/issues/3560) | Reject a real main or thread Worker 404 before disposal and build successfully on retry. | The main Worker left mount pending for 12 seconds. The thread Worker did the same to the first build. Fresh Projects worked. |
| [#3561](https://github.com/utooland/utoo/issues/3561) | Resolve the first lazy dev import after HMR subscription and execute the edited module. | The manifest loaded but activation failed on the first import. Ordinary dev and production passed both versions of the module. |
| [#3562](https://github.com/utooland/utoo/issues/3562) | Preserve cancellation or WASM 404 errors, dispose twice and remount. | Both disposal attempts threw a `project_dispose` TypeError. Remount worked. |
| [#3563](https://github.com/utooland/utoo/issues/3563) | Without `process`, return a file and location on syntax errors, deliver initial and edited dev errors via `onUpdate`, then recover. | Build threw a ReferenceError and dev missed both error callbacks. Repairs and subsequent edits worked. |
| [#3564](https://github.com/utooland/utoo/issues/3564) | Restore the first HTML and script responses after stopping the preview Service Worker. | Both returned 503. Reinstalling the preview restored service. |
| [#3565](https://github.com/utooland/utoo/issues/3565) | Serve identical `.js` and `.mjs` modules with JavaScript MIME types and execute both. | Only `.js` executed. The `.mjs` response was `application/octet-stream`. |
| [#3566](https://github.com/utooland/utoo/issues/3566) | Match recursive results to a manual walk with duplicate basenames and an empty directory. | Only immediate children appeared. |
| [#3567](https://github.com/utooland/utoo/issues/3567) | Observe one live sender and zero pings after each disposal on the same page. | The page sent 1, 2, 3 and 4 pings in successive post-disposal intervals. |
| [#3568](https://github.com/utooland/utoo/issues/3568) | Close dev, release Workers, revoke inline script URLs and remount. | Workers exited, but all four URLs remained readable. |

The passing cases cover local versus registry imports, clean output, ordinary
dev and production imports, a shimmed diagnostic control, and one continuous
install → preview → HMR → build error → repair → production build → cached
remount. HMR checks retain the iframe document and unsaved input. A runtime
reload during syntax recovery is separate from the two subsequent HMR edits.
The missing-import test, diagnostic control and continuous scenario use a small `process` shim
to isolate formatting from other failures.

These results cover published packages in Chromium. The restart test stops
the Service Worker through CDP. The heartbeat test advances the page clock
over real postMessage calls. Neither measures natural idle timing. Blob URL
checks measure reachability and revocation, with no heap-size claim. A fixed
release still needs a fully passing run.

## Web performance benchmark suite

Use `ut bench:web` to run repeatable cold-start and resource A/B benchmarks
against `@utoo/web` candidates (published versions, dist-tags, or local `.tgz`
tarballs). Each measured run launches a fresh Chromium process with an isolated
OPFS profile (`--storage persistent`, default) or incognito memory storage
(`--storage memory`), caches `.tgz` downloads in memory after warmup
(`--network cache`, default), samples process-tree CPU, memory, and disk I/O
(`proc_pid_rusage` on macOS, `/proc` on Linux), and generates `results.json`,
`summary.md`, and a standalone interactive `report.html`.

The runner resolves the REPL branch, tag or full commit SHA once and uses the
same commit for both targets. The reports record that SHA. With `--keep`, a
checkout at another commit stops the run before either manifest is patched.
Omit `--keep` to recreate the disposable checkouts.

Use `--pack-shared <version|dist-tag|path-to-tgz>` to override the candidate's
`@utoo/pack-shared` dependency. The baseline uses its own dependencies. Each
run starts from the committed REPL manifest, so omitting the override with
`--keep` restores the original dependency rules. Run `node --test test/bench-install.mjs`
with Corepack to check both installs using local tarballs.

The reusable `web-bench.yml` workflow accepts a published version or a caller's
`utoo-web.tgz` and optional `pack-shared.tgz`. For release builds, the caller can
include `base_sha`, `build_sha` and `build_profile: "release"` in `metadata.json`.
The comment then identifies the PR head, base and tested merge. A comparison
with npm `latest` includes all changes since that release.

On macOS, process sampling requires Python 3. CPU time and I/O are estimated
from cumulative counters interpolated at the start and end of each phase.
The total covers navigation through the HMR update. CPU peaks use only full
sampling intervals within that window. Memory peaks use samples inside the
phase. Both are unavailable if there is no qualifying observation. The
pre-install startup metric (`wasmInitMs` in JSON) includes navigation,
Service Worker setup and project file synchronization.

The runner saves each completed pass in `results.json`. If a run stops early,
`--report-only` still writes both reports with the recorded sample counts,
marks them `INCOMPLETE`, omits speedups and returns a nonzero exit code.

Install modes (`--install-mode`, default `cold,warm`):

- `cold`: Fresh empty OPFS profile (no `/stores`, no `node_modules`).
- `warm`: Reopens the same OPFS profile in a fresh Chromium process (`/stores` and `node_modules` both intact; asserts `0` `.tgz` network requests).
- `warm-store`: Removes `/utooweb-demo/node_modules` while keeping `/stores`, then reinstalls in a fresh Chromium process (asserts `0` `.tgz` network requests).
- `all`: Runs `cold`, `warm`, and `warm-store` for each round.

```bash
# List benchmark scenarios
ut bench:web -- --list

# Preview an interleaved A/B plan without cloning or running browsers
ut bench:web -- \
  --suite all \
  --install-mode all \
  --baseline 1.5.18-beta.3 \
  --candidate /path/to/utoo-web.tgz \
  --rounds 10 \
  --dry-run

# Run 10 interleaved cold + warm + warm-store APFS runs with optional proxy bypass
ut bench:web -- \
  --suite utoo-repl,utoo-repl-evjs,utoo-repl-react-app \
  --install-mode all \
  --baseline 1.5.18-beta.3 \
  --candidate /path/to/utoo-web.tgz \
  --rounds 10 \
  --storage persistent \
  --network cache \
  --proxy http://127.0.0.1:7890 \
  --proxy-bypass '*.npmmirror.com,localhost,127.0.0.1'

# Regenerate Markdown and HTML reports from an existing results.json
ut bench:web -- --report-only bench-reports/<timestamp>/results.json --out /tmp/bench-report
```

## Pack GitHub Actions

The **Utoopack ecosystem CI** workflow supports four entry points:

- Daily schedule: every suite in `all` against the npm `latest` tag.
- Manual run: choose npm/source mode, an individual suite or `all`, and optionally a harness branch to validate.
- `repository_dispatch`: event type `utoopack-ecosystem-ci` with the same values in `client_payload`.
- Reusable workflow: call it directly from the utoo repository so the result appears on the originating PR or commit.

In `npm` mode, `pack_spec` is an npm version or dist-tag. In `source` mode, the workflow checks out `utoo_repository@utoo_ref`, initializes the `next.js` submodule, builds the Linux x64 native package once, packs `@utoo/pack`, `@utoo/pack-shared`, and `@utoo/pack-cli`, and shares those tarballs with the selected consumer jobs.

Source runs selecting Windows also prepare a Windows candidate using Utoo's existing cross-compilation scripts. Linux and Windows tarballs are separate artifacts; the Windows binding is embedded in the CJS and ESM wrappers. npm runs install the published binding normally.

The workflow's `all` selector runs every Pack suite on the daily schedule and for Utoopack releases. For a local run, pass an individual suite name to `ut ecosystem -- --suite`. The `evjs-shared-runtime` and `evjs-h5` checks require a candidate with `sharedRuntime` and compatible SWC runtime helpers.

### Call from the utoo repository

Add a small workflow to the utoo repository:

```yaml
name: Ecosystem CI

on:
  pull_request:
    types: [opened, synchronize, reopened]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  ecosystem:
    uses: utooland/utoo-ecosystem-ci/.github/workflows/ecosystem-ci.yml@main
    with:
      candidate_mode: source
      utoo_repository: ${{ github.event.pull_request.head.repo.full_name || github.repository }}
      utoo_ref: ${{ github.event.pull_request.head.sha || github.sha }}
      suite: all
      harness_repository: utooland/utoo-ecosystem-ci
      harness_ref: main
```

For a published Utoopack release, set `candidate_mode: npm`, `pack_spec` to the newly published version, and `suite: all` in the reusable workflow call. The harness ref must contain the `evjs-shared-runtime` and `evjs-h5` suites.

No secrets are required for public repositories. GitHub-hosted runners need enough time and disk for the one-time Rust/NAPI source build; the source preparation job has a three-hour timeout and frees unused runner images first.

## Dispatch payload example

```bash
gh api --method POST repos/utooland/utoo-ecosystem-ci/dispatches \
  -f event_type=utoopack-ecosystem-ci \
  -f 'client_payload[candidate_mode]=npm' \
  -f 'client_payload[pack_spec]=latest' \
  -f 'client_payload[suite]=all'
```

## Maintenance

This repository itself uses Utoo (`ut install`, `ut test`, and `ut lint`) and keeps an npm-compatible `package-lock.json`, which Utoo reads and updates. JavaScript is linted with `@utoo/lint`; its files, ignores, and rules live in `utlint.config.ts`. `ut check:workflow` separately enforces the GitHub Actions SHA policy. Consumer checkouts generally use the package manager declared by each upstream repository; the large Ant Design and Ant Design Pro dependency graphs use Utoo for faster installation while retaining their upstream npm scripts and npm-compatible dependency overrides.

Suite commands live in `src/suites.mjs`. Keep them aligned with the consumer repositories' own CI and examples. External GitHub Actions are pinned to full commit SHAs; `ut check:workflow` enforces that policy.

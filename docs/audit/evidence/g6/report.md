# G6 Original Phase 6 Independent Gate — Attempt 1

- **Reviewed SHA**: `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`
- **Reviewed tree**: `abee9256c8a22b6e9ebc09820b1bba5cac38125d`
- **Read-only checkout**: `/tmp/diary-g6-qa` (clean; detached HEAD)
- **Evidence directory**: `/tmp/diary-g6-evidence`
- **Reviewer role**: independent Phase 6 gate reviewer; not a P6.1/P6.2 implementer and not root
- **Review date**: 2026-12-03 (UTC)
- **Machine verdict**: `verdict.json` in the evidence directory

## 1. Verdict

| Field | Result |
| --- | --- |
| Local technical verdict | **PASS** |
| Overall G6 verdict | **BLOCKED** |
| Release status | **NOT_READY** |
| G7 status | **NOT_STARTED** |

The complete independent local Phase 6 matrix passes on the exact reviewed SHA. The overall gate is **BLOCKED for one reason only**: actual remote GitHub Actions CI has not run on the reviewed source; the candidate has never been pushed to the repository, and no remote run exists for this SHA.

This is **not** a P6.2 code FAIL. It is **not** a G7 device waiver. It is **not** a READY or publication claim. Local scripts, local Node 22/26 parity, and local clean builds are not equivalent to a remote CI run.

## 2. Prerequisites and integration chain

- `P6.1` is recorded PASS in `docs/audit/orchestration/STATE.json`; the maintainer-approved MIT text (`Copyright (c) 2026 SyuanVenn`) and public author `SyuanVenn` are applied and independently reviewed.
- `P6.2` is recorded PASS; the final independent review accepted candidate `b538cfdef004e14542362c472239cf0c9a5cec52`, safely integrated as `c762da993d4a795a497276320c0d8aa8833b8f6d`.
- The G6 SHA `5d459ef` is one audit-only commit after the P6.2 integration commit.
- Excluding `docs/audit/**`:
  - `b538cfd..c762da9` changed 0 product paths.
  - `c762da9..5d459ef` changed 0 product paths.
  - There were 0 changes to `.github/workflows`, `scripts/`, `src/`, `test/`, `package.json`, `package-lock.json`, `manifest.json`, `versions.json`, `LICENSE`, or `styles.css` between the integrated commit and the G6 SHA.
- The G6 tree includes additional audit evidence, which is why its raw tree SHA differs from the integrated tree. The product tree remains identical.
- The remote `main` commit `0721ae91332eb3cc5d62cd08d3c635298497ff7a` is an ancestor of the candidate. A synthetic merge of remote `main` and `5d459ef` yields the candidate tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`.

Evidence: `checks/git-identity.txt`, `checks/git-archive-sha256.txt`, and the `integration_chain` object in `verdict.json`.

## 3. Local Phase 6 matrix

### 3.1 A14 — privacy and data-flow documentation (local PASS)

The README, PRD, `docs/privacy.md`, and the tested source agree on the actual behavior:

- Exactly four fixed HTTPS endpoints are present in `src/`:
  - `https://geocoding-api.open-meteo.com/v1/search`
  - `https://api.open-meteo.com/v1/forecast`
  - `https://archive-api.open-meteo.com/v1/archive`
  - `https://air-quality-api.open-meteo.com/v1/air-quality`
- Geocoding sends `name`, `count=5`, `language=zh`, `format=json`.
- Weather and archive requests send latitude, longitude, `timezone`, `start_date`, `end_date`, daily weather fields, and `temperature_unit=celsius`.
- Air-quality requests send latitude, longitude, `timezone`, `start_date`, `end_date`, and the six CAMS pollutant fields; they do not send the user's city-name text.
- Connection metadata is disclosed: IP address, TCP/TLS metadata, request timestamps, and platform/User-Agent headers are visible to Open-Meteo and network intermediaries. The documented Open-Meteo terms and 90-day log-retention statement are consistent with the official terms page (HTTP 200).
- No note-body read or upload exists in executable source: no `vault.read`, `vault.cachedRead`, `vault.adapter`, `cachedRead`, or `readBinary` in `src/`, `test/`, `scripts/`, or `.github/`. The `metadataCache.on("changed")` handler names its text argument `_data` and does not use it. Writes go through Obsidian `processFrontMatter`, whose callback operates on frontmatter fields.
- No `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, analytics, telemetry, or third-party reporting code exists in `src/`.
- Batch risks are documented and match the source: maximum concurrency 2, logical timeout 15 seconds, at most 4 attempts, a 5-failure/30-second circuit breaker, and the fact that Obsidian `requestUrl` cannot physically abort an in-flight request.
- Cache behavior is documented and matches the source: 300,000 ms TTL, 64 entries, and `clearRequestQueueCache()` on plugin unload.
- Logging limits are documented: `OpenMeteoError` messages are sanitized; unexpected non-OpenMeteo exceptions are surfaced through `toErrorMessage`. The source contains the same call-site pattern.

Evidence: `checks/privacy-source-audit.txt`, `checks/official-sources.txt`, `docs/privacy.md`, `README.md`, `PRD.md`.

### 3.2 A15 — attribution, license, manifest, and Python policy (local PASS)

- The maintainer-approved decision is applied exactly: root MIT license, `Copyright (c) 2026 SyuanVenn`, public author `SyuanVenn`, no `authorUrl` or `fundingUrl`. No fresh license, author, or version-keeping decision is needed; the already approved values are preserved.
- `manifest.json`, `package.json`, `package-lock.json`, `versions.json`, `LICENSE`, and `src/types.ts` are mutually consistent:
  - version `0.1.0`
  - minAppVersion `1.5.0`
  - `isDesktopOnly: false`
  - `package.json` has no runtime `dependencies`
  - lockfileVersion 3
  - `PROVENANCE_WRITER` and `PROVENANCE_WRITER_VERSION` match the manifest
- Upstream attribution is truthful and tied to official sources: Open-Meteo (CC BY 4.0; free endpoints limited to non-commercial use), Copernicus CAMS, Copernicus C3S, and GeoNames are documented separately from the plugin's MIT code license.
- Official pages returned HTTP 200. The Obsidian documentation pages are client-rendered shells, so the official raw markdown from `obsidianmd/obsidian-developer-docs` was also retrieved and checked for the release requirements (`main.js`, `manifest.json`, optional `styles.css`, matching version tag, `LICENSE`, `README.md`, manifest fields, and `versions.json`).
- There is no product Python entrypoint and no `weather.py`. The historical Python script remains removed. The uv-only maintenance policy is accurate.
- Non-blocking observation: `docs/python-maintenance.md` is explicitly scoped to base `8f60597` and predates the P6.2 audit evidence. At HEAD, five `.py` files are tracked, all under `docs/audit/evidence/` (audit scripts and a Node distribution share-doc file). None is product code, a build dependency, or a runtime entrypoint. This is a future documentation-freshness cleanup, not a gate blocker and not a reason for a new rework round.

Evidence: `checks/metadata-consistency.txt`, `checks/official-sources.txt`, `docs/attribution.md`, `docs/maintainer-decisions.md`, `docs/release-checklist.md`, `docs/audit/evidence/p6-1/metadata/approval.md`.

### 3.3 A16 — CI configuration and dependency audit (local PASS; remote NOT_EXECUTED)

Static and executable local checks pass:

- `ci.yml` triggers on `push` to `main`, `pull_request`, and `workflow_dispatch`; top-level and job permissions are strictly `contents: read`; there is no `pull_request_target`, no secrets reference, no `id-token`, and no `actions/attest`.
- `release-build.yml` is `workflow_dispatch` only; top-level `contents: read`; job permissions are `contents: read`, `id-token: write`, and `attestations: write`, used only for the pinned `actions/attest` step. It does not request `contents: write`, does not tag, push, publish, or create a release.
- Both workflows pin every third-party action to a full 40-hex SHA. Read-only `git ls-remote --tags` against the official action repositories confirms all four pins:
  - `actions/checkout` `v7.0.1` = `3d3c42e5aac5ba805825da76410c181273ba90b1`
  - `actions/setup-node` `v7.2.0` = `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`
  - `actions/upload-artifact` `v7.0.2` = `cf430e030ddbb5b0abf93d22962f4752f3646cd9`
  - `actions/attest` `v4.2.2` = `1e69f48acb82d1966a394da916b4c1698aa569d6`
- The release workflow receives `expected_sha` through an `env` mapping rather than direct interpolation, and both artifact uploads are limited to the six controlled files (`main.js`, `manifest.json`, `styles.css`, `LICENSE`, `provenance.json`, `SHA256SUMS.txt`).
- Online `npm audit` was executed against the live registry, not inferred from an offline install:
  - `npm audit --omit=dev --json`: exit 0, 0 vulnerabilities.
  - `npm audit --json`: exit 0, 0 vulnerabilities across 44 locked entries.
  - `npm ls --omit=dev --all`: empty (the root package has no runtime third-party dependencies).
  - No `npm audit fix --force` was run.
  - Node 22 and Node 26 produced the same zero-vulnerability result.

Remote execution of these workflows is **NOT_EXECUTED**; see section 4.

Evidence: `checks/workflow-static-audit.txt`, `checks/pinned-actions-online.txt`, `audit/audit-env-node22.txt`, `audit/npm-audit-prod-node22.json`, `audit/npm-audit-all-node22.json`, `audit/npm-audit-prod-node26.json`, `audit/npm-audit-all-node26.json`, `audit/npm-ls-omit-dev-node26.txt`.

### 3.4 A17 — clean build and provenance (local PASS; remote Sigstore NOT_EXECUTED)

The exact SHA was extracted with `git archive` and built independently on both runtimes, in the required order:

1. Official Node `v22.23.5` / npm `10.9.9` first. The binary was downloaded from `nodejs.org`; its SHA-256 `cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8` matches the official `SHASUMS256.txt`.
2. Node `v26.13.1` / npm `12.2.3` for parity.

On both runtimes:

- `npm ci`, `npm run typecheck`, `npm test`, `TZ=America/Los_Angeles npm test`, `npm run build`, and `npm run verify:release` exited 0.
- Tests: **393/393 TypeScript + 15/15 release-tooling**, 0 failed, 0 skipped, in both timezones. The 15 tooling tests include the retained B1/B2/B3/B4/F1–F4 regressions and the two P62-QA3-B1 case-insensitivity regressions.
- `main.js` SHA-256: `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (367,137 bytes), the required baseline.
- `npm run verify:release` confirms `requires=["obsidian"]`, no Node builtins, no dynamic imports, no source map, no raw host path, and no unrelated bundle sections.

The clean-release builds used `scripts/build-release.mjs` from the exact SHA with `--expected-sha` and `--out-dir` in fresh evidence directories:

- Provenance source: `commitSha=5d459ef31a10af62d3ec6f19d3823dc2911dc17b`, `treeSha=abee9256c8a22b6e9ebc09820b1bba5cac38125d`, `workingTreeClean=true`, `expectedShaVerified=true`.
- Lockfile: `package-lock.json`, lockfileVersion 3, SHA-256 `381963374cc8a3de72f0f180b30778ab321eb344ef9fdde64a75dea6a239b8b6`.
- All six recorded commands are PASS; `verificationComplete=true`; no skipped steps.
- Four assets, identical on Node 22 and Node 26:
  - `main.js` = `16cf06b4…56b6`, 367,137 bytes
  - `manifest.json` = `32395b50…c4df`, 314 bytes
  - `styles.css` = `7b6e4779…98e1`, 2,507 bytes
  - `LICENSE` = `20879a24…d7788`, 1,066 bytes
- `verifyReleaseDir` returned `{ok:true, errors:[]}` for both release directories; `sha256sum -c SHA256SUMS.txt` passed for all four assets.
- The two `SHA256SUMS.txt` files are identical. The provenance files differ only in `generatedAt`, Node/npm versions, and durations, which is truthful environment metadata.
- The provenance is explicitly `attestationType: local-build-metadata-only` and `cryptographicAttestation: false`. It is not Sigstore and no cryptographic claim is made.

Independent adversarial checks against the integrated local tooling also passed:

- 31/31 independent probes: unsafe `outDir` targets (repo root, `.git`, tracked `src`, symlink, pre-existing user directory) are rejected with sentinels preserved; `verifyReleaseDir` rejects duplicate checksum lines, spoofed attestation type, extra files, a manifest/provenance version mismatch, a non-MIT license, and a non-regular `main.js` (fail-closed); the workflow verifier rejects array `pull_request_target`, bracket and uppercase secrets, uppercase `github.event`, `inputs` interpolation, `continue-on-error`, unpinned actions, CI attestation, release-build without attestation, and `contents: write`; safe controls are accepted; the bundle verifier accepts the real bundle and rejects `require("fs")`, `process.env`, source maps, raw host paths, and dynamic imports.
- The `--skip-tests --skip-workflows` path records both steps as `SKIPPED` with `exitCode: null`, `verificationComplete: false`, and `skippedSteps`; default `verifyReleaseDir` rejects that provenance, while `allowIncomplete` accepts it. No false PASS is recorded.

Evidence: `checks/build-clean-release-node22.txt`, `checks/build-clean-release-node26.txt`, `checks/verify-dir-only-node22.json`, `checks/verify-dir-only-node26.json`, `clean-release/node22/provenance.json`, `clean-release/node26/provenance.json`, `probes/probe_results.json`, `checks/build-skip-provenance.txt`, `checks/verify-skip-default.json`, `checks/verify-skip-allow.json`.

### 3.5 A17 — release assets and checklist (local PASS; no release executed)

- The release attachments are present and consistent: `main.js`, `manifest.json`, `styles.css`, and `LICENSE`.
- `manifest.json` version `0.1.0` maps exactly to `minAppVersion 1.5.0` in `versions.json`.
- The official Obsidian requirements were checked against official documentation: repository root `README.md` and `LICENSE`, a `manifest.json` with the required fields, a version tag equal to the manifest version (`0.1.0`, no `v` prefix), and release assets `main.js`, `manifest.json`, and `styles.css`.
- `docs/release-checklist.md` truthfully states that the project is not releasable, that remote CI is not executed, and that desktop, iOS, Android, real Vault, Obsidian Sync, and live Open-Meteo API tests are not executed.
- No tag, GitHub Release, or publication exists. Public `tags.atom` and `releases.atom` contain zero entries; the Git tag list is empty locally and remotely.
- Actual release execution is a post-READY action and was neither authorized nor attempted.

Evidence: `docs/release-checklist.md`, `docs/release-provenance.md`, `manifest.json`, `versions.json`, `LICENSE`, `sources/raw-Submit_20your_20plugin.md`, `sources/raw-Manifest.md`, `sources/raw-Versions.md`, `remote/tags.atom`, `remote/releases.atom`.

## 4. Remote CI hard gate — BLOCKED

| Field | Result |
| --- | --- |
| Required SHA | `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` |
| Run URL | none |
| Status | **NOT_EXECUTED** |
| Conclusion | null |
| `ci.yml` | NOT_EXECUTED |
| `release-build.yml` | NOT_EXECUTED |
| `actions/attest` / Sigstore | NOT_EXECUTED |

The evidence establishes that no remote run exists for this SHA:

- `git ls-remote origin 'refs/*'` returns only `refs/heads/main` at `0721ae91332eb3cc5d62cd08d3c635298497ff7a`. There is no candidate branch, no tag, and no `refs/pull/*` ref.
- Remote `main` at `0721ae9` contains no `.github/` files, so the default branch has no workflows.
- Public `releases.atom` and `tags.atom` contain zero entries.
- Public `commits/main.atom` shows `0721ae9` as the latest commit; the default branch has not advanced.
- The static HTML of the public Actions page exposes zero workflow links; the conclusive evidence remains the absence of any candidate ref and the absence of workflows on remote `main`.
- The GitHub REST API was HTTP 403 because of unauthenticated rate limiting for this egress IP. The `gh` CLI is not installed, and no `GH_TOKEN`/`GITHUB_TOKEN` is present. No token was read or printed. The git-ref and public-web evidence is independent of that API limitation and is sufficient: a run requires a pushed ref, and no candidate ref exists.

Therefore the Phase 6 acceptance line "CI truly runs and passes" is not met. Local Node 22/26 execution, local YAML security checks, and local clean builds do not substitute for actual GitHub Actions execution. The blocker is recorded as `G6-RCI-1` in `verdict.json`: a known external gate carried over from P6.2, not a new local code defect.

## 5. Non-blocking findings and limits

1. **Python documentation freshness (`G6-NB-1`)**: `docs/python-maintenance.md` is scoped to base `8f60597` and does not enumerate the later audit-evidence `.py` files. At HEAD there are five tracked `.py` files, all under `docs/audit/evidence/`; none is product code or a runtime/build entrypoint. This is a future documentation cleanup, not a blocker, and no additional P6.2 rework round is authorized or proposed.
2. **GitHub API rate limit (`G6-NB-2`)**: the REST API returned HTTP 403 for this egress IP. The four action pins were independently refreshed with read-only `git ls-remote` and all match official tags. This is an evidence-tooling limit, not a CI result.
3. **Accepted local-tooling boundaries (`G6-NB-3`)**: unsigned local provenance, static regex bundle/workflow scanning, portable Node.js filesystem TOCTOU limits, non-regular-asset EISDIR fail-closed behavior, and the pre-existing whole-context serialization boundary are preserved. They are documented limits, not new blockers.
4. **Node 22 parity (`G6-NB-4`)**: local parity used the official `v22.23.5` binary. CI resolves `node-version: "22"` to the latest 22.x at run time. This is strong local parity, not a remote run.
5. **Audit-evidence tree (`G6-NB-5`)**: the exact G6 tree includes post-integration audit evidence. The provenance tree SHA is therefore the truthful full tree `abee925…`, while the product paths remain identical to the integrated commit and the baseline `main.js` hash is unchanged.
6. **No device/live-service evidence**: G7 was not started. No desktop, iOS, Android, real Vault, Sync, or live Open-Meteo API acceptance is claimed.

## 6. Remaining human or external actions

These actions are required before G6 can be re-evaluated, and none was executed by this gate:

1. **Authorize a non-main push** of the exact reviewed source and a non-publishing remote CI run.
2. **Run `ci.yml` remotely** on the exact candidate; record the run URL, head SHA, conclusion, and logs. Local execution is not equivalent.
3. **Run the manual non-publishing `release-build.yml`** with `expected_sha=5d459ef…`; record the run URL and the `actions/attest` Sigstore attestation.
4. **Do not tag, create a GitHub Release, or publish.** Publication remains post-READY and requires explicit maintainer authorization; G7 remains pending.
5. **Choose the dispatch path**: if `workflow_dispatch` is not available for a non-default ref, use an approved pull-request `ci.yml` run or an approved integration path. Do not force-push or publish to make the workflow appear.

Concrete candidate commands for a future explicitly approved action (not executed):

```bash
git push origin 5d459ef31a10af62d3ec6f19d3823dc2911dc17b:refs/heads/audit/g6-ci-candidate

# Option A: open a pull request to main; the pull_request event runs ci.yml.
# Remote main 0721ae9 is an ancestor; the synthetic merge tree equals the candidate tree.

# Option B: if workflow_dispatch is available for the ref/default branch:
gh workflow run ci.yml --ref audit/g6-ci-candidate
gh workflow run release-build.yml --ref audit/g6-ci-candidate \
  -f expected_sha=5d459ef31a10af62d3ec6f19d3823dc2911dc17b

# Verify and record:
gh run list --workflow=ci.yml --limit 5
gh run view <run-id> --json headSha,status,conclusion,url,headBranch
gh attestation verify <downloaded-main.js> \
  --repo SyuanVenn/obsidian-diary-weather-china-aqi
```

Permissions needed: repository write access for the non-main push (owner `SyuanVenn` or an authorized collaborator); permission to dispatch and read GitHub Actions; repository allowance for GitHub Actions attestations. No `contents: write`, tag, release, or publish permission is requested.

## 7. Acceptance mapping summary

| Original Phase 6 clause | Local | Remote |
| --- | --- | --- |
| P6-1 / A14 — privacy and data-flow documentation | PASS | N/A |
| P6-2 / A15 — attribution, license, manifest, versions, Python | PASS (with a non-blocking Python-inventory freshness note) | N/A |
| P6-3 / A16 — CI configuration, least privilege, pins, dependency scan | PASS | **NOT_EXECUTED / BLOCKED** |
| P6-4 / A17 — clean build, artifact hashes, provenance, runtime purity | PASS | **Sigstore NOT_EXECUTED / BLOCKED** |
| P6-5 / A17 — release attachments, version tag, license, checklist | PASS (docs/assets) | Release not executed (post-READY, not authorized) |
| Phase 6 acceptance — CI truly runs and passes | N/A | **BLOCKED** |
| Phase 6 acceptance — dependency risks recorded | PASS | N/A |
| Phase 6 acceptance — documents accurate | PASS | N/A |
| Phase 6 acceptance — release artifacts traceable | PASS (local unsigned) | **BLOCKED (Sigstore)** |
| Phase 6 acceptance — mobile untested and not claimed | PASS | G7 pending |

The full per-check mapping, exits, and evidence paths are in `verdict.json`.

## 8. Scope compliance

- The checkout remained read-only for tracked files; `git status --porcelain --untracked-files=all` was empty after all runs. `npm ci`/build created only gitignored `node_modules` and build outputs.
- No tracked edits, commit, merge, self-rework, self-dispatch, push, tag, publish, remote workflow dispatch, real Vault, live Open-Meteo API call, account/model change, or credential action was performed.
- No Python packages were installed and no system Python environment was modified. Test/build/verification tooling was Node/npm/shell. No system-wide tools were installed; the official Node 22 binary was extracted into the evidence directory.
- No tokens, secrets, or environment dumps were printed. The GitHub API 403 body contains only a rate-limit message.
- All destructive or tampering probes ran against disposable fixtures under `/tmp/diary-g6-evidence/probes`; no real workspace, home directory, or user data was touched.
- Evidence is confined to `/tmp/diary-g6-evidence`.

## 9. Stop point

Delivery is complete. No state file, orchestration record, remote ref, release, or device status was changed by this gate. Root owns all state transitions and any subsequent approval request. G6 remains **BLOCKED on actual remote CI execution**, with the local technical matrix at **PASS**.

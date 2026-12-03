# RELEASE-010-EVIDENCE-EXPORT — Independent Review Report

- **Task ID:** RELEASE-010-EVIDENCE-EXPORT
- **Reviewed SHA:** `fa8e8e28aee0cf16db8d3e2122f9c8d1966a3bf6`
- **Parent SHA:** `1d4cf5c1a13eede90e1c7f0553c340e333c2f2ee`
- **Reviewed commit tree:** `a401087731b3ebf86e38769ee2a38237fd63bade`
- **Review worktree:** `/tmp/diary-release-010-export-qa` (read-only)
- **Evidence directory:** `/tmp/diary-release-010-export-qa-evidence`
- **Overall verdict:** **PASS**

## 1. Scope and authorization boundaries

The review covers only the release evidence-export metadata commit `fa8` and its effect on `git archive` source/build exports. The reviewer performed read-only inspection and archive/stream measurement; no repository file was modified, no commit/state/evidence was changed or deleted, and no push, merge, tag, GitHub Release, publish, workflow dispatch, network API call, real vault access, device action, or model-account change was performed.

The change is packaging metadata for orchestration-owned generated evidence. It is not a P6.2 code fix and does not reset any P6.2 code budget. No publication authorization decision is made by this reviewer; root retains publication control.

## 2. Exact diff

`git diff --name-status 1d4cf5c fa8` returns exactly:

```
A	docs/audit/evidence/.gitattributes
```

The added file contains two lines:

```gitattributes
# Keep audit evidence tracked, but omit it from git archive build/source exports.
** export-ignore
```

- Added lines: 2
- Deleted lines: 0
- Other changed paths: 0
- Deletions anywhere: 0
- `git diff --stat 1d4cf5c fa8 -- . ':(exclude)docs/audit/evidence'`: empty (trees outside evidence are identical)
- `git status --porcelain=v1 -uall`: empty (clean working tree)

The commit has exactly the stated single parent. No product source, tests, fixtures, scripts, workflows, license, manifest, package metadata, or lockfile was touched.

## 3. Archive proof

Archives were produced with streaming `git archive` to files, never through the Node 64 MiB stdout buffer.

| Archive | Bytes | Entries | Evidence files | Non-evidence entries |
|---|---:|---:|---:|---:|
| `git archive --format=tar 1d4cf5c` (parent) | 106,373,120 | 15,748 | 14,363 | 129 |
| `git archive --format=tar fa8` (reviewed) | 1,689,600 | 130 | 0 | 129 |
| `git archive --format=zip fa8` | 509,893 | 130 | 0 | 129 |

The parent tar size **exactly reproduces** the reported failing size of 106,373,120 bytes against the existing 64 MiB (`67,108,864` byte) `spawnSync` `maxBuffer`. The reviewed tar is 62.96× smaller than the failing archive and has 39.72× headroom under the unchanged 64 MiB budget. The zip export is 509,893 bytes and its CRC test passes.

Entry-set comparison (`comm` on sorted `tar -tf` lists):

- 15,618 entries are present in the parent archive and absent from the reviewed archive.
- Every one of those 15,618 entries is under `docs/audit/evidence/` (14,363 files + 1,255 subdirectories).
- Zero non-evidence entries were removed.
- No path exists in the reviewed archive that is absent from the parent archive.
- The reviewed archive contains exactly the same 129 non-evidence entries (114 files + 15 directories) as the parent.
- The one evidence-scope entry in the reviewed archive is the empty directory entry `docs/audit/evidence/`; no evidence file content is present.

Content fidelity was checked by extracting both archives and comparing trees:

- `diff -rq --exclude=evidence` between the parent and reviewed extractions: identical.
- `diff -rq --exclude=.git --exclude=evidence` between the reviewed extraction and the clean checkout: identical.
- `diff -rq` between the extracted parent evidence and the reviewed working-tree evidence: only the new `.gitattributes` differs.

## 4. Remaining required paths

All 114 non-evidence tracked files are present in the reviewed archive:

| Area | Retained |
|---|---|
| Product source | `src/` — 25 files |
| Tests and fixtures | `test/` — 35 files (29 `*.test.ts`, `release-tooling.test.mjs`, 4 harness files, 1 Obsidian stub) |
| Scripts | `scripts/build-release.mjs`, `scripts/build-tests.mjs`, `scripts/verify-release.mjs` |
| Workflows | `.github/workflows/ci.yml`, `.github/workflows/release-build.yml` |
| Docs outside evidence | `docs/` — 38 files |
| Root metadata | `.gitignore`, `LICENSE`, `PRD.md`, `README.md`, `esbuild.config.mjs`, `manifest.json`, `package-lock.json`, `package.json`, `styles.css`, `tsconfig.json`, `versions.json` |

`package-lock.json` parses (lockfile version 3, name `diary-weather-china-aqi`, 45 packages). No script, test, or workflow references `docs/audit/evidence`, so the source package has no runtime or test dependency on the excluded subtree.

## 5. Tracked evidence preservation

- Tracked evidence at `fa8`: **14,364 files**, **92,345,358 bytes**.
- Tracked evidence at parent: 14,363 files, 92,345,259 bytes.
- Added evidence file: the 99-byte `docs/audit/evidence/.gitattributes`.
- Deleted evidence paths: 0. Modified existing evidence blobs: 0.
- Working tree contains all 14,364 evidence files; `git ls-files docs/audit/evidence` returns 14,364; `git check-ignore` confirms the evidence is not ignored.
- Sample blob verification: `docs/audit/evidence/g7/attempt-1/documentation-update.diff` hashes to `1b54075c5a0fe13cc9d4561684e477ecd8aaab32` both in the `fa8` tree and via `git hash-object` on the working tree.

Evidence therefore remains fully intact in Git history, clones, and the working tree; only export through `git archive` is suppressed.

## 6. Attribute semantics

- Reviewed tree contains exactly one `.gitattributes` file: the new file. There are no nested `.gitattributes` files under evidence and no other attributes file anywhere.
- No `$GIT_DIR/info/attributes` exists and `core.attributesFile` is unset, so no external attribute source can override the scope.
- `git check-attr -a` reports `export-ignore: set` for evidence paths, including the `.gitattributes` file itself.
- `** export-ignore` is scoped relative to `docs/audit/evidence/` and is verified to exclude every file recursively, including the attributes file itself. It also produces the expected empty directory entry.
- `git archive` reads attributes from the commit tree, not the current worktree: the parent archive still contains all evidence while the worktree holds the new attributes file. This is the correct behavior for a tagged commit and for server-side archive generation.

## 7. Product/runtime equivalence

The review compared the reviewed tree to the independently verified G7 product source `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` for all product-bearing paths: `src`, `test`, `scripts`, `.github`, `package.json`, `package-lock.json`, `manifest.json`, `versions.json`, `esbuild.config.mjs`, `tsconfig.json`, `styles.css`, and `LICENSE`.

All tree hashes are identical. The non-evidence diff from `5d459ef` to `fa8` is documentation-only (`README.md` and `docs/` files). No code, test, build configuration, dependency, workflow, license, or metadata change exists.

The expected `main.js` SHA-256 remains `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (367,137 bytes), as recorded in the G6/G7 evidence. It was **not rebuilt or hashed** in this review; runtime equivalence is established statically by byte-identical product trees to the independently verified `5d459ef` source. Root's full Node 22 release build and new remote CI run remain the execution gates before publication.

## 8. Original contract and gate mapping

- **P6.2 resource bound:** The original contract required a 64 MiB-safe clean archive under audit growth. The real pre-fix archive was 106,373,120 bytes; the post-fix archive is 1,689,600 bytes. No script or budget change was made, consistent with the exhausted P6.2 code budget.
- **P6.2 clean-archive build:** Unchanged. `build-release.mjs` still archives `HEAD`, runs `npm ci`, typecheck, tests, build, and verification. Only raw audit evidence is omitted from the archive; all build inputs remain.
- **Phase 7 gates:** No gate was added, removed, or redefined. Release artifacts remain the four expected assets with `SHA256SUMS.txt` and unsigned local provenance.
- **Traceability:** Evidence remains in Git history at the tagged commit; provenance records the exact source commit and tree. Product-to-source traceability is unaffected.

## 9. Findings

No blocking findings. No non-blocking defects were identified.

Non-blocking observations:

1. Exported tar/zip retain an empty `docs/audit/evidence/` directory entry (zero files). Cosmetic; no build, test, or packaging effect.
2. Documentation inside the export retains relative links to `../evidence/...` that will be dangling in the source archive. No automated link check runs on the exported tree; cosmetic only.
3. GitHub's server-side source zip is expected to honor `export-ignore` (the same semantics were reproduced locally: 509,893-byte zip, zero evidence files). The actual GitHub-generated archive was not fetched because no network action is authorized in this review.

## 10. Limits and unexecuted gates

- Full `npm ci` / typecheck / tests / build / verify was not re-run here (root is running it; duplicate full tests were explicitly out of scope). Results are not claimed.
- Actual new remote CI, GitHub-generated source zip inspection, tag creation, and GitHub Release remain **NOT_EXECUTED** and root-owned.
- `main.js` was not rebuilt or hashed in this review.
- The 64 MiB `maxBuffer` in `scripts/build-release.mjs` remains unchanged because script edits are outside the authorized scope. The current non-evidence archive is 1.61 MiB; future growth of non-evidence source would require a separate authorized change.
- No Sigstore, cryptographic attestation, or remote build-provenance result is claimed or implied.

## 11. Verdict

**PASS.** The reviewed commit is exactly the scoped two-line `export-ignore` metadata addition. It reproduces the reported failure precisely, reduces the real build archive to 1.61 MiB, excludes only `docs/audit/evidence/` content from exports, preserves every tracked evidence file and every product/test/script/workflow/docs/license/manifest/lock path, introduces no nested-attribute or archive-semantics defect, and changes no runtime, test, dependency, or CI behavior. No self-repair was performed. Publication remains unauthorized and is root's decision.

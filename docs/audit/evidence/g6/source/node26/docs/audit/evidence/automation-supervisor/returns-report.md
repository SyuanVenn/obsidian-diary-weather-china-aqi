# AGY Worker-Return Wakeup Sidecar — Candidate Delivery Report

## Status
- **Delivery Status**: `CANDIDATE_READY_FOR_REVIEW`
- **Daemon Status**: **NOT STARTED** (`returns-daemon.pid` intentionally absent; root will review, test, and start the daemon).
- **Existing Quota Monitor**: Untouched (PID `286035`, existing `monitor.mjs`, `config.json`, `state.json`, `events.jsonl`, `monitor.test.mjs`, `report.md`, `result.json` unchanged).
- **Target Codex Thread**: `01a234b4-cb09-7460-abaa-0b4e059389d8` (no test continuation sent; no thread created or forked).

## Deliverables
- `/tmp/diary-agy-supervisor/returns-monitor.mjs` — zero-dependency Node.js ES module sidecar (45s default poll interval; `isMain` guard so importing does not start daemon).
- `/tmp/diary-agy-supervisor/returns-monitor.test.mjs` — deterministic isolated test suite (10 tests, all passing).
- `/tmp/diary-agy-supervisor/returns-config.json` — initial single-launch watch config for current launch `3828ee48` (`role: "worker"`, `cwd: "/tmp/diary-p43-worker"`, `evidenceDir: "/tmp/diary-p43-evidence"`).
- `/tmp/diary-agy-supervisor/returns-tests.txt` — recorded test execution output (`10/10` pass).
- `/tmp/diary-agy-supervisor/returns-report.md` — this candidate report.
- `/tmp/diary-agy-supervisor/returns-result.json` — machine-readable candidate summary.

## Architecture & Implemented Guarantees
1. **Single-Launch Watch Config (`returns-config.json`)**:
   - Dynamically re-loaded on every tick (`{ watchId, sessionId, cwd, evidenceDir, role, createdAt }`).
   - Maps `worker` -> `<evidenceDir>/result.json`, `reviewer` -> `<evidenceDir>/verdict.json`.
   - When `returns-config.json` changes to a new launch, clears any pending retry/wake state for the superseded `watchId` so obsolete tasks are never woken.
2. **Completion Receipt & Claude Background Agent Detection**:
   - **Fresh well-formed receipt**: Checks `stat.mtimeMs >= createdAtMs`, valid non-empty JSON object, non-empty completion status/verdict (`status`/`result`/`outcome`/`verdict`/`technical_verdict`), and excludes in-progress statuses (`RUNNING`, `IN_PROGRESS`, `WORKING`, `PENDING`, `QUEUED`, `STARTING`). Deduplicates by `receipt:<watchId>:<sha256>`.
   - **Native Claude background agent without receipt**: Queries `claude agents --json` (with `--all` fallback only if absent from active list), resolves exact ID (`id === sessionId || sessionId === sessionId`), ignores unrelated agents and `busy`/`working` states, and triggers on `idle`/`done`/`error`/`failed`/`stopped`/`exited`/`crashed`/`aborted`/`completed`. Reads only bounded tail metadata (`uuid`, `timestamp` of last `assistant` entry) from the Claude project transcript JSONL for deduplication (`agent:<watchId>:<lastAssistantUuidOrFallback>`).
3. **Root Idle & User-Interrupt Detection**:
   - Reads `quotaConfig.jsonlPath` using a bounded tail (`256 KiB` default) on initial boot/rotation and incremental offsets thereafter, inspecting **only** `event_msg` types `task_started`, `task_complete`, and `turn_aborted`.
   - Most recent `task_complete` => `idle`; `task_started` or `unknown` (including long turns whose start precedes the initial bounded tail) => `busy` (safe, no queue); final `task_complete` appended later is picked up incrementally.
   - Most recent `turn_aborted` with `reason === "interrupted"` => stops the sidecar cleanly rather than overriding the user's stop.
4. **Quota & Integration `STATE.json` Safety Gates**:
   - **Quota gate**: Reads quota `state.json` read-only; blocks wakeup whenever `activeArm !== null` OR `latestQuota.primary.usedPercent >= 100` OR `latestQuota.secondary.usedPercent >= 100` (even if `resetsAt` has elapsed) OR quota state is unreadable/malformed.
   - **Integration STATE gate**: Reuses `evaluateIntegrationState()` imported from `./monitor.mjs` (read-only); stops sidecar on `READY_FOR_RELEASE`, explicit human gates, or all pending tasks blocked; fails safe (`no queue`) on unreadable, malformed, or unknown `release_status`/`orchestrator_status`.
5. **Pre-Command Atomic Persistence, Dedup & Bounded Retries**:
   - Re-verifies watch config currency, root idle, quota clear, and STATE safety immediately before **every** attempt.
   - Atomically persists `activeWake` (`status: "enqueuing_uncertain"`) to `returns-state.json` **before** running `codex queue --thread ... --message ... --resume`, and reconciles `enqueuing_uncertain` on startup so mid-command crashes cannot repeat a wake.
   - Records `enqueued`, `enqueued_with_warning` (exit 0 with warning), and `enqueued_uncertain` (non-zero with `queued`/`enqueued` output) without retrying; retries only definite failures up to `maxWakeRetries: 3` with bounded backoff (`[15000, 45000, 90000]`).
6. **Wakeup Message**:
   - Includes `watchId`, `role`, `sessionId`, `cwd`, `evidenceDir`, and receipt path (plus `sha256` or `lastAssistantUuid`), and instructs root to reload `STATE.json`, reconcile actual workers/git/evidence, continue Phase 4–7 with independent QA and max 2 reworks, fall back to `agy` on HTTP 402, preserve dirty main workspace, honor human gates, and stop at `READY_FOR_RELEASE`.

## Verification Results
- `node --test --test-reporter=spec /tmp/diary-agy-supervisor/returns-monitor.test.mjs` -> **10/10 passed** (`returns-tests.txt`).
- No edits to `/tmp/diary-g02.Was4HG/integration`, project code, `STATE.json`, existing quota supervisor files, credentials, or user Vault.

## Launch Command for Root (after review)
```bash
nohup node /tmp/diary-agy-supervisor/returns-monitor.mjs --config /tmp/diary-agy-supervisor/returns-config.json --quota-config /tmp/diary-agy-supervisor/config.json >/tmp/diary-agy-supervisor/returns-daemon.log 2>&1 </dev/null &
```

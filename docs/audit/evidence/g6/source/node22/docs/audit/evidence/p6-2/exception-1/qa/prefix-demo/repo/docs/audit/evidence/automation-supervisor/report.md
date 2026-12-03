# AGY 5-Hour Quota Supervisor — Candidate Delivery Report

## Status
- **Delivery Status**: `CANDIDATE_READY_FOR_REVIEW`
- **Daemon Status**: **NOT STARTED** (`daemon.pid` intentionally absent; root will review and launch the detached daemon).
- **Target Codex Thread**: `01a234b4-cb09-7460-abaa-0b4e059389d8` (no test continuation sent; no thread created or forked).

## Root Review Fix Applied
- **Issue (`root-review-before.txt`)**: `processJsonlLine` previously cleared a `usage_limit_error` arm upon observing `task_complete` or `task_started`. A terminal `task_complete` following a definite usage-limit error is not evidence that quota recovered.
- **Fix in `/tmp/diary-agy-supervisor/monitor.mjs`**: Removed `task_complete`/`task_started` arm-clearing logic from `processJsonlLine`. Only fresh below-100% `rate_limits.primary` quota evidence (`used_percent < 100` in `handleRateLimits`) disarms an un-woken arm.
- **CLI `--config` Validation**: Extracted and exported `parseCliArgs(argv)` supporting `--config <path>`, `--config=<path>`, and `--once`, and verified end-to-end execution of `node /tmp/diary-agy-supervisor/monitor.mjs --config <custom-config> --once` in tests.

## Architecture & Implemented Guarantees
1. **Incremental JSONL Reader**: Reads `/home/primeverose/.codex/sessions/2026/12/02/rollout-2026-12-02T11-03-13-01a234b4-cb09-7460-abaa-0b4e059389d8.jsonl` incrementally in 256 KiB chunks, committing `reader.offset` only at complete `\n` boundaries to preserve partial/multi-byte UTF-8 lines, skipping malformed JSON lines safely, and resetting offset on inode change or file truncation. Never logs conversation text or secrets.
2. **Quota & Error Classification**:
   - Arms only on observed 300-minute exhaustion (`primary.used_percent >= 100` or `rate_limit_reached_type` primary), definite current usage-limit error tied to `resets_at`, or validated `wake-request.json`.
   - Ignores active sessions below 100%, stale historical errors, interrupted `turn_aborted`, and non-quota HTTP 402 (e.g., Claude insufficient balance).
   - Preserves armed state across `task_started`/`task_complete` unless fresh `< 100%` quota arrives.
3. **Weekly Quota & Safety Buffer**: Waits until `max(primaryResetsAt, weeklyResetsAt_if_exhausted) + 60s` (`resetBufferSec: 60`), recording `postponedReason: "weekly_quota_exhausted"` in state and `events.jsonl`. Never wakes before limit reset.
4. **Atomic Persistence, Dedup & Retry Policy**:
   - Atomically writes `state.json` (`write temp + fsync + rename`) **before** invoking `codex queue --thread ... --message ... --resume` (`enqueuing_uncertain`), preventing duplicate wakeups if crashed mid-command.
   - Exit `0` (even with resume warning on stdout/stderr) is recorded as `enqueued` / `enqueued_with_warning` in `wokenResets[armKey]` and never re-enqueued.
   - Non-zero failures retry up to `maxWakeRetries: 3` with bounded backoff (`15s`, `45s`, `90s`), unless output indicates uncertain enqueue success (`queued`/`enqueued`).
5. **Integration `STATE.json` Stop Conditions**:
   - Stops on `release_status === "READY_FOR_RELEASE"`, explicit human gate flags, or when no tasks are active (`RUNNING`/`VERIFYING`/`REWORK`/`READY`) and all pending tasks are directly or transitively `BLOCKED`.
   - Does **not** falsely stop for `P4.2` in `VERIFYING`.
6. **Continuation Prompt**: Instructs root to reload `docs/audit/orchestration/STATE.json` and evidence in `/tmp/diary-g02.Was4HG/integration`, reconcile existing Claude/agy workers, continue Phase 4–7 with independent QA and max 2 reworks, fall back to `agy` on Claude HTTP 402, preserve the dirty main workspace, avoid publishing/real Vault/license decisions, honor human blockers, and stop at `READY_FOR_RELEASE`.

## Verification Results
- `node --test --test-reporter=spec /tmp/diary-agy-supervisor/monitor.test.mjs /tmp/diary-agy-supervisor/root-review.test.mjs` -> **13/13 passed** (`tests.txt`).
- `node --test --test-reporter=spec /tmp/diary-agy-supervisor/root-review.test.mjs` -> **1/1 passed** (`root-review-after.txt`).
- No modifications made to `/tmp/diary-g02.Was4HG/integration`, main workspace, credentials, app settings, or user Vault.

## Reboot / Suspend Limitation & Launch Command
- **Limitation**: The host machine must remain awake (no reboot, suspend, or hibernation). All supervisor files live in `/tmp/diary-agy-supervisor` (volatile across reboot), and `/etc/systemd/logind.conf` has default commented settings (`#HandleLidSwitch=suspend`, `#IdleAction=ignore`). No systemd unit or external service was installed.
- **Launch command for root (after review)**:
  ```bash
  nohup node /tmp/diary-agy-supervisor/monitor.mjs --config /tmp/diary-agy-supervisor/config.json >/tmp/diary-agy-supervisor/daemon.log 2>&1 </dev/null &
  ```

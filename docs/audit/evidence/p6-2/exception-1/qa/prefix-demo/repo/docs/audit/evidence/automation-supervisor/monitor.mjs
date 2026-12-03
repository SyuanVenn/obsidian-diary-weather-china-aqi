#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DEFAULT_CONFIG_PATH = '/tmp/diary-agy-supervisor/config.json';
const MIN_EPOCH_SEC = 1_700_000_000;
const MAX_EPOCH_SEC = 4_102_444_800; // 2100-01-01T00:00:00Z
const MAX_FUTURE_RESET_SEC = 35 * 86400; // allow up to 5 weeks for weekly/edge sanity
const MAX_REQUEST_FUTURE_SEC = 14 * 86400;
const CHUNK_SIZE_BYTES = 256 * 1024;
const MAX_LINE_BYTES = 32 * 1024 * 1024;
const STALE_ERROR_AGE_SEC = 6 * 3600;

let atomicCounter = 0;

/**
 * Atomically write JSON data to disk using temp file + fsync + rename.
 * @param {string} filePath
 * @param {unknown} data
 */
export function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  atomicCounter += 1;
  const tmpPath = `${filePath}.tmp.${process.pid}.${atomicCounter}`;
  const payload = JSON.stringify(data, null, 2) + '\n';
  const fd = fs.openSync(tmpPath, 'w', 0o644);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

/**
 * Append one JSON line to events log with fsync.
 * @param {string} eventsPath
 * @param {Record<string, unknown>} event
 */
export function appendEvent(eventsPath, event) {
  const dir = path.dirname(eventsPath);
  fs.mkdirSync(dir, { recursive: true });
  const line = JSON.stringify(event) + '\n';
  const fd = fs.openSync(eventsPath, 'a', 0o644);
  try {
    fs.writeFileSync(fd, line, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function createInitialState() {
  return {
    schemaVersion: 1,
    daemon: {
      pid: null,
      running: false,
      startedAtMs: null,
      lastPollAtMs: null,
      stoppedAtMs: null,
      stopReason: null,
    },
    reader: {
      inode: null,
      dev: null,
      offset: 0,
      sourceMissing: false,
      malformedLines: 0,
    },
    latestQuota: null,
    activeArm: null,
    wokenResets: {},
    requestFileDigestSeen: null,
    lastInvalidRequestDigest: null,
    lastStopEvaluation: null,
  };
}

export function loadState(statePath) {
  if (!fs.existsSync(statePath)) {
    return createInitialState();
  }
  const raw = fs.readFileSync(statePath, 'utf8');
  const parsed = JSON.parse(raw);
  const base = createInitialState();
  return {
    ...base,
    ...parsed,
    daemon: { ...base.daemon, ...(parsed.daemon || {}) },
    reader: { ...base.reader, ...(parsed.reader || {}) },
    wokenResets: { ...(parsed.wokenResets || {}) },
  };
}

function parseTimestampMs(ts) {
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts > 1e12 ? ts : ts * 1000;
  }
  if (typeof ts === 'string' && ts.trim()) {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isValidUnixSeconds(val) {
  return (
    typeof val === 'number' &&
    Number.isInteger(val) &&
    val >= MIN_EPOCH_SEC &&
    val <= MAX_EPOCH_SEC
  );
}

function truncatePreview(text, maxLen = 400) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen)}...`;
}

/**
 * Determine whether a JSONL event_msg payload represents a non-quota HTTP 402
 * or a definite Codex usage/rate-limit exhaustion error.
 */
export function classifyErrorPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { kind: 'ignore', reason: 'not_object' };
  }
  const pType = String(payload.type || '');
  if (pType !== 'error' && pType !== 'turn_aborted' && pType !== 'stream_error') {
    return { kind: 'ignore', reason: 'not_error_type' };
  }

  const errInfo = String(
    payload.codex_error_info ??
      payload.error_type ??
      payload.code ??
      (payload.error && typeof payload.error === 'object'
        ? payload.error.type || payload.error.code || ''
        : '') ??
      ''
  );
  const reasonStr = String(payload.reason ?? '');
  const msgStr =
    typeof payload.message === 'string'
      ? payload.message
      : payload.error && typeof payload.error === 'object' && typeof payload.error.message === 'string'
        ? payload.error.message
        : '';
  const combined = `${errInfo} ${reasonStr} ${msgStr}`;

  // Ignore non-quota HTTP 402 (e.g. Claude/Anthropic Insufficient Balance).
  if (/\b402\b|http\s*402|payment\s*required|insufficient\s*balance/i.test(combined)) {
    return { kind: 'nonquota_http_402', reason: 'http_402_ignored' };
  }

  // Ignore user/system interrupts or non-quota aborts.
  if (pType === 'turn_aborted' && reasonStr === 'interrupted' && !errInfo) {
    return { kind: 'ignore', reason: 'interrupted_turn' };
  }

  // Transient retryable warnings should not arm unless definite usage limit reached.
  if (payload.will_retry === true && !/usage_limit|usageLimit/i.test(errInfo)) {
    return { kind: 'ignore', reason: 'transient_retry' };
  }

  const hasUsageLimitInfo =
    /usage_limit|usageLimit|usage_limit_reached|UsageLimitExceeded|quota_exhausted/i.test(errInfo);
  const hasUsageLimitMsg =
    /you['’]?ve hit your usage limit|usage limit reached|5[- ]?hour.*limit|codex.*usage limit|rate limit.*resets?/i.test(
      msgStr
    );

  if (!hasUsageLimitInfo && !hasUsageLimitMsg) {
    return { kind: 'ignore', reason: 'non_quota_error' };
  }

  const explicitResetsAt =
    payload.resets_at ??
    payload.rate_limits?.primary?.resets_at ??
    (payload.error && typeof payload.error === 'object' ? payload.error.resets_at : null) ??
    null;

  const secondaryResetsAt =
    payload.secondary_resets_at ?? payload.rate_limits?.secondary?.resets_at ?? null;
  const secondaryUsedPercent = payload.rate_limits?.secondary?.used_percent ?? null;

  return {
    kind: 'usage_limit_error',
    errorTag: errInfo || pType,
    explicitResetsAt: isValidUnixSeconds(explicitResetsAt) ? explicitResetsAt : null,
    secondaryResetsAt: isValidUnixSeconds(secondaryResetsAt) ? secondaryResetsAt : null,
    secondaryExhausted:
      typeof secondaryUsedPercent === 'number' && Number.isFinite(secondaryUsedPercent)
        ? secondaryUsedPercent >= 100
        : false,
  };
}

/**
 * Evaluate integration STATE.json stop conditions.
 * Does NOT stop for active/verifying tasks like P4.2 VERIFYING.
 */
export function evaluateIntegrationState(stateObj) {
  if (!stateObj || typeof stateObj !== 'object' || Array.isArray(stateObj)) {
    return { shouldStop: false, reason: 'invalid_state_object', details: null };
  }

  const releaseStatus = stateObj.release_status;
  if (releaseStatus === 'READY_FOR_RELEASE') {
    return {
      shouldStop: true,
      reason: 'release_status_READY_FOR_RELEASE',
      details: { release_status: releaseStatus },
    };
  }
  if (releaseStatus === 'HUMAN_GATE' || releaseStatus === 'BLOCKED') {
    return {
      shouldStop: true,
      reason: `release_status_${releaseStatus}`,
      details: { release_status: releaseStatus },
    };
  }

  const explicitGateFlag =
    stateObj.human_gate === true ||
    stateObj.awaiting_human === true ||
    stateObj.blocked_by_human === true ||
    (stateObj.human_gate &&
      typeof stateObj.human_gate === 'object' &&
      stateObj.human_gate.active === true) ||
    (typeof stateObj.human_gate === 'string' && stateObj.human_gate.trim().length > 0) ||
    stateObj.orchestrator_status === 'HUMAN_GATE' ||
    stateObj.orchestrator_status === 'BLOCKED';

  if (explicitGateFlag) {
    return {
      shouldStop: true,
      reason: 'explicit_human_gate',
      details: {
        human_gate: stateObj.human_gate ?? null,
        orchestrator_status: stateObj.orchestrator_status ?? null,
      },
    };
  }

  const tasks = stateObj.tasks && typeof stateObj.tasks === 'object' ? stateObj.tasks : null;
  if (!tasks) {
    return { shouldStop: false, reason: 'no_tasks_map', details: null };
  }

  const activeStatuses = new Set(['RUNNING', 'VERIFYING', 'REWORK', 'READY']);
  const completedStatuses = new Set(['PASS', 'REPORTED_COMPLETE', 'NOT APPLICABLE', 'NOT_APPLICABLE']);

  const entries = Object.entries(tasks);
  const activeTasks = [];
  const blockedTasks = new Set();
  const deferredTasks = new Set();
  const pendingTasks = [];

  for (const [taskId, task] of entries) {
    if (!task || typeof task !== 'object') continue;
    const status = String(task.status || '').toUpperCase();
    if (activeStatuses.has(status)) {
      activeTasks.push({ taskId, status });
    } else if (status === 'BLOCKED') {
      blockedTasks.add(taskId);
    } else if (status === 'DEFERRED') {
      deferredTasks.add(taskId);
    } else if (!completedStatuses.has(status)) {
      pendingTasks.push({
        taskId,
        status,
        depends_on: Array.isArray(task.depends_on) ? task.depends_on : [],
      });
    }
  }

  // Never falsely stop while any task is actively executing or verifying (e.g. P4.2 VERIFYING).
  if (activeTasks.length > 0) {
    return {
      shouldStop: false,
      reason: 'active_tasks_present',
      details: { activeTasks },
    };
  }

  // Check pending product_decisions when no task is active.
  const productDecisions =
    stateObj.product_decisions && typeof stateObj.product_decisions === 'object'
      ? Object.entries(stateObj.product_decisions)
      : [];
  const pendingDecisions = productDecisions
    .filter(([, pd]) => {
      if (!pd || typeof pd !== 'object') return false;
      const s = String(pd.status || '').toUpperCase();
      return s === 'PENDING' || s === 'AWAITING_APPROVAL' || s === 'HUMAN_GATE' || s === 'BLOCKED';
    })
    .map(([k]) => k);

  if (blockedTasks.size === 0 && pendingDecisions.length === 0) {
    return {
      shouldStop: false,
      reason: 'unblocked_or_idle',
      details: { pendingCount: pendingTasks.length },
    };
  }

  // Propagate dependency block across pending tasks.
  const transitivelyBlocked = new Set([...blockedTasks, ...deferredTasks]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of pendingTasks) {
      if (transitivelyBlocked.has(t.taskId)) continue;
      if (t.depends_on.some((dep) => transitivelyBlocked.has(dep))) {
        transitivelyBlocked.add(t.taskId);
        changed = true;
      }
    }
  }

  const runnablePending = pendingTasks.filter((t) => !transitivelyBlocked.has(t.taskId));
  if (runnablePending.length === 0 && (blockedTasks.size > 0 || pendingDecisions.length > 0)) {
    return {
      shouldStop: true,
      reason: blockedTasks.size > 0 ? 'all_pending_tasks_blocked' : 'explicit_human_gate_product_decision',
      details: {
        blockedTasks: [...blockedTasks],
        pendingDecisions,
        pendingTasks: pendingTasks.map((t) => t.taskId),
      },
    };
  }

  return {
    shouldStop: false,
    reason: 'runnable_pending_tasks_exist',
    details: {
      runnablePending: runnablePending.map((t) => t.taskId),
      blockedTasks: [...blockedTasks],
    },
  };
}

/**
 * Validate an explicit wake-request.json file.
 */
export function validateRequestPayload(rawText, expectedThreadId, nowSec) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return { valid: false, reason: `invalid_json: ${err.message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, reason: 'request_not_object' };
  }
  if (typeof parsed.threadId !== 'string' || parsed.threadId !== expectedThreadId) {
    return { valid: false, reason: 'threadId_mismatch_or_missing' };
  }
  if (parsed.exhausted !== true) {
    return { valid: false, reason: 'exhausted_not_true' };
  }
  const resetsAt = parsed.resetsAt ?? parsed.resets_at;
  if (typeof resetsAt === 'number' && resetsAt > 1e11) {
    return { valid: false, reason: 'resetsAt_appears_milliseconds_expected_unix_seconds' };
  }
  if (!isValidUnixSeconds(resetsAt)) {
    return { valid: false, reason: 'invalid_resetsAt' };
  }
  if (resetsAt > nowSec + MAX_REQUEST_FUTURE_SEC) {
    return { valid: false, reason: 'resetsAt_too_far_in_future' };
  }

  const weeklyResetsAt =
    parsed.weeklyResetsAt ?? parsed.weekly_resets_at ?? parsed.secondaryResetsAt ?? null;
  if (weeklyResetsAt !== null && weeklyResetsAt !== undefined) {
    if (typeof weeklyResetsAt === 'number' && weeklyResetsAt > 1e11) {
      return { valid: false, reason: 'weeklyResetsAt_appears_milliseconds_expected_unix_seconds' };
    }
    if (!isValidUnixSeconds(weeklyResetsAt)) {
      return { valid: false, reason: 'invalid_weeklyResetsAt' };
    }
    if (weeklyResetsAt > nowSec + MAX_FUTURE_RESET_SEC) {
      return { valid: false, reason: 'weeklyResetsAt_too_far_in_future' };
    }
  }

  let requestedAtMs = null;
  if (parsed.requestedAt !== undefined && parsed.requestedAt !== null) {
    requestedAtMs = parseTimestampMs(parsed.requestedAt);
    if (requestedAtMs === null) {
      return { valid: false, reason: 'invalid_requestedAt' };
    }
  }

  return {
    valid: true,
    data: {
      threadId: parsed.threadId,
      resetsAt,
      weeklyResetsAt: weeklyResetsAt ?? null,
      requestedAtMs,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 120)
          : 'explicit_request_file',
    },
  };
}

/**
 * Default command runner executing `codex queue --thread <T> --message <M> --resume`
 * without a shell, returning { exitCode, stdout, stderr, error }.
 */
export function defaultRunQueueCommand(codexCommand, args, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(codexCommand, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
    const stdoutChunks = [];
    const stderrChunks = [];

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {}
      resolve({
        exitCode: null,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        error: `command_timeout_${timeoutMs}ms`,
      });
    }, timeoutMs);

    child.stdout.on('data', (d) => stdoutChunks.push(d));
    child.stderr.on('data', (d) => stderrChunks.push(d));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: null,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        error: err.message,
      });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        error: null,
      });
    });
  });
}

export class SupervisorMonitor {
  constructor(config, deps = {}) {
    this.config = config;
    this.nowMs = deps.nowMs || (() => Date.now());
    this.runQueueCommand =
      deps.runQueueCommand ||
      ((cmd, args, timeoutMs) => defaultRunQueueCommand(cmd, args, timeoutMs));
    this.state = loadState(this.config.statePath);
    this._stopped = false;
    this._reconciledOnBoot = false;
  }

  emitEvent(type, details = {}) {
    appendEvent(this.config.eventsPath, {
      ts: new Date(this.nowMs()).toISOString(),
      type,
      ...details,
    });
  }

  persistState() {
    writeJsonAtomic(this.config.statePath, this.state);
  }

  /**
   * Reconcile any mid-enqueue crash from a previous process so restart never spams.
   */
  reconcileRestartUncertainty() {
    const arm = this.state.activeArm;
    if (arm && arm.status === 'enqueuing_uncertain') {
      const armKey = String(arm.primaryResetsAt);
      this.state.wokenResets[armKey] = {
        status: 'uncertain_on_restart',
        armKey,
        primaryResetsAt: arm.primaryResetsAt,
        weeklyResetsAt: arm.weeklyResetsAt ?? null,
        effectiveResetsAt: arm.effectiveResetsAt,
        recordedAtMs: this.nowMs(),
        attempts: arm.attempts || 1,
      };
      this.state.activeArm = null;
      this.persistState();
      this.emitEvent('wake_uncertain_on_restart', {
        armKey,
        primaryResetsAt: arm.primaryResetsAt,
      });
    }
  }

  /**
   * Incrementally read complete lines from jsonlPath, handling partial lines and rotation.
   */
  readNewJsonlEvents() {
    const jsonlPath = this.config.jsonlPath;
    let stat;
    try {
      stat = fs.statSync(jsonlPath);
    } catch (err) {
      if (err.code === 'ENOENT') {
        if (!this.state.reader.sourceMissing) {
          this.state.reader.sourceMissing = true;
          this.emitEvent('jsonl_missing', { path: jsonlPath });
        }
        return;
      }
      throw err;
    }

    if (this.state.reader.sourceMissing) {
      this.state.reader.sourceMissing = false;
      this.emitEvent('jsonl_found', { path: jsonlPath, size: stat.size });
    }

    const inode = Number(stat.ino);
    const dev = Number(stat.dev);
    if (
      this.state.reader.inode !== null &&
      (inode !== this.state.reader.inode || stat.size < this.state.reader.offset)
    ) {
      this.emitEvent('jsonl_rotated_or_truncated', {
        prevInode: this.state.reader.inode,
        newInode: inode,
        prevOffset: this.state.reader.offset,
        newSize: stat.size,
      });
      this.state.reader.offset = 0;
    }
    this.state.reader.inode = inode;
    this.state.reader.dev = dev;

    if (stat.size <= this.state.reader.offset) {
      return;
    }

    const fd = fs.openSync(jsonlPath, 'r');
    let cursor = this.state.reader.offset;
    let lastCommittedOffset = this.state.reader.offset;
    let remainder = Buffer.alloc(0);

    try {
      const chunkBuf = Buffer.allocUnsafe(CHUNK_SIZE_BYTES);
      while (cursor < stat.size) {
        const toRead = Math.min(CHUNK_SIZE_BYTES, stat.size - cursor);
        const bytesRead = fs.readSync(fd, chunkBuf, 0, toRead, cursor);
        if (bytesRead <= 0) break;

        const slice = chunkBuf.subarray(0, bytesRead);
        const combined = remainder.length > 0 ? Buffer.concat([remainder, slice]) : slice;

        let lineStart = 0;
        let nlIdx = combined.indexOf(0x0a, lineStart);
        while (nlIdx !== -1) {
          const lineBuf = combined.subarray(lineStart, nlIdx);
          const lineText = lineBuf.toString('utf8');
          const lineEndFileOffset = cursor - remainder.length + nlIdx + 1;
          this.processJsonlLine(lineText, lineEndFileOffset);
          lastCommittedOffset = lineEndFileOffset;
          lineStart = nlIdx + 1;
          nlIdx = combined.indexOf(0x0a, lineStart);
        }

        remainder = Buffer.from(combined.subarray(lineStart));
        if (remainder.length > MAX_LINE_BYTES) {
          // Guard against unbounded memory growth if a corrupted line lacks newlines.
          this.state.reader.malformedLines += 1;
          this.emitEvent('oversized_line_skipped', {
            offset: lastCommittedOffset,
            bytes: remainder.length,
          });
          lastCommittedOffset = cursor + bytesRead;
          remainder = Buffer.alloc(0);
        }

        cursor += bytesRead;
      }
    } finally {
      fs.closeSync(fd);
    }

    this.state.reader.offset = lastCommittedOffset;
  }

  processJsonlLine(lineText, endOffset) {
    const trimmed = lineText.trim();
    if (!trimmed) return;

    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      this.state.reader.malformedLines += 1;
      this.emitEvent('malformed_jsonl_line', {
        endOffset,
        length: trimmed.length,
      });
      return;
    }

    if (!obj || typeof obj !== 'object' || obj.type !== 'event_msg' || !obj.payload) {
      return;
    }

    const payload = obj.payload;
    const eventTsMs = parseTimestampMs(obj.timestamp);
    const nowMs = this.nowMs();
    const nowSec = Math.floor(nowMs / 1000);

    if (payload.rate_limits && typeof payload.rate_limits === 'object') {
      this.handleRateLimits(payload.rate_limits, eventTsMs, obj.timestamp || null, nowMs);
    }

    const errClass = classifyErrorPayload(payload);
    if (errClass.kind === 'nonquota_http_402') {
      this.emitEvent('ignored_nonquota_http_402', {
        endOffset,
        eventTimestamp: obj.timestamp || null,
      });
      return;
    }
    if (errClass.kind === 'usage_limit_error') {
      this.handleUsageLimitError(errClass, eventTsMs, obj.timestamp || null, nowMs, nowSec);
    }
  }

  handleRateLimits(rateLimits, eventTsMs, eventTimestamp, nowMs) {
    const rawPrimary =
      rateLimits.primary && typeof rateLimits.primary === 'object' ? rateLimits.primary : null;
    const rawSecondary =
      rateLimits.secondary && typeof rateLimits.secondary === 'object' ? rateLimits.secondary : null;

    let primary = null;
    if (rawPrimary) {
      const wm = rawPrimary.window_minutes;
      const validWindow = wm === undefined || wm === null || wm === 300;
      if (
        validWindow &&
        typeof rawPrimary.used_percent === 'number' &&
        Number.isFinite(rawPrimary.used_percent) &&
        isValidUnixSeconds(rawPrimary.resets_at)
      ) {
        primary = {
          usedPercent: rawPrimary.used_percent,
          resetsAt: rawPrimary.resets_at,
          windowMinutes: wm ?? 300,
        };
      }
    }

    let secondary = null;
    if (rawSecondary) {
      const wm = rawSecondary.window_minutes;
      const validWindow = wm === undefined || wm === null || wm === 10080;
      if (
        validWindow &&
        typeof rawSecondary.used_percent === 'number' &&
        Number.isFinite(rawSecondary.used_percent) &&
        isValidUnixSeconds(rawSecondary.resets_at)
      ) {
        secondary = {
          usedPercent: rawSecondary.used_percent,
          resetsAt: rawSecondary.resets_at,
          windowMinutes: wm ?? 10080,
        };
      }
    }

    if (!primary && !secondary) {
      return;
    }

    const reachedType = rateLimits.rate_limit_reached_type ?? null;
    this.state.latestQuota = {
      observedAtMs: nowMs,
      eventTsMs,
      eventTimestamp,
      primary: primary ?? this.state.latestQuota?.primary ?? null,
      secondary: secondary ?? this.state.latestQuota?.secondary ?? null,
      rateLimitReachedType: reachedType,
    };

    const primaryExhausted =
      primary !== null &&
      (primary.usedPercent >= 100 ||
        reachedType === 'primary' ||
        reachedType === 'five_hour' ||
        reachedType === '300m');

    const secondarySnapshot = this.state.latestQuota.secondary;
    const secondaryExhausted =
      secondarySnapshot !== null &&
      (secondarySnapshot.usedPercent >= 100 ||
        reachedType === 'secondary' ||
        reachedType === 'weekly' ||
        reachedType === '10080m');

    if (primaryExhausted) {
      this.armForExhaustion({
        source: 'rate_limits_primary',
        primaryResetsAt: primary.resetsAt,
        weeklyResetsAt: secondaryExhausted ? secondarySnapshot.resetsAt : null,
        reason: secondaryExhausted ? 'primary_and_weekly_exhausted' : 'primary_used_percent_100',
        observedAtMs: eventTsMs ?? nowMs,
      });
    } else if (primary !== null && primary.usedPercent < 100) {
      // Session is active below 100%: clear any non-request-file arm (or stale request-file arm).
      if (this.state.activeArm) {
        const shouldDisarm =
          this.state.activeArm.source !== 'request_file' ||
          (eventTsMs !== null &&
            this.state.activeArm.observedAtMs !== null &&
            eventTsMs > this.state.activeArm.observedAtMs);
        if (shouldDisarm) {
          this.emitEvent('arm_disarmed_below_100', {
            usedPercent: primary.usedPercent,
            primaryResetsAt: primary.resetsAt,
            previousArmKey: String(this.state.activeArm.primaryResetsAt),
          });
          this.state.activeArm = null;
        }
      }
    } else if (secondaryExhausted && this.state.activeArm) {
      // Already armed; apply weekly postponement if weekly reset is later.
      this.applyWeeklyPostponement(secondarySnapshot.resetsAt);
    }
  }

  handleUsageLimitError(errClass, eventTsMs, eventTimestamp, nowMs, nowSec) {
    const fallbackResetsAt = this.state.latestQuota?.primary?.resetsAt ?? null;
    const resetsAt = errClass.explicitResetsAt ?? fallbackResetsAt;
    if (!isValidUnixSeconds(resetsAt)) {
      this.emitEvent('ignored_usage_limit_error_no_reset', {
        errorTag: errClass.errorTag,
        eventTimestamp,
      });
      return;
    }

    // Ignore clearly stale historical errors whose reset already passed long ago.
    if (resetsAt + STALE_ERROR_AGE_SEC < nowSec) {
      this.emitEvent('ignored_stale_usage_limit_error', {
        errorTag: errClass.errorTag,
        resetsAt,
        eventTimestamp,
      });
      return;
    }

    const latestWeekly = this.state.latestQuota?.secondary;
    const weeklyExhausted =
      errClass.secondaryExhausted ||
      (latestWeekly && latestWeekly.usedPercent >= 100);
    const weeklyResetsAt = weeklyExhausted
      ? errClass.secondaryResetsAt ?? latestWeekly?.resetsAt ?? null
      : null;

    this.armForExhaustion({
      source: 'usage_limit_error',
      primaryResetsAt: resetsAt,
      weeklyResetsAt,
      reason: `error:${errClass.errorTag}`,
      observedAtMs: eventTsMs ?? nowMs,
    });
  }

  applyWeeklyPostponement(weeklyResetsAt) {
    if (!this.state.activeArm || !isValidUnixSeconds(weeklyResetsAt)) return;
    const arm = this.state.activeArm;
    const newEffective = Math.max(arm.primaryResetsAt, weeklyResetsAt);
    if (arm.weeklyResetsAt !== weeklyResetsAt || newEffective > arm.effectiveResetsAt) {
      arm.weeklyResetsAt = weeklyResetsAt;
      if (newEffective > arm.effectiveResetsAt) {
        arm.effectiveResetsAt = newEffective;
        arm.postponedReason = 'weekly_quota_exhausted';
        this.emitEvent('arm_postponed_weekly_quota', {
          armKey: String(arm.primaryResetsAt),
          primaryResetsAt: arm.primaryResetsAt,
          weeklyResetsAt,
          effectiveResetsAt: newEffective,
          reason: 'weekly_quota_exhausted',
        });
      }
    }
  }

  armForExhaustion({ source, primaryResetsAt, weeklyResetsAt, reason, observedAtMs }) {
    const armKey = String(primaryResetsAt);
    if (this.state.wokenResets[armKey]) {
      return;
    }

    const validWeekly = isValidUnixSeconds(weeklyResetsAt) ? weeklyResetsAt : null;
    const effectiveResetsAt = validWeekly
      ? Math.max(primaryResetsAt, validWeekly)
      : primaryResetsAt;
    const postponedReason =
      validWeekly && validWeekly > primaryResetsAt ? 'weekly_quota_exhausted' : null;

    if (this.state.activeArm && String(this.state.activeArm.primaryResetsAt) === armKey) {
      // Preserve attempt counters on same reset timestamp, only update weekly postponement if later.
      if (validWeekly) {
        this.applyWeeklyPostponement(validWeekly);
      }
      return;
    }

    this.state.activeArm = {
      armKey,
      source,
      primaryResetsAt,
      weeklyResetsAt: validWeekly,
      effectiveResetsAt,
      postponedReason,
      reason,
      observedAtMs,
      armedAtMs: this.nowMs(),
      status: 'armed',
      attempts: 0,
      nextRetryAtMs: null,
      lastAttemptAtMs: null,
      lastError: null,
    };

    this.emitEvent('armed', {
      armKey,
      source,
      primaryResetsAt,
      weeklyResetsAt: validWeekly,
      effectiveResetsAt,
      postponedReason,
      reason,
    });
  }

  /**
   * Check optional explicit request file if errors lacked quota events.
   */
  checkRequestFile(nowSec) {
    const reqPath = this.config.requestFilePath;
    if (!reqPath || !fs.existsSync(reqPath)) {
      return;
    }

    let raw;
    try {
      raw = fs.readFileSync(reqPath, 'utf8');
    } catch {
      return;
    }

    const digest = crypto.createHash('sha256').update(raw).digest('hex');
    const validation = validateRequestPayload(raw, this.config.threadId, nowSec);
    if (!validation.valid) {
      if (this.state.lastInvalidRequestDigest !== digest) {
        this.state.lastInvalidRequestDigest = digest;
        this.emitEvent('invalid_request_file', {
          reason: validation.reason,
        });
      }
      return;
    }

    const data = validation.data;
    const latestPrimary = this.state.latestQuota?.primary;
    const latestQuotaTsMs = this.state.latestQuota?.eventTsMs ?? this.state.latestQuota?.observedAtMs;
    if (
      latestPrimary &&
      latestPrimary.usedPercent < 100 &&
      data.requestedAtMs !== null &&
      latestQuotaTsMs !== null &&
      latestQuotaTsMs > data.requestedAtMs
    ) {
      // Newer below-100% quota event superseded this request file.
      return;
    }

    this.state.requestFileDigestSeen = digest;
    this.armForExhaustion({
      source: 'request_file',
      primaryResetsAt: data.resetsAt,
      weeklyResetsAt: data.weeklyResetsAt,
      reason: data.reason,
      observedAtMs: data.requestedAtMs ?? this.nowMs(),
    });
  }

  checkStopCondition() {
    const statePath = this.config.integrationStatePath;
    if (!statePath) return { shouldStop: false, reason: 'no_integration_state_path' };

    let parsed;
    try {
      const raw = fs.readFileSync(statePath, 'utf8');
      parsed = JSON.parse(raw);
    } catch (err) {
      this.emitEvent('integration_state_read_warning', {
        error: err.message,
      });
      return { shouldStop: false, reason: 'integration_state_unreadable' };
    }

    const evaluation = evaluateIntegrationState(parsed);
    this.state.lastStopEvaluation = {
      atMs: this.nowMs(),
      ...evaluation,
    };
    return evaluation;
  }

  async attemptWakeIfDue(nowMs, nowSec) {
    const arm = this.state.activeArm;
    if (!arm) return { action: 'none' };

    const armKey = String(arm.primaryResetsAt);
    if (this.state.wokenResets[armKey]) {
      this.state.activeArm = null;
      this.persistState();
      return { action: 'dedup_already_woken' };
    }

    const wakeAtSec = arm.effectiveResetsAt + (this.config.resetBufferSec ?? 60);
    if (nowSec < wakeAtSec) {
      return { action: 'waiting_for_reset', wakeAtSec, remainingSec: wakeAtSec - nowSec };
    }

    if (arm.nextRetryAtMs && nowMs < arm.nextRetryAtMs) {
      return { action: 'waiting_for_retry_backoff', nextRetryAtMs: arm.nextRetryAtMs };
    }

    // Re-verify integration STATE stop conditions right before enqueuing.
    const stopEval = this.checkStopCondition();
    if (stopEval.shouldStop) {
      this.emitEvent('stopped_before_wake', {
        armKey,
        stopReason: stopEval.reason,
        details: stopEval.details,
      });
      this.state.activeArm = null;
      this.persistState();
      return { action: 'stopped', stopEval };
    }

    arm.attempts = (arm.attempts || 0) + 1;
    arm.status = 'enqueuing_uncertain';
    arm.lastAttemptAtMs = nowMs;
    this.persistState();

    this.emitEvent('wake_attempt', {
      armKey,
      attempt: arm.attempts,
      primaryResetsAt: arm.primaryResetsAt,
      weeklyResetsAt: arm.weeklyResetsAt,
      effectiveResetsAt: arm.effectiveResetsAt,
    });

    const args = [
      'queue',
      '--thread',
      this.config.threadId,
      '--message',
      this.config.continueMessage,
      '--resume',
    ];

    const res = await this.runQueueCommand(
      this.config.codexCommand || 'codex',
      args,
      this.config.commandTimeoutMs ?? 60000
    );

    const stdoutPreview = truncatePreview(res.stdout);
    const stderrPreview = truncatePreview(res.stderr);
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;

    if (res.exitCode === 0 && !res.error) {
      const warningDetected =
        /\bwarn(ing)?\b|failed\s+to\s+resume|could\s+not\s+resume|resume\s+failed|daemon\s+not\s+running/i.test(
          combined
        );
      this.state.wokenResets[armKey] = {
        status: warningDetected ? 'enqueued_with_warning' : 'enqueued',
        armKey,
        primaryResetsAt: arm.primaryResetsAt,
        weeklyResetsAt: arm.weeklyResetsAt ?? null,
        effectiveResetsAt: arm.effectiveResetsAt,
        wokenAtMs: this.nowMs(),
        attempts: arm.attempts,
        exitCode: 0,
        warningDetected,
        stdoutPreview,
        stderrPreview,
      };
      this.state.activeArm = null;
      this.persistState();
      this.emitEvent(warningDetected ? 'wake_enqueued_with_warning' : 'wake_succeeded', {
        armKey,
        attempts: arm.attempts,
        warningDetected,
        stdoutPreview,
        stderrPreview,
      });
      return { action: warningDetected ? 'enqueued_with_warning' : 'enqueued' };
    }

    // If command failed after possibly enqueuing, do not spam retries.
    const uncertainEnqueue = /\bqueued\b|\benqueued\b|message\s+queued/i.test(combined);
    if (uncertainEnqueue) {
      this.state.wokenResets[armKey] = {
        status: 'enqueued_uncertain',
        armKey,
        primaryResetsAt: arm.primaryResetsAt,
        weeklyResetsAt: arm.weeklyResetsAt ?? null,
        effectiveResetsAt: arm.effectiveResetsAt,
        wokenAtMs: this.nowMs(),
        attempts: arm.attempts,
        exitCode: res.exitCode,
        error: res.error,
        stdoutPreview,
        stderrPreview,
      };
      this.state.activeArm = null;
      this.persistState();
      this.emitEvent('wake_uncertain_no_retry', {
        armKey,
        attempts: arm.attempts,
        exitCode: res.exitCode,
        error: res.error,
        stdoutPreview,
        stderrPreview,
      });
      return { action: 'enqueued_uncertain' };
    }

    const maxRetries = this.config.maxWakeRetries ?? 3;
    if (arm.attempts < maxRetries) {
      const backoffTable = Array.isArray(this.config.retryBackoffMs)
        ? this.config.retryBackoffMs
        : [15000, 45000, 90000];
      const backoffMs =
        backoffTable[Math.min(arm.attempts - 1, backoffTable.length - 1)] ?? 60000;
      arm.status = 'retry_scheduled';
      arm.nextRetryAtMs = this.nowMs() + backoffMs;
      arm.lastError = res.error || stderrPreview || `exit_${res.exitCode}`;
      this.persistState();
      this.emitEvent('wake_retry_scheduled', {
        armKey,
        attempt: arm.attempts,
        nextRetryAtMs: arm.nextRetryAtMs,
        backoffMs,
        exitCode: res.exitCode,
        error: arm.lastError,
      });
      return { action: 'retry_scheduled', nextRetryAtMs: arm.nextRetryAtMs };
    }

    this.state.wokenResets[armKey] = {
      status: 'failed_max_retries',
      armKey,
      primaryResetsAt: arm.primaryResetsAt,
      weeklyResetsAt: arm.weeklyResetsAt ?? null,
      effectiveResetsAt: arm.effectiveResetsAt,
      failedAtMs: this.nowMs(),
      attempts: arm.attempts,
      exitCode: res.exitCode,
      error: res.error || stderrPreview || `exit_${res.exitCode}`,
      stdoutPreview,
      stderrPreview,
    };
    this.state.activeArm = null;
    this.persistState();
    this.emitEvent('wake_failed_max_retries', {
      armKey,
      attempts: arm.attempts,
      exitCode: res.exitCode,
      error: this.state.wokenResets[armKey].error,
    });
    return { action: 'failed_max_retries' };
  }

  /**
   * Execute a single monitoring tick.
   */
  async tick() {
    if (!this._reconciledOnBoot) {
      this._reconciledOnBoot = true;
      this.reconcileRestartUncertainty();
    }
    const nowMs = this.nowMs();
    const nowSec = Math.floor(nowMs / 1000);
    this.state.daemon.lastPollAtMs = nowMs;

    const stopEval = this.checkStopCondition();
    if (stopEval.shouldStop) {
      this.state.daemon.running = false;
      this.state.daemon.stoppedAtMs = nowMs;
      this.state.daemon.stopReason = stopEval.reason;
      this.persistState();
      this.emitEvent('daemon_stop_condition_met', {
        stopReason: stopEval.reason,
        details: stopEval.details,
      });
      this._stopped = true;
      return { status: 'stopped', stopEval };
    }

    this.readNewJsonlEvents();
    this.checkRequestFile(nowSec);
    this.persistState();

    const wakeOutcome = await this.attemptWakeIfDue(nowMs, nowSec);
    if (wakeOutcome.action === 'stopped') {
      this.state.daemon.running = false;
      this.state.daemon.stoppedAtMs = this.nowMs();
      this.state.daemon.stopReason = wakeOutcome.stopEval.reason;
      this.persistState();
      this._stopped = true;
      return { status: 'stopped', stopEval: wakeOutcome.stopEval };
    }

    return {
      status: 'ok',
      wakeOutcome,
      activeArm: this.state.activeArm,
      latestQuota: this.state.latestQuota,
    };
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ensureSingleDaemonInstance(pidPath) {
  if (!fs.existsSync(pidPath)) return;
  const raw = fs.readFileSync(pidPath, 'utf8').trim();
  const existingPid = Number.parseInt(raw, 10);
  if (Number.isInteger(existingPid) && existingPid !== process.pid && isProcessAlive(existingPid)) {
    let isMonitor = true;
    try {
      const cmdline = fs.readFileSync(`/proc/${existingPid}/cmdline`, 'utf8');
      if (cmdline && !cmdline.includes('monitor.mjs')) {
        isMonitor = false;
      }
    } catch {}
    if (isMonitor) {
      throw new Error(`Supervisor daemon already running with PID ${existingPid}`);
    }
  }
}

function writePidFile(pidPath, pid) {
  const dir = path.dirname(pidPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${pidPath}.tmp.${pid}`;
  fs.writeFileSync(tmpPath, `${pid}\n`, 'utf8');
  fs.renameSync(tmpPath, pidPath);
}

function cleanupPidFile(pidPath, pid) {
  try {
    if (!fs.existsSync(pidPath)) return;
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (Number.parseInt(raw, 10) === pid) {
      fs.unlinkSync(pidPath);
    }
  } catch {}
}

export async function runDaemon(configPath = DEFAULT_CONFIG_PATH) {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  ensureSingleDaemonInstance(config.pidPath);

  const monitor = new SupervisorMonitor(config);
  monitor.reconcileRestartUncertainty();

  monitor.state.daemon.pid = process.pid;
  monitor.state.daemon.running = true;
  monitor.state.daemon.startedAtMs = monitor.nowMs();
  monitor.state.daemon.stoppedAtMs = null;
  monitor.state.daemon.stopReason = null;
  monitor.persistState();

  writePidFile(config.pidPath, process.pid);
  monitor.emitEvent('daemon_started', {
    pid: process.pid,
    threadId: config.threadId,
    pollIntervalMs: config.pollIntervalMs,
    resetBufferSec: config.resetBufferSec,
  });

  let timer = null;
  let shuttingDown = false;

  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (timer) clearTimeout(timer);
    monitor.state.daemon.running = false;
    monitor.state.daemon.stoppedAtMs = monitor.nowMs();
    monitor.state.daemon.stopReason = `signal_${signal}`;
    try {
      monitor.persistState();
      monitor.emitEvent('daemon_stopped', { pid: process.pid, signal });
    } finally {
      cleanupPidFile(config.pidPath, process.pid);
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  const loop = async () => {
    if (shuttingDown) return;
    try {
      const res = await monitor.tick();
      if (res.status === 'stopped') {
        cleanupPidFile(config.pidPath, process.pid);
        process.exit(0);
      }
    } catch (err) {
      try {
        monitor.emitEvent('tick_error', { error: err.message });
      } catch {}
    }
    if (!shuttingDown && !monitor._stopped) {
      timer = setTimeout(loop, config.pollIntervalMs ?? 45000);
    }
  };

  await loop();
}

export function parseCliArgs(argv = process.argv.slice(2)) {
  let configPath = DEFAULT_CONFIG_PATH;
  let once = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once') {
      once = true;
    } else if (arg === '--config') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('--config requires a file path');
      }
      configPath = next;
      i += 1;
    } else if (arg.startsWith('--config=')) {
      const val = arg.slice('--config='.length);
      if (!val) {
        throw new Error('--config requires a non-empty file path');
      }
      configPath = val;
    }
  }
  return { configPath, once };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  let parsedArgs;
  try {
    parsedArgs = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`Argument error: ${err.message}\n`);
    process.exit(2);
  }
  const { configPath, once } = parsedArgs;

  if (once) {
    try {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const monitor = new SupervisorMonitor(config);
      monitor.tick().then(
        (res) => {
          process.stdout.write(JSON.stringify(res, null, 2) + '\n');
        },
        (err) => {
          process.stderr.write(`Fatal error: ${err.message}\n`);
          process.exit(1);
        }
      );
    } catch (err) {
      process.stderr.write(`Fatal error: ${err.message}\n`);
      process.exit(1);
    }
  } else {
    runDaemon(configPath).catch((err) => {
      process.stderr.write(`Fatal error: ${err.message}\n`);
      process.exit(1);
    });
  }
}

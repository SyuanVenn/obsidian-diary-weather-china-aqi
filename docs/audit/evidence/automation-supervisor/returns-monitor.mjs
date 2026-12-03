#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  appendEvent,
  defaultRunQueueCommand,
  evaluateIntegrationState,
  writeJsonAtomic,
} from './monitor.mjs';

export const DEFAULT_RETURNS_CONFIG_PATH = '/tmp/diary-agy-supervisor/returns-config.json';
export const DEFAULT_QUOTA_CONFIG_PATH = '/tmp/diary-agy-supervisor/config.json';
export const DEFAULT_RETURNS_STATE_PATH = '/tmp/diary-agy-supervisor/returns-state.json';
export const DEFAULT_RETURNS_EVENTS_PATH = '/tmp/diary-agy-supervisor/returns-events.jsonl';
export const DEFAULT_RETURNS_PID_PATH = '/tmp/diary-agy-supervisor/returns-daemon.pid';
export const DEFAULT_CLAUDE_COMMAND = '/home/primeverose/.local/bin/claude';
export const DEFAULT_CLAUDE_PROJECTS_DIR = '/home/primeverose/.claude/projects';

const DEFAULT_POLL_INTERVAL_MS = 45000;
const DEFAULT_ROOT_TAIL_BYTES = 256 * 1024;
const DEFAULT_CLAUDE_TAIL_BYTES = 256 * 1024;
const DEFAULT_MAX_CLAUDE_SCAN_BYTES = 2 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 256 * 1024;
const MAX_LINE_BYTES = 32 * 1024 * 1024;

const ALLOWED_ROLES = new Set(['worker', 'reviewer']);
const INCOMPLETE_RECEIPT_STATUSES = new Set([
  'RUNNING',
  'IN_PROGRESS',
  'WORKING',
  'PENDING',
  'QUEUED',
  'STARTING',
]);
const ACTIVE_AGENT_STATES = new Set(['busy', 'working', 'running', 'active', 'starting', 'pending']);
const TERMINATED_AGENT_STATES = new Set([
  'idle',
  'done',
  'error',
  'failed',
  'stopped',
  'exited',
  'crashed',
  'aborted',
  'completed',
]);
const SAFE_RELEASE_STATUSES = new Set([
  'NOT_READY',
  'IN_PROGRESS',
  'READY_FOR_RELEASE',
  'HUMAN_GATE',
  'BLOCKED',
]);
const SAFE_ORCHESTRATOR_STATUSES = new Set(['RUNNING', 'ACTIVE', 'IDLE', 'NOT_READY']);

/**
 * Parse ISO string or epoch seconds/ms into epoch milliseconds.
 * @param {unknown} ts
 * @returns {number | null}
 */
export function parseTimestampMs(ts) {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return ts > 1e12 ? ts : ts * 1000;
  }
  if (typeof ts === 'string' && ts.trim()) {
    const trimmed = ts.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        return num > 1e12 ? num : num * 1000;
      }
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function truncatePreview(text, maxLen = 400) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen)}...`;
}

export function createInitialReturnsState() {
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
    rootReader: {
      jsonlPath: null,
      inode: null,
      dev: null,
      offset: 0,
      sourceMissing: false,
      malformedLines: 0,
    },
    rootStatus: 'unknown',
    lastRootEvent: null,
    currentWatch: null,
    activeWake: null,
    wokenKeys: {},
    lastInvalidWatchDigest: null,
    lastStopEvaluation: null,
  };
}

export function loadReturnsState(statePath) {
  if (!fs.existsSync(statePath)) {
    return createInitialReturnsState();
  }
  const raw = fs.readFileSync(statePath, 'utf8');
  const parsed = JSON.parse(raw);
  const base = createInitialReturnsState();
  return {
    ...base,
    ...parsed,
    daemon: { ...base.daemon, ...(parsed.daemon || {}) },
    rootReader: { ...base.rootReader, ...(parsed.rootReader || {}) },
    wokenKeys: { ...(parsed.wokenKeys || {}) },
  };
}

/**
 * Validate watch config `{ watchId, sessionId, cwd, evidenceDir, role, createdAt }`.
 * @param {string} rawText
 */
export function validateWatchConfig(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return { valid: false, reason: `invalid_watch_json: ${err.message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, reason: 'watch_config_not_object' };
  }
  const watchId = typeof parsed.watchId === 'string' ? parsed.watchId.trim() : '';
  if (!watchId) {
    return { valid: false, reason: 'missing_watchId' };
  }
  const role = typeof parsed.role === 'string' ? parsed.role.trim() : '';
  if (!ALLOWED_ROLES.has(role)) {
    return { valid: false, reason: `unsupported_role_${role || 'empty'}` };
  }
  const evidenceDir = typeof parsed.evidenceDir === 'string' ? parsed.evidenceDir.trim() : '';
  if (!evidenceDir) {
    return { valid: false, reason: 'missing_evidenceDir' };
  }
  const createdAtMs = parseTimestampMs(parsed.createdAt);
  if (createdAtMs === null) {
    return { valid: false, reason: 'invalid_createdAt' };
  }
  const sessionId = typeof parsed.sessionId === 'string' ? parsed.sessionId.trim() : '';
  const cwd = typeof parsed.cwd === 'string' ? parsed.cwd.trim() : '';

  const receiptFilename = role === 'worker' ? 'result.json' : 'verdict.json';
  const receiptPath = path.join(evidenceDir, receiptFilename);
  const watchKey = `${watchId}|${sessionId}|${role}|${evidenceDir}|${createdAtMs}`;

  return {
    valid: true,
    watch: {
      watchId,
      sessionId,
      cwd,
      evidenceDir,
      role,
      createdAt: parsed.createdAt,
      createdAtMs,
      receiptPath,
      watchKey,
    },
  };
}

/**
 * Check whether the completion receipt exists, is fresh (mtime >= createdAt), and is well-formed.
 * @param {{ role: string, receiptPath: string, createdAtMs: number }} watch
 */
export function inspectCompletionReceipt(watch) {
  let stat;
  try {
    stat = fs.statSync(watch.receiptPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { found: false, reason: 'receipt_missing' };
    }
    return { found: false, reason: `receipt_stat_error: ${err.message}` };
  }
  if (!stat.isFile()) {
    return { found: false, reason: 'receipt_not_file' };
  }
  if (stat.mtimeMs < watch.createdAtMs) {
    return {
      found: false,
      reason: 'receipt_stale',
      mtimeMs: stat.mtimeMs,
      createdAtMs: watch.createdAtMs,
    };
  }

  let rawBuf;
  try {
    rawBuf = fs.readFileSync(watch.receiptPath);
  } catch (err) {
    return { found: false, reason: `receipt_read_error: ${err.message}` };
  }
  if (rawBuf.length === 0) {
    return { found: false, reason: 'receipt_empty' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawBuf.toString('utf8'));
  } catch (err) {
    return { found: false, reason: `receipt_malformed_json: ${err.message}` };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { found: false, reason: 'receipt_not_object' };
  }
  if (Object.keys(parsed).length === 0) {
    return { found: false, reason: 'receipt_empty_object' };
  }

  const candidateFields =
    watch.role === 'worker'
      ? [parsed.status, parsed.result, parsed.outcome, parsed.verdict]
      : [parsed.overall_verdict, parsed.verdict, parsed.status, parsed.outcome, parsed.technical_verdict];

  const statusValue = candidateFields.find(
    (v) => typeof v === 'string' && v.trim().length > 0
  );
  if (!statusValue) {
    return { found: false, reason: 'receipt_missing_completion_field' };
  }

  const normalizedStatus = statusValue.trim().toUpperCase();
  if (INCOMPLETE_RECEIPT_STATUSES.has(normalizedStatus)) {
    return { found: false, reason: `receipt_incomplete_status_${normalizedStatus}` };
  }

  const sha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');
  return {
    found: true,
    receiptPath: watch.receiptPath,
    sha256,
    mtimeMs: stat.mtimeMs,
    summaryStatus: statusValue.trim(),
  };
}

/**
 * Resolve exact agent match from `claude agents --json` output.
 * @param {unknown} agents
 * @param {{ sessionId: string, cwd?: string }} watch
 */
export function resolveClaudeAgentMatch(agents, watch) {
  if (!Array.isArray(agents) || !watch.sessionId) {
    return { matched: false, reason: !watch.sessionId ? 'no_session_id' : 'agents_not_array' };
  }
  const exactMatches = agents.filter(
    (a) =>
      a &&
      typeof a === 'object' &&
      (a.id === watch.sessionId || a.sessionId === watch.sessionId)
  );
  if (exactMatches.length === 0) {
    return { matched: false, reason: 'agent_not_found' };
  }
  if (exactMatches.length === 1) {
    return { matched: true, agent: exactMatches[0] };
  }
  if (watch.cwd) {
    const cwdMatches = exactMatches.filter((a) => a.cwd === watch.cwd);
    if (cwdMatches.length === 1) {
      return { matched: true, agent: cwdMatches[0] };
    }
  }
  return { matched: false, reason: 'ambiguous_agent_match' };
}

/**
 * Classify whether a resolved Claude agent entry represents a terminated/idle/error state.
 * @param {Record<string, unknown>} agent
 */
export function classifyClaudeAgentState(agent) {
  const status = typeof agent.status === 'string' ? agent.status.trim().toLowerCase() : '';
  const state = typeof agent.state === 'string' ? agent.state.trim().toLowerCase() : '';

  if (ACTIVE_AGENT_STATES.has(state) || ACTIVE_AGENT_STATES.has(status)) {
    return { terminated: false, reason: `active_${state || status}` };
  }
  if (TERMINATED_AGENT_STATES.has(state) || TERMINATED_AGENT_STATES.has(status)) {
    return { terminated: true, state: state || null, status: status || null };
  }
  return { terminated: false, reason: `unknown_agent_state_${state || status || 'empty'}` };
}

export function encodeClaudeProjectSlug(cwd) {
  return String(cwd || '').replace(/[^a-zA-Z0-9-]/g, '-');
}

/**
 * Inspect bounded tail of Claude transcript JSONL to extract ONLY the last assistant UUID and timestamp.
 * Never dumps or returns message content.
 * @param {string} transcriptPath
 * @param {number} maxScanBytes
 */
export function readClaudeTranscriptMetadata(
  transcriptPath,
  maxScanBytes = DEFAULT_MAX_CLAUDE_SCAN_BYTES
) {
  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size === 0) return null;

  const scanWindow = Math.min(stat.size, maxScanBytes);
  const startOffset = stat.size - scanWindow;
  const fd = fs.openSync(transcriptPath, 'r');
  try {
    const chunkSize = Math.min(DEFAULT_CLAUDE_TAIL_BYTES, scanWindow);
    let endPos = stat.size;
    let trailingFragment = Buffer.alloc(0);

    while (endPos > startOffset) {
      const readStart = Math.max(startOffset, endPos - chunkSize);
      const len = endPos - readStart;
      const buf = Buffer.allocUnsafe(len);
      const bytesRead = fs.readSync(fd, buf, 0, len, readStart);
      if (bytesRead <= 0) break;

      const combined =
        trailingFragment.length > 0 ? Buffer.concat([buf.subarray(0, bytesRead), trailingFragment]) : buf.subarray(0, bytesRead);
      const text = combined.toString('utf8');
      const lines = text.split('\n');
      // If we didn't read from byte 0, lines[0] may be partial; save it for the next older chunk.
      trailingFragment = readStart > 0 ? Buffer.from(lines.shift() || '', 'utf8') : Buffer.alloc(0);

      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const line = lines[i].trim();
        if (!line) continue;
        let obj;
        try {
          obj = JSON.parse(line);
        } catch {
          continue;
        }
        if (
          obj &&
          typeof obj === 'object' &&
          (obj.type === 'assistant' || obj.message?.role === 'assistant')
        ) {
          const uuid = typeof obj.uuid === 'string' && obj.uuid.trim() ? obj.uuid.trim() : null;
          const timestamp =
            typeof obj.timestamp === 'string' && obj.timestamp.trim()
              ? obj.timestamp.trim()
              : null;
          if (uuid || timestamp) {
            return { uuid, timestamp };
          }
        }
      }
      endPos = readStart;
    }
  } finally {
    fs.closeSync(fd);
  }
  return null;
}

/**
 * Evaluate quota monitor state.json (read-only). Fail-safe blocks if unreadable, armed, or >= 100%.
 * @param {string} quotaStatePath
 */
export function checkQuotaGate(quotaStatePath) {
  if (!quotaStatePath) {
    return { allowed: false, reason: 'quota_state_path_missing' };
  }
  let parsed;
  try {
    const raw = fs.readFileSync(quotaStatePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    return { allowed: false, reason: `quota_state_unreadable: ${err.message}` };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { allowed: false, reason: 'quota_state_malformed' };
  }

  if (parsed.activeArm !== null && parsed.activeArm !== undefined) {
    return {
      allowed: false,
      reason: 'quota_active_arm_exists',
      details: { armKey: parsed.activeArm.armKey ?? null, status: parsed.activeArm.status ?? null },
    };
  }

  const latest = parsed.latestQuota;
  if (latest && typeof latest === 'object') {
    const primaryPct = latest.primary?.usedPercent;
    if (typeof primaryPct === 'number' && Number.isFinite(primaryPct) && primaryPct >= 100) {
      return {
        allowed: false,
        reason: 'quota_primary_exhausted',
        details: { usedPercent: primaryPct, resetsAt: latest.primary?.resetsAt ?? null },
      };
    }
    const secondaryPct = latest.secondary?.usedPercent;
    if (typeof secondaryPct === 'number' && Number.isFinite(secondaryPct) && secondaryPct >= 100) {
      return {
        allowed: false,
        reason: 'quota_secondary_exhausted',
        details: { usedPercent: secondaryPct, resetsAt: latest.secondary?.resetsAt ?? null },
      };
    }
    const reachedType = latest.rateLimitReachedType;
    if (
      reachedType !== null &&
      reachedType !== undefined &&
      !(
        typeof primaryPct === 'number' &&
        primaryPct < 100 &&
        (secondaryPct === undefined || secondaryPct === null || secondaryPct < 100)
      )
    ) {
      return {
        allowed: false,
        reason: 'quota_rate_limit_reached_flag',
        details: { rateLimitReachedType: reachedType },
      };
    }
  }

  return { allowed: true, reason: 'quota_clear' };
}

/**
 * Evaluate integration STATE.json (read-only) honoring evaluateIntegrationState() from monitor.mjs.
 * Returns { allowed, shouldStop, reason, details }.
 * Unsafe/malformed/unknown STATE fails safe with allowed=false.
 * @param {string} integrationStatePath
 */
export function checkIntegrationStateGate(integrationStatePath) {
  if (!integrationStatePath) {
    return { allowed: false, shouldStop: false, reason: 'integration_state_path_missing', details: null };
  }
  let parsed;
  try {
    const raw = fs.readFileSync(integrationStatePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      allowed: false,
      shouldStop: false,
      reason: `integration_state_unreadable: ${err.message}`,
      details: null,
    };
  }

  const evaluation = evaluateIntegrationState(parsed);
  if (evaluation.shouldStop) {
    return {
      allowed: false,
      shouldStop: true,
      reason: evaluation.reason,
      details: evaluation.details ?? null,
    };
  }

  if (evaluation.reason === 'invalid_state_object' || evaluation.reason === 'no_tasks_map') {
    return {
      allowed: false,
      shouldStop: false,
      reason: evaluation.reason,
      details: evaluation.details ?? null,
    };
  }

  if (
    typeof parsed.release_status !== 'string' ||
    !SAFE_RELEASE_STATUSES.has(parsed.release_status)
  ) {
    return {
      allowed: false,
      shouldStop: false,
      reason: `unknown_release_status_${String(parsed.release_status ?? 'missing')}`,
      details: null,
    };
  }

  if (
    parsed.orchestrator_status !== undefined &&
    parsed.orchestrator_status !== null &&
    (typeof parsed.orchestrator_status !== 'string' ||
      !SAFE_ORCHESTRATOR_STATUSES.has(parsed.orchestrator_status))
  ) {
    return {
      allowed: false,
      shouldStop: false,
      reason: `unsafe_orchestrator_status_${String(parsed.orchestrator_status)}`,
      details: null,
    };
  }

  return {
    allowed: true,
    shouldStop: false,
    reason: evaluation.reason,
    details: evaluation.details ?? null,
  };
}

/**
 * Build the wake message instructing root to reconcile state/workers and continue Phase 4-7.
 */
export function buildReturnWakeMessage({ watch, completion }) {
  const triggerDesc =
    completion.trigger === 'receipt'
      ? `fresh ${watch.role} completion receipt (${completion.receiptPath}, status=${completion.summaryStatus}, sha256=${completion.sha256.slice(0, 12)})`
      : `Claude background agent ${watch.sessionId || completion.agentId} transitioned to ${completion.agentState || completion.agentStatus} without receipt (expected receipt path: ${watch.receiptPath}${completion.lastAssistantUuid ? `, lastAssistantUuid=${completion.lastAssistantUuid}` : ''})`;

  return (
    `Downstream ${watch.role} return detected for watchId ${watch.watchId}: ${triggerDesc}. ` +
    `Context: sessionId=${watch.sessionId || 'n/a'}, cwd=${watch.cwd || 'n/a'}, evidenceDir=${watch.evidenceDir}, expectedReceipt=${watch.receiptPath}. ` +
    `Reconcile and continue Phase 4-7 orchestration on this thread: ` +
    `(1) Work in the integration checkout /tmp/diary-g02.Was4HG/integration. Reload docs/audit/orchestration/STATE.json there (absolute /tmp/diary-g02.Was4HG/integration/docs/audit/orchestration/STATE.json), read docs/audit/evidence/automation-supervisor/resume-checkpoint.md there, and inspect ${watch.receiptPath} and evidence in ${watch.evidenceDir}; ` +
    `(2) Reconcile actual Claude/agy background workers, git worktrees, and actual git HEAD/diff state before trusting historical status; ` +
    `(3) Continue Phase 4-7 with independent QA/Reviewer verification and at most 2 rework rounds per task (mark BLOCKED if still failing); ` +
    `(4) On any Claude HTTP 402 error, fall back to agy (/home/primeverose/.local/bin/agy) under the same contract and worktree isolation; ` +
    `(5) Preserve the dirty main workspace and use only isolated worktrees/branches; ` +
    `(6) Do not publish, push, touch the real user Vault, or make autonomous license/product decisions; ` +
    `(7) Honor all human blockers and decision gates; ` +
    `(8) Stop at release_status READY_FOR_RELEASE. Root handles all downstream dispatch and STATE updates independently.`
  );
}

export class ReturnsMonitor {
  /**
   * @param {object} options
   * @param {string} options.returnsConfigPath
   * @param {string} options.quotaConfigPath
   * @param {string} [options.statePath]
   * @param {string} [options.eventsPath]
   * @param {string} [options.pidPath]
   * @param {string} [options.claudeCommand]
   * @param {string} [options.claudeProjectsDir]
   * @param {number} [options.rootTailBytes]
   * @param {object} [deps]
   */
  constructor(options, deps = {}) {
    this.options = {
      returnsConfigPath: options.returnsConfigPath || DEFAULT_RETURNS_CONFIG_PATH,
      quotaConfigPath: options.quotaConfigPath || DEFAULT_QUOTA_CONFIG_PATH,
      statePath: options.statePath || DEFAULT_RETURNS_STATE_PATH,
      eventsPath: options.eventsPath || DEFAULT_RETURNS_EVENTS_PATH,
      pidPath: options.pidPath || DEFAULT_RETURNS_PID_PATH,
      claudeCommand: options.claudeCommand || DEFAULT_CLAUDE_COMMAND,
      claudeProjectsDir: options.claudeProjectsDir || DEFAULT_CLAUDE_PROJECTS_DIR,
      rootTailBytes: options.rootTailBytes ?? DEFAULT_ROOT_TAIL_BYTES,
    };

    this.nowMs = deps.nowMs || (() => Date.now());
    this.runQueueCommand =
      deps.runQueueCommand ||
      ((cmd, args, timeoutMs) => defaultRunQueueCommand(cmd, args, timeoutMs));
    this.runClaudeAgentsCommand =
      deps.runClaudeAgentsCommand ||
      ((cmd, args, timeoutMs) => defaultRunQueueCommand(cmd, args, timeoutMs));

    this.state = loadReturnsState(this.options.statePath);
    this._stopped = false;
    this._reconciledOnBoot = false;
  }

  emitEvent(type, details = {}) {
    appendEvent(this.options.eventsPath, {
      ts: new Date(this.nowMs()).toISOString(),
      type,
      ...details,
    });
  }

  persistState() {
    writeJsonAtomic(this.options.statePath, this.state);
  }

  loadQuotaConfig() {
    try {
      const raw = fs.readFileSync(this.options.quotaConfigPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, reason: 'quota_config_not_object' };
      }
      return { ok: true, config: parsed };
    } catch (err) {
      return { ok: false, reason: `quota_config_unreadable: ${err.message}` };
    }
  }

  loadWatchConfig() {
    let raw;
    try {
      raw = fs.readFileSync(this.options.returnsConfigPath, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        return { ok: false, reason: 'watch_config_missing' };
      }
      return { ok: false, reason: `watch_config_unreadable: ${err.message}` };
    }
    const validation = validateWatchConfig(raw);
    if (!validation.valid) {
      const digest = crypto.createHash('sha256').update(raw).digest('hex');
      if (this.state.lastInvalidWatchDigest !== digest) {
        this.state.lastInvalidWatchDigest = digest;
        this.emitEvent('invalid_watch_config', { reason: validation.reason });
      }
      return { ok: false, reason: validation.reason };
    }
    this.state.lastInvalidWatchDigest = null;
    return { ok: true, watch: validation.watch };
  }

  /**
   * Reconcile any mid-enqueue crash from a previous process so restart never repeats queue.
   */
  reconcileRestartUncertainty() {
    const active = this.state.activeWake;
    if (active && active.status === 'enqueuing_uncertain') {
      this.state.wokenKeys[active.dedupKey] = {
        status: 'uncertain_on_restart',
        dedupKey: active.dedupKey,
        watchId: active.watchId,
        trigger: active.trigger,
        recordedAtMs: this.nowMs(),
        attempts: active.attempts || 1,
      };
      this.state.activeWake = null;
      this.persistState();
      this.emitEvent('wake_uncertain_on_restart', {
        dedupKey: active.dedupKey,
        watchId: active.watchId,
      });
    }
  }

  /**
   * Sync current watch config, replacing old watch and clearing obsolete pending retries.
   */
  syncWatchConfig(watch) {
    const prev = this.state.currentWatch;
    if (!prev || prev.watchKey !== watch.watchKey) {
      if (prev && this.state.activeWake && this.state.activeWake.watchId !== watch.watchId) {
        this.emitEvent('stale_wake_cleared_on_watch_change', {
          prevWatchId: prev.watchId,
          newWatchId: watch.watchId,
          clearedDedupKey: this.state.activeWake.dedupKey,
        });
        this.state.activeWake = null;
      } else if (prev && prev.watchKey !== watch.watchKey && this.state.activeWake) {
        this.state.activeWake = null;
      }
      this.state.currentWatch = {
        watchId: watch.watchId,
        sessionId: watch.sessionId,
        cwd: watch.cwd,
        evidenceDir: watch.evidenceDir,
        role: watch.role,
        createdAt: watch.createdAt,
        createdAtMs: watch.createdAtMs,
        receiptPath: watch.receiptPath,
        watchKey: watch.watchKey,
      };
      this.emitEvent('watch_updated', {
        prevWatchId: prev?.watchId ?? null,
        watchId: watch.watchId,
        role: watch.role,
        sessionId: watch.sessionId || null,
      });
    }
  }

  /**
   * Read root Codex JSONL incrementally (or bounded tail on first read / rotation)
   * inspecting ONLY event_msg task_started / task_complete / turn_aborted.
   */
  readRootLifecycleEvents(jsonlPath) {
    if (!jsonlPath) {
      this.state.rootStatus = 'unknown';
      return;
    }

    let stat;
    try {
      stat = fs.statSync(jsonlPath);
    } catch (err) {
      if (err.code === 'ENOENT') {
        if (!this.state.rootReader.sourceMissing) {
          this.state.rootReader.sourceMissing = true;
          this.emitEvent('root_jsonl_missing', { path: jsonlPath });
        }
        this.state.rootStatus = 'unknown';
        return;
      }
      throw err;
    }

    if (this.state.rootReader.sourceMissing) {
      this.state.rootReader.sourceMissing = false;
      this.emitEvent('root_jsonl_found', { path: jsonlPath, size: stat.size });
    }

    const inode = Number(stat.ino);
    const dev = Number(stat.dev);
    const tailBytes = this.options.rootTailBytes;
    const isInitialOrPathChanged =
      this.state.rootReader.jsonlPath !== jsonlPath || this.state.rootReader.inode === null;
    const isRotatedOrTruncated =
      !isInitialOrPathChanged &&
      (inode !== this.state.rootReader.inode || stat.size < this.state.rootReader.offset);

    let skipLeadingPartialLine = false;
    if (isInitialOrPathChanged || isRotatedOrTruncated) {
      const startOffset = stat.size > tailBytes ? stat.size - tailBytes : 0;
      skipLeadingPartialLine = startOffset > 0;
      if (isRotatedOrTruncated) {
        this.emitEvent('root_jsonl_rotated_or_truncated', {
          prevInode: this.state.rootReader.inode,
          newInode: inode,
          prevOffset: this.state.rootReader.offset,
          newSize: stat.size,
        });
      }
      this.state.rootReader.jsonlPath = jsonlPath;
      this.state.rootReader.offset = startOffset;
      this.state.rootStatus = 'unknown';
      this.state.lastRootEvent = null;
    }

    this.state.rootReader.inode = inode;
    this.state.rootReader.dev = dev;

    if (stat.size <= this.state.rootReader.offset) {
      return;
    }

    const fd = fs.openSync(jsonlPath, 'r');
    let cursor = this.state.rootReader.offset;
    let lastCommittedOffset = this.state.rootReader.offset;
    let remainder = Buffer.alloc(0);
    let skippedFirstLine = !skipLeadingPartialLine;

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
          const lineEndFileOffset = cursor - remainder.length + nlIdx + 1;
          if (!skippedFirstLine) {
            skippedFirstLine = true;
          } else {
            this.processRootJsonlLine(lineBuf.toString('utf8'));
          }
          lastCommittedOffset = lineEndFileOffset;
          lineStart = nlIdx + 1;
          nlIdx = combined.indexOf(0x0a, lineStart);
        }

        remainder = Buffer.from(combined.subarray(lineStart));
        if (remainder.length > MAX_LINE_BYTES) {
          this.state.rootReader.malformedLines += 1;
          lastCommittedOffset = cursor + bytesRead;
          remainder = Buffer.alloc(0);
          skippedFirstLine = true;
        }
        cursor += bytesRead;
      }
    } finally {
      fs.closeSync(fd);
    }

    this.state.rootReader.offset = lastCommittedOffset;
  }

  processRootJsonlLine(lineText) {
    const trimmed = lineText.trim();
    if (!trimmed) return;

    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      this.state.rootReader.malformedLines += 1;
      return;
    }

    if (!obj || typeof obj !== 'object' || obj.type !== 'event_msg' || !obj.payload) {
      return;
    }
    const pType = obj.payload.type;
    if (pType !== 'task_started' && pType !== 'task_complete' && pType !== 'turn_aborted') {
      return;
    }

    const reason = typeof obj.payload.reason === 'string' ? obj.payload.reason : null;
    this.state.lastRootEvent = {
      type: pType,
      reason,
      timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : null,
      turnId: typeof obj.payload.turn_id === 'string' ? obj.payload.turn_id : null,
    };

    if (pType === 'task_complete') {
      this.state.rootStatus = 'idle';
    } else if (pType === 'turn_aborted' && reason === 'interrupted') {
      this.state.rootStatus = 'interrupted';
    } else {
      this.state.rootStatus = 'busy';
    }
  }

  /**
   * Detect completion via fresh well-formed receipt OR terminated/idle native Claude background agent.
   * @param {object} watch
   * @param {number} commandTimeoutMs
   */
  async detectCompletion(watch, commandTimeoutMs) {
    const receiptCheck = inspectCompletionReceipt(watch);
    if (receiptCheck.found) {
      return {
        completed: true,
        trigger: 'receipt',
        dedupKey: `receipt:${watch.watchId}:${receiptCheck.sha256}`,
        receiptPath: receiptCheck.receiptPath,
        sha256: receiptCheck.sha256,
        summaryStatus: receiptCheck.summaryStatus,
        agentId: null,
        agentSessionId: null,
        agentState: null,
        agentStatus: null,
        lastAssistantUuid: null,
        lastAssistantTimestamp: null,
      };
    }

    if (!watch.sessionId) {
      return { completed: false, reason: receiptCheck.reason };
    }

    const res = await this.runClaudeAgentsCommand(
      this.options.claudeCommand,
      ['agents', '--json'],
      commandTimeoutMs
    );
    if (res.error || res.exitCode !== 0) {
      this.emitEvent('claude_agents_query_warning', {
        watchId: watch.watchId,
        exitCode: res.exitCode,
        error: res.error || truncatePreview(res.stderr),
      });
      return { completed: false, reason: 'claude_agents_query_failed' };
    }

    let agents;
    try {
      agents = JSON.parse(res.stdout || 'null');
    } catch (err) {
      this.emitEvent('claude_agents_parse_warning', {
        watchId: watch.watchId,
        error: err.message,
      });
      return { completed: false, reason: 'claude_agents_invalid_json' };
    }

    let match = resolveClaudeAgentMatch(agents, watch);
    if (!match.matched && match.reason === 'agent_not_found') {
      try {
        const allRes = await this.runClaudeAgentsCommand(
          this.options.claudeCommand,
          ['agents', '--json', '--all'],
          commandTimeoutMs
        );
        if (!allRes.error && allRes.exitCode === 0) {
          const allAgents = JSON.parse(allRes.stdout || 'null');
          const allMatch = resolveClaudeAgentMatch(allAgents, watch);
          if (allMatch.matched) {
            match = allMatch;
          }
        }
      } catch {}
    }
    if (!match.matched) {
      return { completed: false, reason: match.reason };
    }

    const agent = match.agent;
    const classification = classifyClaudeAgentState(agent);
    if (!classification.terminated) {
      return { completed: false, reason: classification.reason };
    }

    // Extract last assistant UUID / timestamp from transcript metadata for dedup if available.
    let transcriptMeta = null;
    if (
      typeof agent.lastAssistantUuid === 'string' ||
      typeof agent.lastAssistantTimestamp === 'string'
    ) {
      transcriptMeta = {
        uuid: agent.lastAssistantUuid || null,
        timestamp: agent.lastAssistantTimestamp || null,
      };
    } else if (typeof agent.sessionId === 'string' && (agent.cwd || watch.cwd)) {
      const slug = encodeClaudeProjectSlug(agent.cwd || watch.cwd);
      const transcriptPath = path.join(
        this.options.claudeProjectsDir,
        slug,
        `${agent.sessionId}.jsonl`
      );
      transcriptMeta = readClaudeTranscriptMetadata(transcriptPath);
    }

    const dedupToken =
      transcriptMeta?.uuid ||
      transcriptMeta?.timestamp ||
      `${classification.state || classification.status}:${agent.startedAt ?? 'no_ts'}`;

    return {
      completed: true,
      trigger: 'claude_agent_status',
      dedupKey: `agent:${watch.watchId}:${dedupToken}`,
      receiptPath: watch.receiptPath,
      sha256: null,
      summaryStatus: null,
      agentId: agent.id || watch.sessionId,
      agentSessionId: agent.sessionId || null,
      agentState: classification.state,
      agentStatus: classification.status,
      lastAssistantUuid: transcriptMeta?.uuid ?? null,
      lastAssistantTimestamp: transcriptMeta?.timestamp ?? null,
      receiptCheckReason: receiptCheck.reason,
    };
  }

  /**
   * Re-verify all safety gates before EVERY wake attempt (watch still current, root idle, quota clear, STATE safe).
   */
  verifyPreWakeGates(expectedWatchKey, quotaCfg) {
    const freshWatch = this.loadWatchConfig();
    if (!freshWatch.ok) {
      return { ok: false, stop: false, reason: freshWatch.reason };
    }
    if (freshWatch.watch.watchKey !== expectedWatchKey) {
      this.syncWatchConfig(freshWatch.watch);
      return { ok: false, stop: false, reason: 'watch_replaced_before_attempt' };
    }

    const stateGate = checkIntegrationStateGate(quotaCfg.integrationStatePath);
    this.state.lastStopEvaluation = { atMs: this.nowMs(), ...stateGate };
    if (stateGate.shouldStop) {
      return { ok: false, stop: true, reason: stateGate.reason, details: stateGate.details };
    }
    if (!stateGate.allowed) {
      return { ok: false, stop: false, reason: stateGate.reason };
    }

    this.readRootLifecycleEvents(quotaCfg.jsonlPath);
    if (this.state.rootStatus === 'interrupted') {
      return {
        ok: false,
        stop: true,
        reason: 'root_turn_aborted_interrupted',
        details: this.state.lastRootEvent,
      };
    }
    if (this.state.rootStatus !== 'idle') {
      return { ok: false, stop: false, reason: `root_${this.state.rootStatus}` };
    }

    const quotaGate = checkQuotaGate(quotaCfg.statePath);
    if (!quotaGate.allowed) {
      return { ok: false, stop: false, reason: quotaGate.reason };
    }

    return { ok: true, watch: freshWatch.watch };
  }

  stopDaemonState(nowMs, reason, details = null) {
    this.state.daemon.running = false;
    this.state.daemon.stoppedAtMs = nowMs;
    this.state.daemon.stopReason = reason;
    this.persistState();
    this.emitEvent('daemon_stop_condition_met', { stopReason: reason, details });
    this._stopped = true;
    return { status: 'stopped', stopReason: reason, details };
  }

  /**
   * Execute one monitoring poll tick.
   */
  async tick() {
    if (!this._reconciledOnBoot) {
      this._reconciledOnBoot = true;
      this.reconcileRestartUncertainty();
    }

    const nowMs = this.nowMs();
    this.state.daemon.lastPollAtMs = nowMs;

    const quotaCfgRes = this.loadQuotaConfig();
    if (!quotaCfgRes.ok) {
      this.persistState();
      this.emitEvent('quota_config_warning', { reason: quotaCfgRes.reason });
      return { status: 'ok', action: 'blocked', reason: quotaCfgRes.reason };
    }
    const quotaCfg = quotaCfgRes.config;

    // 1. Check integration STATE stop/safety gate.
    const stateGate = checkIntegrationStateGate(quotaCfg.integrationStatePath);
    this.state.lastStopEvaluation = { atMs: nowMs, ...stateGate };
    if (stateGate.shouldStop) {
      return this.stopDaemonState(nowMs, stateGate.reason, stateGate.details);
    }

    // 2. Always advance root JSONL lifecycle reader so user interrupts or completions are tracked promptly.
    this.readRootLifecycleEvents(quotaCfg.jsonlPath);
    if (this.state.rootStatus === 'interrupted') {
      return this.stopDaemonState(nowMs, 'root_turn_aborted_interrupted', this.state.lastRootEvent);
    }

    if (!stateGate.allowed) {
      this.persistState();
      return { status: 'ok', action: 'blocked_state_unsafe', reason: stateGate.reason };
    }

    // 3. Load and sync current watch config.
    const watchRes = this.loadWatchConfig();
    if (!watchRes.ok) {
      this.persistState();
      return { status: 'ok', action: 'waiting_watch_config', reason: watchRes.reason };
    }
    const watch = watchRes.watch;
    this.syncWatchConfig(watch);

    // 4. Root idle & quota checks before completing/waking.
    if (this.state.rootStatus !== 'idle') {
      this.persistState();
      return {
        status: 'ok',
        action: 'waiting_root_idle',
        rootStatus: this.state.rootStatus,
        watchId: watch.watchId,
      };
    }

    const quotaGate = checkQuotaGate(quotaCfg.statePath);
    if (!quotaGate.allowed) {
      this.persistState();
      return {
        status: 'ok',
        action: 'blocked_quota',
        reason: quotaGate.reason,
        details: quotaGate.details ?? null,
      };
    }

    // 5. Check whether we already have a scheduled retry for this watch or detect new completion.
    let wakeTarget = this.state.activeWake;
    let completion = null;
    if (wakeTarget && wakeTarget.watchId === watch.watchId) {
      if (wakeTarget.nextRetryAtMs && nowMs < wakeTarget.nextRetryAtMs) {
        this.persistState();
        return {
          status: 'ok',
          action: 'waiting_for_retry_backoff',
          dedupKey: wakeTarget.dedupKey,
          nextRetryAtMs: wakeTarget.nextRetryAtMs,
        };
      }
      completion = {
        completed: true,
        trigger: wakeTarget.trigger,
        dedupKey: wakeTarget.dedupKey,
        receiptPath: wakeTarget.receiptPath,
        sha256: wakeTarget.receiptSha256,
        summaryStatus: wakeTarget.summaryStatus,
        agentId: wakeTarget.agentId,
        agentSessionId: wakeTarget.agentSessionId,
        agentState: wakeTarget.agentState,
        agentStatus: wakeTarget.agentStatus,
        lastAssistantUuid: wakeTarget.lastAssistantUuid,
        lastAssistantTimestamp: wakeTarget.lastAssistantTimestamp,
      };
    } else {
      completion = await this.detectCompletion(watch, quotaCfg.commandTimeoutMs ?? 60000);
      if (!completion.completed) {
        this.persistState();
        return {
          status: 'ok',
          action: 'waiting_downstream',
          reason: completion.reason,
          watchId: watch.watchId,
        };
      }
    }

    // 6. Deduplicate against persisted wokenKeys.
    if (this.state.wokenKeys[completion.dedupKey]) {
      this.state.activeWake = null;
      this.persistState();
      return {
        status: 'ok',
        action: 'dedup_already_woken',
        dedupKey: completion.dedupKey,
      };
    }

    // 7. Re-verify all gates immediately before enqueue attempt.
    const preCheck = this.verifyPreWakeGates(watch.watchKey, quotaCfg);
    if (preCheck.stop) {
      return this.stopDaemonState(this.nowMs(), preCheck.reason, preCheck.details);
    }
    if (!preCheck.ok) {
      this.persistState();
      return { status: 'ok', action: 'blocked_pre_wake', reason: preCheck.reason };
    }

    // 8. Persist intent BEFORE running `codex queue` so mid-command crash cannot repeat.
    const attempts = (wakeTarget?.attempts ?? 0) + 1;
    const activeWake = {
      dedupKey: completion.dedupKey,
      watchId: watch.watchId,
      trigger: completion.trigger,
      receiptPath: completion.receiptPath,
      receiptSha256: completion.sha256 ?? null,
      summaryStatus: completion.summaryStatus ?? null,
      agentId: completion.agentId ?? null,
      agentSessionId: completion.agentSessionId ?? null,
      agentState: completion.agentState ?? null,
      agentStatus: completion.agentStatus ?? null,
      lastAssistantUuid: completion.lastAssistantUuid ?? null,
      lastAssistantTimestamp: completion.lastAssistantTimestamp ?? null,
      status: 'enqueuing_uncertain',
      attempts,
      lastAttemptAtMs: this.nowMs(),
      nextRetryAtMs: null,
      lastError: null,
    };
    this.state.activeWake = activeWake;
    this.persistState();

    this.emitEvent('wake_attempt', {
      dedupKey: activeWake.dedupKey,
      watchId: watch.watchId,
      trigger: activeWake.trigger,
      attempt: attempts,
    });

    const message = buildReturnWakeMessage({ watch, completion });
    const args = ['queue', '--thread', quotaCfg.threadId, '--message', message, '--resume'];
    const res = await this.runQueueCommand(
      quotaCfg.codexCommand || 'codex',
      args,
      quotaCfg.commandTimeoutMs ?? 60000
    );

    const stdoutPreview = truncatePreview(res.stdout);
    const stderrPreview = truncatePreview(res.stderr);
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;

    if (res.exitCode === 0 && !res.error) {
      const warningDetected =
        /\bwarn(ing)?\b|failed\s+to\s+resume|could\s+not\s+resume|resume\s+failed|daemon\s+not\s+running/i.test(
          combined
        );
      this.state.wokenKeys[activeWake.dedupKey] = {
        status: warningDetected ? 'enqueued_with_warning' : 'enqueued',
        dedupKey: activeWake.dedupKey,
        watchId: watch.watchId,
        trigger: activeWake.trigger,
        wokenAtMs: this.nowMs(),
        attempts,
        exitCode: 0,
        warningDetected,
        stdoutPreview,
        stderrPreview,
      };
      this.state.activeWake = null;
      this.persistState();
      this.emitEvent(warningDetected ? 'wake_enqueued_with_warning' : 'wake_succeeded', {
        dedupKey: activeWake.dedupKey,
        watchId: watch.watchId,
        attempts,
        warningDetected,
        stdoutPreview,
        stderrPreview,
      });
      return {
        status: 'ok',
        action: warningDetected ? 'enqueued_with_warning' : 'enqueued',
        dedupKey: activeWake.dedupKey,
      };
    }

    const uncertainEnqueue = /\bqueued\b|\benqueued\b|message\s+queued/i.test(combined);
    if (uncertainEnqueue) {
      this.state.wokenKeys[activeWake.dedupKey] = {
        status: 'enqueued_uncertain',
        dedupKey: activeWake.dedupKey,
        watchId: watch.watchId,
        trigger: activeWake.trigger,
        wokenAtMs: this.nowMs(),
        attempts,
        exitCode: res.exitCode,
        error: res.error,
        stdoutPreview,
        stderrPreview,
      };
      this.state.activeWake = null;
      this.persistState();
      this.emitEvent('wake_uncertain_no_retry', {
        dedupKey: activeWake.dedupKey,
        watchId: watch.watchId,
        attempts,
        exitCode: res.exitCode,
        error: res.error,
      });
      return {
        status: 'ok',
        action: 'enqueued_uncertain',
        dedupKey: activeWake.dedupKey,
      };
    }

    const maxRetries = quotaCfg.maxWakeRetries ?? 3;
    if (attempts < maxRetries) {
      const backoffTable = Array.isArray(quotaCfg.retryBackoffMs)
        ? quotaCfg.retryBackoffMs
        : [15000, 45000, 90000];
      const backoffMs = backoffTable[Math.min(attempts - 1, backoffTable.length - 1)] ?? 60000;
      activeWake.status = 'retry_scheduled';
      activeWake.nextRetryAtMs = this.nowMs() + backoffMs;
      activeWake.lastError = res.error || stderrPreview || `exit_${res.exitCode}`;
      this.persistState();
      this.emitEvent('wake_retry_scheduled', {
        dedupKey: activeWake.dedupKey,
        watchId: watch.watchId,
        attempt: attempts,
        nextRetryAtMs: activeWake.nextRetryAtMs,
        backoffMs,
        exitCode: res.exitCode,
        error: activeWake.lastError,
      });
      return {
        status: 'ok',
        action: 'retry_scheduled',
        dedupKey: activeWake.dedupKey,
        nextRetryAtMs: activeWake.nextRetryAtMs,
      };
    }

    const finalError = res.error || stderrPreview || `exit_${res.exitCode}`;
    this.state.wokenKeys[activeWake.dedupKey] = {
      status: 'failed_max_retries',
      dedupKey: activeWake.dedupKey,
      watchId: watch.watchId,
      trigger: activeWake.trigger,
      failedAtMs: this.nowMs(),
      attempts,
      exitCode: res.exitCode,
      error: finalError,
      stdoutPreview,
      stderrPreview,
    };
    this.state.activeWake = null;
    this.persistState();
    this.emitEvent('wake_failed_max_retries', {
      dedupKey: activeWake.dedupKey,
      watchId: watch.watchId,
      attempts,
      exitCode: res.exitCode,
      error: finalError,
    });
    return {
      status: 'ok',
      action: 'failed_max_retries',
      dedupKey: activeWake.dedupKey,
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

function ensureSingleReturnsDaemonInstance(pidPath) {
  if (!fs.existsSync(pidPath)) return;
  const raw = fs.readFileSync(pidPath, 'utf8').trim();
  const existingPid = Number.parseInt(raw, 10);
  if (Number.isInteger(existingPid) && existingPid !== process.pid && isProcessAlive(existingPid)) {
    let isReturnsMonitor = true;
    try {
      const cmdline = fs.readFileSync(`/proc/${existingPid}/cmdline`, 'utf8');
      if (cmdline && !cmdline.includes('returns-monitor.mjs')) {
        isReturnsMonitor = false;
      }
    } catch {}
    if (isReturnsMonitor) {
      throw new Error(`Returns supervisor daemon already running with PID ${existingPid}`);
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

export async function runReturnsDaemon(options = {}) {
  const monitor = new ReturnsMonitor(options);
  ensureSingleReturnsDaemonInstance(monitor.options.pidPath);
  monitor.reconcileRestartUncertainty();

  monitor.state.daemon.pid = process.pid;
  monitor.state.daemon.running = true;
  monitor.state.daemon.startedAtMs = monitor.nowMs();
  monitor.state.daemon.stoppedAtMs = null;
  monitor.state.daemon.stopReason = null;
  monitor.persistState();

  writePidFile(monitor.options.pidPath, process.pid);
  monitor.emitEvent('daemon_started', {
    pid: process.pid,
    returnsConfigPath: monitor.options.returnsConfigPath,
    quotaConfigPath: monitor.options.quotaConfigPath,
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
      cleanupPidFile(monitor.options.pidPath, process.pid);
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  const loop = async () => {
    if (shuttingDown) return;
    let pollIntervalMs = DEFAULT_POLL_INTERVAL_MS;
    try {
      const cfg = monitor.loadQuotaConfig();
      if (cfg.ok && Number.isInteger(cfg.config.pollIntervalMs) && cfg.config.pollIntervalMs > 0) {
        pollIntervalMs = cfg.config.pollIntervalMs;
      }
      const res = await monitor.tick();
      if (res.status === 'stopped') {
        cleanupPidFile(monitor.options.pidPath, process.pid);
        process.exit(0);
      }
    } catch (err) {
      try {
        monitor.emitEvent('tick_error', { error: err.message });
      } catch {}
    }
    if (!shuttingDown && !monitor._stopped) {
      timer = setTimeout(loop, pollIntervalMs);
    }
  };

  await loop();
}

export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = {
    returnsConfigPath: DEFAULT_RETURNS_CONFIG_PATH,
    quotaConfigPath: DEFAULT_QUOTA_CONFIG_PATH,
    statePath: DEFAULT_RETURNS_STATE_PATH,
    eventsPath: DEFAULT_RETURNS_EVENTS_PATH,
    pidPath: DEFAULT_RETURNS_PID_PATH,
    once: false,
  };

  const valueFlagMap = {
    '--config': 'returnsConfigPath',
    '--returns-config': 'returnsConfigPath',
    '--quota-config': 'quotaConfigPath',
    '--state': 'statePath',
    '--events': 'eventsPath',
    '--pid': 'pidPath',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once') {
      opts.once = true;
      continue;
    }
    if (valueFlagMap[arg]) {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`${arg} requires a file path`);
      }
      opts[valueFlagMap[arg]] = next;
      i += 1;
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx > 0) {
      const flag = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      if (valueFlagMap[flag]) {
        if (!val) {
          throw new Error(`${flag} requires a non-empty file path`);
        }
        opts[valueFlagMap[flag]] = val;
      }
    }
  }
  return opts;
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
  const { once, ...options } = parsedArgs;

  if (once) {
    const monitor = new ReturnsMonitor(options);
    monitor.tick().then(
      (res) => {
        process.stdout.write(JSON.stringify(res, null, 2) + '\n');
      },
      (err) => {
        process.stderr.write(`Fatal error: ${err.message}\n`);
        process.exit(1);
      }
    );
  } else {
    runReturnsDaemon(options).catch((err) => {
      process.stderr.write(`Fatal error: ${err.message}\n`);
      process.exit(1);
    });
  }
}

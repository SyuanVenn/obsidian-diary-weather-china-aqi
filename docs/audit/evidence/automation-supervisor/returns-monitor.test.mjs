import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ReturnsMonitor,
  encodeClaudeProjectSlug,
  parseCliArgs,
  readClaudeTranscriptMetadata,
} from './returns-monitor.mjs';

function makeEnv(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diary-returns-test-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const jsonlPath = path.join(dir, 'root-session.jsonl');
  const integrationStatePath = path.join(dir, 'STATE.json');
  const quotaStatePath = path.join(dir, 'state.json');
  const quotaConfigPath = path.join(dir, 'config.json');
  const returnsConfigPath = path.join(dir, 'returns-config.json');
  const statePath = path.join(dir, 'returns-state.json');
  const eventsPath = path.join(dir, 'returns-events.jsonl');
  const pidPath = path.join(dir, 'returns-daemon.pid');
  const workerCwd = path.join(dir, 'worker-cwd');
  const evidenceDir = path.join(dir, 'evidence');
  const claudeProjectsDir = path.join(dir, 'claude-projects');

  fs.mkdirSync(workerCwd, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(claudeProjectsDir, { recursive: true });

  fs.writeFileSync(
    jsonlPath,
    JSON.stringify({
      timestamp: '2026-12-02T06:00:00.000Z',
      type: 'event_msg',
      payload: { type: 'task_complete', turn_id: 'turn-0' },
    }) + '\n',
    'utf8'
  );

  fs.writeFileSync(
    integrationStatePath,
    JSON.stringify({
      schema_version: 1,
      release_status: 'NOT_READY',
      tasks: {
        'P4.1': { status: 'PASS', depends_on: [] },
        'P4.2': { status: 'VERIFYING', depends_on: ['P4.1'] },
        'P4.3': { status: 'RUNNING', depends_on: ['P4.2'] },
      },
    }),
    'utf8'
  );

  fs.writeFileSync(
    quotaStatePath,
    JSON.stringify({
      schemaVersion: 1,
      daemon: { pid: 99999, running: true },
      latestQuota: {
        observedAtMs: 1796194556765,
        primary: { usedPercent: 50, resetsAt: 1796204775, windowMinutes: 300 },
        secondary: { usedPercent: 14, resetsAt: 1796791575, windowMinutes: 10080 },
        rateLimitReachedType: null,
      },
      activeArm: null,
    }),
    'utf8'
  );

  const quotaConfig = {
    threadId: '01a234b4-cb09-7460-abaa-0b4e059389d8',
    jsonlPath,
    integrationStatePath,
    statePath: quotaStatePath,
    pollIntervalMs: 45000,
    maxWakeRetries: 3,
    retryBackoffMs: [15000, 45000, 90000],
    commandTimeoutMs: 5000,
    codexCommand: '/home/primeverose/.local/bin/codex',
    ...(overrides.quotaConfig || {}),
  };
  fs.writeFileSync(quotaConfigPath, JSON.stringify(quotaConfig, null, 2), 'utf8');

  const createdAtIso = overrides.createdAt || '2026-12-02T06:49:36.938Z';
  const returnsConfig = {
    watchId: '3828ee48',
    sessionId: '3828ee48',
    cwd: workerCwd,
    evidenceDir,
    role: 'worker',
    createdAt: createdAtIso,
    ...(overrides.returnsConfig || {}),
  };
  fs.writeFileSync(returnsConfigPath, JSON.stringify(returnsConfig, null, 2), 'utf8');

  const monitorOptions = {
    returnsConfigPath,
    quotaConfigPath,
    statePath,
    eventsPath,
    pidPath,
    claudeCommand: '/home/primeverose/.local/bin/claude',
    claudeProjectsDir,
    ...(overrides.monitorOptions || {}),
  };

  return {
    dir,
    jsonlPath,
    integrationStatePath,
    quotaStatePath,
    quotaConfigPath,
    returnsConfigPath,
    statePath,
    eventsPath,
    pidPath,
    workerCwd,
    evidenceDir,
    claudeProjectsDir,
    monitorOptions,
    createdAtMs: Date.parse(createdAtIso),
  };
}

function writeReceiptWithMtime(filePath, content, mtimeMs) {
  const payload = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  fs.writeFileSync(filePath, payload, 'utf8');
  const sec = mtimeMs / 1000;
  fs.utimesSync(filePath, sec, sec);
}

test('busy or unknown root (including long-turn tail excluding task_started) never queues; appended task_complete wakes once', async (t) => {
  const env = makeEnv(t, { monitorOptions: { rootTailBytes: 1024 } });
  let nowMs = env.createdAtMs + 60_000;
  const queueCalls = [];

  // Long root turn: task_started at offset 0, followed by >2KB of non-lifecycle noise so initial tail excludes start.
  const startEvent =
    JSON.stringify({
      timestamp: '2026-12-02T06:45:00.000Z',
      type: 'event_msg',
      payload: { type: 'task_started', turn_id: 'long-turn-1' },
    }) + '\n';
  const noiseLine =
    JSON.stringify({
      timestamp: '2026-12-02T06:46:00.000Z',
      type: 'response_item',
      payload: { type: 'reasoning', pad: 'x'.repeat(600) },
    }) + '\n';
  fs.writeFileSync(env.jsonlPath, startEvent + noiseLine.repeat(4), 'utf8');

  writeReceiptWithMtime(
    path.join(env.evidenceDir, 'result.json'),
    { task_id: 'P4.3', status: 'CANDIDATE_READY' },
    env.createdAtMs + 30_000
  );

  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async (cmd, args) => {
      queueCalls.push({ cmd, args });
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
  });

  // Initial tail excludes task_started => rootStatus is unknown (busy-safe), no queue.
  const r1 = await monitor.tick();
  assert.equal(r1.action, 'waiting_root_idle');
  assert.equal(r1.rootStatus, 'unknown');
  assert.equal(queueCalls.length, 0);

  // Explicit task_started appended => rootStatus busy, still no queue.
  fs.appendFileSync(
    env.jsonlPath,
    JSON.stringify({
      timestamp: '2026-12-02T06:50:00.000Z',
      type: 'event_msg',
      payload: { type: 'task_started', turn_id: 'long-turn-2' },
    }) + '\n'
  );
  nowMs += 45_000;
  const r2 = await monitor.tick();
  assert.equal(r2.action, 'waiting_root_idle');
  assert.equal(r2.rootStatus, 'busy');
  assert.equal(queueCalls.length, 0);

  // Final task_complete appended later becomes visible => idle => wakes once!
  fs.appendFileSync(
    env.jsonlPath,
    JSON.stringify({
      timestamp: '2026-12-02T06:51:00.000Z',
      type: 'event_msg',
      payload: { type: 'task_complete', turn_id: 'long-turn-2' },
    }) + '\n'
  );
  nowMs += 45_000;
  const r3 = await monitor.tick();
  assert.equal(r3.action, 'enqueued');
  assert.equal(queueCalls.length, 1);

  // Repeat tick does not re-queue.
  nowMs += 45_000;
  const r4 = await monitor.tick();
  assert.equal(r4.action, 'dedup_already_woken');
  assert.equal(queueCalls.length, 1);
});

test('user interrupt turn_aborted(interrupted) stops sidecar without queuing; superseded historical interrupt does not stop', async (t) => {
  const env = makeEnv(t);
  const queueCalls = [];
  let nowMs = env.createdAtMs + 60_000;

  // Historical turn_aborted followed by newer task_started => busy, NOT stopped.
  fs.writeFileSync(
    env.jsonlPath,
    [
      JSON.stringify({
        timestamp: '2026-12-02T06:40:00.000Z',
        type: 'event_msg',
        payload: { type: 'turn_aborted', reason: 'interrupted', turn_id: 't1' },
      }),
      JSON.stringify({
        timestamp: '2026-12-02T06:41:00.000Z',
        type: 'event_msg',
        payload: { type: 'task_started', turn_id: 't2' },
      }),
    ].join('\n') + '\n',
    'utf8'
  );
  writeReceiptWithMtime(
    path.join(env.evidenceDir, 'result.json'),
    { task_id: 'P4.3', status: 'CANDIDATE_READY' },
    env.createdAtMs + 10_000
  );

  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async () => {
      queueCalls.push(1);
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
  });

  const r1 = await monitor.tick();
  assert.equal(r1.status, 'ok');
  assert.equal(r1.action, 'waiting_root_idle');
  assert.equal(queueCalls.length, 0);

  // Now user interrupts current turn => sidecar must stop cleanly without queuing.
  fs.appendFileSync(
    env.jsonlPath,
    JSON.stringify({
      timestamp: '2026-12-02T06:52:00.000Z',
      type: 'event_msg',
      payload: { type: 'turn_aborted', reason: 'interrupted', turn_id: 't2' },
    }) + '\n'
  );
  nowMs += 45_000;
  const r2 = await monitor.tick();
  assert.equal(r2.status, 'stopped');
  assert.equal(r2.stopReason, 'root_turn_aborted_interrupted');
  assert.equal(monitor.state.daemon.running, false);
  assert.equal(queueCalls.length, 0);
});

test('idle + fresh well-formed worker/reviewer receipt wakes once with required message content and SHA dedup', async (t) => {
  const env = makeEnv(t);
  let nowMs = env.createdAtMs + 60_000;
  const queueCalls = [];

  const receiptPath = path.join(env.evidenceDir, 'result.json');
  writeReceiptWithMtime(
    receiptPath,
    { task_id: 'P4.3', status: 'CANDIDATE_READY', candidate_sha: 'abc123' },
    env.createdAtMs + 10_000
  );

  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async (cmd, args) => {
      queueCalls.push({ cmd, args });
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
    runClaudeAgentsCommand: async () => {
      throw new Error('should not query claude when fresh well-formed receipt exists');
    },
  });

  const r1 = await monitor.tick();
  assert.equal(r1.action, 'enqueued');
  assert.equal(queueCalls.length, 1);

  const args = queueCalls[0].args;
  assert.equal(args[0], 'queue');
  assert.equal(args[1], '--thread');
  assert.equal(args[2], '01a234b4-cb09-7460-abaa-0b4e059389d8');
  assert.equal(args[3], '--message');
  assert.equal(args[5], '--resume');

  const msg = args[4];
  assert.match(msg, /3828ee48/);
  assert.match(msg, new RegExp(receiptPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(msg, /reconcile/i);
  assert.match(msg, /Phase 4-7/i);
  assert.match(msg, /2 rework/i);
  assert.match(msg, /402.*agy/i);
  assert.match(msg, /READY_FOR_RELEASE/);

  // New instance loading persisted returns-state.json still deduplicates same watchId + receiptSHA.
  const monitor2 = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs + 45_000,
    runQueueCommand: async (cmd, args2) => {
      queueCalls.push({ cmd, args: args2 });
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
  });
  const r2 = await monitor2.tick();
  assert.equal(r2.action, 'dedup_already_woken');
  assert.equal(queueCalls.length, 1);

  // Switch role to reviewer => watches verdict.json, ignores result.json.
  fs.writeFileSync(
    env.returnsConfigPath,
    JSON.stringify({
      watchId: 'rev-p43',
      sessionId: 'rev12345',
      cwd: env.workerCwd,
      evidenceDir: env.evidenceDir,
      role: 'reviewer',
      createdAt: new Date(nowMs).toISOString(),
    }),
    'utf8'
  );
  writeReceiptWithMtime(
    path.join(env.evidenceDir, 'verdict.json'),
    { task_id: 'P4.3', technical_verdict: 'PASS' },
    nowMs + 5_000
  );
  nowMs += 45_000;
  const r3 = await monitor2.tick();
  assert.equal(r3.action, 'enqueued');
  assert.equal(queueCalls.length, 2);
  assert.match(queueCalls[1].args[4], /verdict\.json/);
  assert.match(queueCalls[1].args[4], /rev-p43/);
});

test('stale or malformed/incomplete receipt does not queue while downstream agent is busy or absent', async (t) => {
  const env = makeEnv(t);
  let nowMs = env.createdAtMs + 60_000;
  const queueCalls = [];
  const receiptPath = path.join(env.evidenceDir, 'result.json');

  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async () => {
      queueCalls.push(1);
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
    runClaudeAgentsCommand: async () => ({
      exitCode: 0,
      stdout: JSON.stringify([
        { id: '3828ee48', sessionId: '3828ee48-full', cwd: env.workerCwd, status: 'busy', state: 'working' },
      ]),
      stderr: '',
      error: null,
    }),
  });

  // 1. Stale receipt (mtime < createdAt)
  writeReceiptWithMtime(
    receiptPath,
    { task_id: 'P4.3', status: 'CANDIDATE_READY' },
    env.createdAtMs - 10_000
  );
  const r1 = await monitor.tick();
  assert.equal(r1.action, 'waiting_downstream');
  assert.equal(queueCalls.length, 0);

  // 2. Malformed JSON receipt (fresh mtime)
  writeReceiptWithMtime(receiptPath, '{"status": "CANDIDATE_READY"', env.createdAtMs + 10_000);
  const r2 = await monitor.tick();
  assert.equal(r2.action, 'waiting_downstream');
  assert.equal(queueCalls.length, 0);

  // 3. Empty object or missing status field
  writeReceiptWithMtime(receiptPath, { note: 'scratch' }, env.createdAtMs + 20_000);
  const r3 = await monitor.tick();
  assert.equal(r3.action, 'waiting_downstream');
  assert.equal(queueCalls.length, 0);

  // 4. Incomplete status RUNNING
  writeReceiptWithMtime(receiptPath, { status: 'RUNNING' }, env.createdAtMs + 30_000);
  const r4 = await monitor.tick();
  assert.equal(r4.action, 'waiting_downstream');
  assert.equal(queueCalls.length, 0);
});

test('quota activeArm or primary/secondary >= 100 (even past reset timestamp) blocks wakeup until fresh < 100', async (t) => {
  const env = makeEnv(t);
  let nowMs = env.createdAtMs + 60_000;
  const pastResetSec = Math.floor(nowMs / 1000) - 3600;
  const queueCalls = [];

  writeReceiptWithMtime(
    path.join(env.evidenceDir, 'result.json'),
    { task_id: 'P4.3', status: 'CANDIDATE_READY' },
    env.createdAtMs + 10_000
  );

  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async () => {
      queueCalls.push(1);
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
  });

  // 1. activeArm exists
  fs.writeFileSync(
    env.quotaStatePath,
    JSON.stringify({
      activeArm: { armKey: String(pastResetSec), status: 'armed' },
      latestQuota: { primary: { usedPercent: 50, resetsAt: pastResetSec } },
    })
  );
  const r1 = await monitor.tick();
  assert.equal(r1.action, 'blocked_quota');
  assert.equal(r1.reason, 'quota_active_arm_exists');
  assert.equal(queueCalls.length, 0);

  // 2. activeArm null, primary usedPercent >= 100 even though resetsAt already elapsed
  fs.writeFileSync(
    env.quotaStatePath,
    JSON.stringify({
      activeArm: null,
      latestQuota: {
        primary: { usedPercent: 100, resetsAt: pastResetSec },
        secondary: { usedPercent: 20, resetsAt: pastResetSec + 86400 },
      },
    })
  );
  const r2 = await monitor.tick();
  assert.equal(r2.action, 'blocked_quota');
  assert.equal(r2.reason, 'quota_primary_exhausted');
  assert.equal(queueCalls.length, 0);

  // 3. activeArm null, secondary usedPercent >= 100 even though resetsAt already elapsed
  fs.writeFileSync(
    env.quotaStatePath,
    JSON.stringify({
      activeArm: null,
      latestQuota: {
        primary: { usedPercent: 10, resetsAt: pastResetSec + 18000 },
        secondary: { usedPercent: 100, resetsAt: pastResetSec },
      },
    })
  );
  const r3 = await monitor.tick();
  assert.equal(r3.action, 'blocked_quota');
  assert.equal(r3.reason, 'quota_secondary_exhausted');
  assert.equal(queueCalls.length, 0);

  // 4. Fresh quota < 100 and activeArm null => allows wake once
  fs.writeFileSync(
    env.quotaStatePath,
    JSON.stringify({
      activeArm: null,
      latestQuota: {
        primary: { usedPercent: 12, resetsAt: pastResetSec + 18000 },
        secondary: { usedPercent: 14, resetsAt: pastResetSec + 86400 },
      },
    })
  );
  const r4 = await monitor.tick();
  assert.equal(r4.action, 'enqueued');
  assert.equal(queueCalls.length, 1);
});

test('STATE.json READY_FOR_RELEASE, human gate, and all-blocked stop sidecar; malformed/unknown STATE fails safe', async (t) => {
  // 1. Malformed STATE.json -> fail-safe no queue
  {
    const env = makeEnv(t);
    const queueCalls = [];
    writeReceiptWithMtime(
      path.join(env.evidenceDir, 'result.json'),
      { status: 'CANDIDATE_READY' },
      env.createdAtMs + 5_000
    );
    fs.writeFileSync(env.integrationStatePath, '{bad json', 'utf8');
    const monitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 10_000,
      runQueueCommand: async () => {
        queueCalls.push(1);
        return { exitCode: 0, stdout: '', stderr: '', error: null };
      },
    });
    const r = await monitor.tick();
    assert.equal(r.status, 'ok');
    assert.equal(r.action, 'blocked_state_unsafe');
    assert.equal(queueCalls.length, 0);

    // Unknown release_status -> fail-safe no queue
    fs.writeFileSync(
      env.integrationStatePath,
      JSON.stringify({ release_status: 'MYSTERY_STATE', tasks: { 'P4.3': { status: 'RUNNING' } } }),
      'utf8'
    );
    const rUnknown = await monitor.tick();
    assert.equal(rUnknown.action, 'blocked_state_unsafe');
    assert.equal(queueCalls.length, 0);
  }

  // 2. READY_FOR_RELEASE -> stops sidecar, no queue
  {
    const env = makeEnv(t);
    const queueCalls = [];
    writeReceiptWithMtime(
      path.join(env.evidenceDir, 'result.json'),
      { status: 'CANDIDATE_READY' },
      env.createdAtMs + 5_000
    );
    fs.writeFileSync(
      env.integrationStatePath,
      JSON.stringify({ release_status: 'READY_FOR_RELEASE', tasks: { G7: { status: 'PASS' } } }),
      'utf8'
    );
    const monitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 10_000,
      runQueueCommand: async () => {
        queueCalls.push(1);
        return { exitCode: 0, stdout: '', stderr: '', error: null };
      },
    });
    const r = await monitor.tick();
    assert.equal(r.status, 'stopped');
    assert.equal(r.stopReason, 'release_status_READY_FOR_RELEASE');
    assert.equal(queueCalls.length, 0);
  }

  // 3. Explicit human gate / all tasks blocked -> stops sidecar, no queue
  {
    const env = makeEnv(t);
    const queueCalls = [];
    writeReceiptWithMtime(
      path.join(env.evidenceDir, 'result.json'),
      { status: 'CANDIDATE_READY' },
      env.createdAtMs + 5_000
    );
    fs.writeFileSync(
      env.integrationStatePath,
      JSON.stringify({
        release_status: 'NOT_READY',
        tasks: {
          'P4.1': { status: 'PASS', depends_on: [] },
          'P4.2': { status: 'BLOCKED', depends_on: ['P4.1'] },
          'P4.3': { status: 'PENDING', depends_on: ['P4.2'] },
        },
      }),
      'utf8'
    );
    const monitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 10_000,
      runQueueCommand: async () => {
        queueCalls.push(1);
        return { exitCode: 0, stdout: '', stderr: '', error: null };
      },
    });
    const r = await monitor.tick();
    assert.equal(r.status, 'stopped');
    assert.equal(r.stopReason, 'all_pending_tasks_blocked');
    assert.equal(queueCalls.length, 0);
  }
});

test('config replacement clears pending retry for obsolete watchId and only wakes new watch', async (t) => {
  const env = makeEnv(t);
  let nowMs = env.createdAtMs + 60_000;
  const queueCalls = [];

  writeReceiptWithMtime(
    path.join(env.evidenceDir, 'result.json'),
    { task_id: 'P4.3', status: 'CANDIDATE_READY' },
    env.createdAtMs + 10_000
  );

  let failNext = true;
  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async (cmd, args) => {
      queueCalls.push(args[4]);
      if (failNext) {
        return { exitCode: 1, stdout: '', stderr: 'transient error', error: null };
      }
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
    runClaudeAgentsCommand: async () => ({
      exitCode: 0,
      stdout: JSON.stringify([
        { id: 'new-sess', sessionId: 'new-sess-uuid', cwd: env.workerCwd, status: 'busy', state: 'working' },
      ]),
      stderr: '',
      error: null,
    }),
  });

  // First attempt fails and schedules retry for watchId 3828ee48.
  const r1 = await monitor.tick();
  assert.equal(r1.action, 'retry_scheduled');
  assert.equal(monitor.state.activeWake.watchId, '3828ee48');
  assert.equal(queueCalls.length, 1);

  // Root updates returns-config.json to a new watch before retry executes.
  const newEvidenceDir = path.join(env.dir, 'evidence-2');
  fs.mkdirSync(newEvidenceDir, { recursive: true });
  const newCreatedAtMs = nowMs + 5_000;
  fs.writeFileSync(
    env.returnsConfigPath,
    JSON.stringify({
      watchId: 'watch-new-2',
      sessionId: 'new-sess',
      cwd: env.workerCwd,
      evidenceDir: newEvidenceDir,
      role: 'reviewer',
      createdAt: new Date(newCreatedAtMs).toISOString(),
    }),
    'utf8'
  );

  // Advance past retry backoff: old retry must NOT fire!
  nowMs += 30_000;
  failNext = false;
  const r2 = await monitor.tick();
  assert.equal(r2.action, 'waiting_downstream');
  assert.equal(r2.watchId, 'watch-new-2');
  assert.equal(monitor.state.activeWake, null);
  assert.equal(queueCalls.length, 1);

  // New watch writes fresh verdict.json => wakes ONLY for watch-new-2.
  writeReceiptWithMtime(
    path.join(newEvidenceDir, 'verdict.json'),
    { task_id: 'P4.3', verdict: 'PASS' },
    nowMs + 1_000
  );
  nowMs += 45_000;
  const r3 = await monitor.tick();
  assert.equal(r3.action, 'enqueued');
  assert.equal(queueCalls.length, 2);
  assert.match(queueCalls[1], /watch-new-2/);
  assert.doesNotMatch(queueCalls[1], /3828ee48/);
});

test('idle/done/error downstream Claude agent without receipt resolves exact ID and deduplicates via transcript assistant UUID', async (t) => {
  const env = makeEnv(t);
  let nowMs = env.createdAtMs + 60_000;
  const queueCalls = [];

  const fullSessionId = '3828ee48-b415-4eca-b7be-ae5324435979';
  const slug = encodeClaudeProjectSlug(env.workerCwd);
  const projectDir = path.join(env.claudeProjectsDir, slug);
  fs.mkdirSync(projectDir, { recursive: true });
  const transcriptPath = path.join(projectDir, `${fullSessionId}.jsonl`);
  fs.writeFileSync(
    transcriptPath,
    [
      JSON.stringify({
        type: 'assistant',
        uuid: 'asst-uuid-1',
        timestamp: '2026-12-02T06:51:00.000Z',
        message: { role: 'assistant', content: 'sensitive output must not be dumped' },
      }),
      JSON.stringify({
        type: 'system',
        uuid: 'sys-uuid-2',
        timestamp: '2026-12-02T06:51:05.000Z',
      }),
    ].join('\n') + '\n',
    'utf8'
  );

  // Verify bounded metadata helper extracts only UUID + timestamp without content.
  const meta = readClaudeTranscriptMetadata(transcriptPath);
  assert.deepEqual(meta, { uuid: 'asst-uuid-1', timestamp: '2026-12-02T06:51:00.000Z' });

  let agentPayload = [
    // Another unrelated idle agent must NOT trigger wake!
    { id: '9c9823d4', sessionId: '9c9823d4-other', cwd: '/tmp/other', status: 'idle', state: 'done' },
    // Target agent still busy
    { id: '3828ee48', sessionId: fullSessionId, cwd: env.workerCwd, status: 'busy', state: 'working' },
  ];

  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => nowMs,
    runQueueCommand: async (cmd, args) => {
      queueCalls.push(args[4]);
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
    runClaudeAgentsCommand: async (_cmd, args) => {
      if (args.includes('--all')) {
        return { exitCode: 0, stdout: JSON.stringify(agentPayload), stderr: '', error: null };
      }
      return { exitCode: 0, stdout: JSON.stringify(agentPayload), stderr: '', error: null };
    },
  });

  // While target is busy, no wake even though unrelated agent is idle/done.
  const r1 = await monitor.tick();
  assert.equal(r1.action, 'waiting_downstream');
  assert.equal(queueCalls.length, 0);

  // Target transitions to idle/done without receipt => wakes root once.
  agentPayload = [
    { id: '9c9823d4', sessionId: '9c9823d4-other', cwd: '/tmp/other', status: 'idle', state: 'done' },
    { id: '3828ee48', sessionId: fullSessionId, cwd: env.workerCwd, status: 'idle', state: 'done' },
  ];
  nowMs += 45_000;
  const r2 = await monitor.tick();
  assert.equal(r2.action, 'enqueued');
  assert.equal(r2.dedupKey, 'agent:3828ee48:asst-uuid-1');
  assert.equal(queueCalls.length, 1);
  assert.match(queueCalls[0], /asst-uuid-1/);
  assert.match(queueCalls[0], /without receipt/);

  // Subsequent tick with same lastAssistantUuid does NOT duplicate wake.
  nowMs += 45_000;
  const r3 = await monitor.tick();
  assert.equal(r3.action, 'dedup_already_woken');
  assert.equal(queueCalls.length, 1);
});

test('queue warnings, uncertain enqueue, crash dedup, and <=3 bounded retry backoff behave safely', async (t) => {
  // 1. Exit 0 with warning -> enqueued_with_warning, no repeat
  {
    const env = makeEnv(t);
    const queueCalls = [];
    writeReceiptWithMtime(
      path.join(env.evidenceDir, 'result.json'),
      { status: 'CANDIDATE_READY' },
      env.createdAtMs + 5_000
    );
    const monitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 10_000,
      runQueueCommand: async () => {
        queueCalls.push(1);
        return {
          exitCode: 0,
          stdout: 'Message queued on thread.',
          stderr: 'Warning: could not resume daemon',
          error: null,
        };
      },
    });
    const r1 = await monitor.tick();
    assert.equal(r1.action, 'enqueued_with_warning');
    const r2 = await monitor.tick();
    assert.equal(r2.action, 'dedup_already_woken');
    assert.equal(queueCalls.length, 1);
  }

  // 2. Non-zero exit with "message queued" -> enqueued_uncertain, no retry
  {
    const env = makeEnv(t);
    const queueCalls = [];
    writeReceiptWithMtime(
      path.join(env.evidenceDir, 'result.json'),
      { status: 'CANDIDATE_READY' },
      env.createdAtMs + 5_000
    );
    const monitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 10_000,
      runQueueCommand: async () => {
        queueCalls.push(1);
        return {
          exitCode: 1,
          stdout: 'Message queued; resume timed out',
          stderr: '',
          error: null,
        };
      },
    });
    const r1 = await monitor.tick();
    assert.equal(r1.action, 'enqueued_uncertain');
    const r2 = await monitor.tick();
    assert.equal(r2.action, 'dedup_already_woken');
    assert.equal(queueCalls.length, 1);
  }

  // 3. Crash mid-command: state persisted BEFORE command => restart reconciles without repeating
  {
    const env = makeEnv(t);
    const receiptPath = path.join(env.evidenceDir, 'result.json');
    writeReceiptWithMtime(receiptPath, { status: 'CANDIDATE_READY' }, env.createdAtMs + 5_000);

    let persistedBeforeCommand = false;
    const crashingMonitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 10_000,
      runQueueCommand: async () => {
        const persisted = JSON.parse(fs.readFileSync(env.statePath, 'utf8'));
        persistedBeforeCommand = persisted.activeWake?.status === 'enqueuing_uncertain';
        throw new Error('simulated_crash_mid_command');
      },
    });

    await assert.rejects(() => crashingMonitor.tick(), /simulated_crash_mid_command/);
    assert.equal(persistedBeforeCommand, true, 'intent must be persisted BEFORE queue command');

    const restartedCalls = [];
    const restartedMonitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => env.createdAtMs + 20_000,
      runQueueCommand: async () => {
        restartedCalls.push(1);
        return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
      },
    });
    const rAfterRestart = await restartedMonitor.tick();
    assert.equal(rAfterRestart.action, 'dedup_already_woken');
    assert.equal(restartedCalls.length, 0);
    const key = Object.keys(restartedMonitor.state.wokenKeys)[0];
    assert.equal(restartedMonitor.state.wokenKeys[key].status, 'uncertain_on_restart');
  }

  // 4. Bounded <=3 retries with backoff, respecting root busy gate before retry
  {
    const env = makeEnv(t);
    let nowMs = env.createdAtMs + 10_000;
    const attemptTimes = [];
    writeReceiptWithMtime(
      path.join(env.evidenceDir, 'result.json'),
      { status: 'CANDIDATE_READY' },
      env.createdAtMs + 5_000
    );

    const monitor = new ReturnsMonitor(env.monitorOptions, {
      nowMs: () => nowMs,
      runQueueCommand: async () => {
        attemptTimes.push(nowMs);
        return { exitCode: 2, stdout: '', stderr: 'daemon unavailable', error: null };
      },
    });

    // Attempt 1 -> retry scheduled +15s
    const r1 = await monitor.tick();
    assert.equal(r1.action, 'retry_scheduled');
    assert.equal(r1.nextRetryAtMs, nowMs + 15_000);

    // Before backoff expires -> waiting_for_retry_backoff
    nowMs += 10_000;
    const rWait = await monitor.tick();
    assert.equal(rWait.action, 'waiting_for_retry_backoff');
    assert.equal(attemptTimes.length, 1);

    // Root becomes busy right before retry 2 -> must NOT run retry 2 while busy
    fs.appendFileSync(
      env.jsonlPath,
      JSON.stringify({
        timestamp: new Date(nowMs).toISOString(),
        type: 'event_msg',
        payload: { type: 'task_started', turn_id: 'busy-before-retry' },
      }) + '\n'
    );
    nowMs += 10_000;
    const rBusy = await monitor.tick();
    assert.equal(rBusy.action, 'waiting_root_idle');
    assert.equal(attemptTimes.length, 1);

    // Root becomes idle again -> Attempt 2 runs -> schedules +45s
    fs.appendFileSync(
      env.jsonlPath,
      JSON.stringify({
        timestamp: new Date(nowMs).toISOString(),
        type: 'event_msg',
        payload: { type: 'task_complete', turn_id: 'busy-before-retry' },
      }) + '\n'
    );
    nowMs += 5_000;
    const r2 = await monitor.tick();
    assert.equal(r2.action, 'retry_scheduled');
    assert.equal(r2.nextRetryAtMs, nowMs + 45_000);
    assert.equal(attemptTimes.length, 2);

    // Attempt 3 -> hits maxWakeRetries=3 -> failed_max_retries, no 4th attempt
    nowMs += 45_000;
    const r3 = await monitor.tick();
    assert.equal(r3.action, 'failed_max_retries');
    assert.equal(attemptTimes.length, 3);

    nowMs += 120_000;
    const r4 = await monitor.tick();
    assert.equal(r4.action, 'dedup_already_woken');
    assert.equal(attemptTimes.length, 3);
  }
});

test('CLI arg parsing and --once execution work cleanly with isolated files without starting daemon', (t) => {
  assert.deepEqual(parseCliArgs(['--config', '/tmp/rc.json', '--quota-config=/tmp/qc.json', '--once']), {
    returnsConfigPath: '/tmp/rc.json',
    quotaConfigPath: '/tmp/qc.json',
    statePath: '/tmp/diary-agy-supervisor/returns-state.json',
    eventsPath: '/tmp/diary-agy-supervisor/returns-events.jsonl',
    pidPath: '/tmp/diary-agy-supervisor/returns-daemon.pid',
    once: true,
  });
  assert.throws(() => parseCliArgs(['--config']), /requires a file path/);

  const env = makeEnv(t);
  // Make root busy so --once never invokes real codex even if receipt existed.
  fs.appendFileSync(
    env.jsonlPath,
    JSON.stringify({
      timestamp: '2026-12-02T06:55:00.000Z',
      type: 'event_msg',
      payload: { type: 'task_started', turn_id: 'cli-once-turn' },
    }) + '\n'
  );

  const stdout = execFileSync(
    process.execPath,
    [
      '/tmp/diary-agy-supervisor/returns-monitor.mjs',
      '--config',
      env.returnsConfigPath,
      '--quota-config',
      env.quotaConfigPath,
      '--state',
      env.statePath,
      '--events',
      env.eventsPath,
      '--pid',
      env.pidPath,
      '--once',
    ],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.action, 'waiting_root_idle');
  assert.equal(parsed.rootStatus, 'busy');
  assert.equal(fs.existsSync(env.statePath), true);
  assert.equal(fs.existsSync(env.pidPath), false, '--once must not leave a daemon.pid');
});

test('reviewer overall verdict takes precedence over technical PASS', async (t) => {
  const env = makeEnv(t);
  const config = JSON.parse(fs.readFileSync(env.returnsConfigPath, 'utf8'));
  config.role = 'reviewer'; config.watchId = 'overall-verdict-priority';
  fs.writeFileSync(env.returnsConfigPath, JSON.stringify(config));
  writeReceiptWithMtime(path.join(env.evidenceDir, 'verdict.json'),
    { overall_verdict: 'BLOCKED', technical_verdict: 'PASS' }, env.createdAtMs + 10000);
  const calls = [];
  const monitor = new ReturnsMonitor(env.monitorOptions, {
    nowMs: () => env.createdAtMs + 60000,
    runQueueCommand: async (cmd, args) => { calls.push(args); return {exitCode:0,stdout:'queued',stderr:'',error:null}; },
  });
  const result = await monitor.tick();
  assert.equal(result.action, 'enqueued');
  assert.match(calls[0][4], /status=BLOCKED/);
  assert.doesNotMatch(calls[0][4], /status=PASS/);
});

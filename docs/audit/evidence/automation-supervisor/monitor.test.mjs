import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  SupervisorMonitor,
  evaluateIntegrationState,
  parseCliArgs,
  validateRequestPayload,
} from './monitor.mjs';

function makeEnv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diary-sup-test-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const jsonlPath = path.join(dir, 'session.jsonl');
  const integrationStatePath = path.join(dir, 'STATE.json');
  const requestFilePath = path.join(dir, 'wake-request.json');
  const statePath = path.join(dir, 'state.json');
  const eventsPath = path.join(dir, 'events.jsonl');
  const pidPath = path.join(dir, 'daemon.pid');

  fs.writeFileSync(jsonlPath, '', 'utf8');
  fs.writeFileSync(
    integrationStatePath,
    JSON.stringify({
      schema_version: 1,
      release_status: 'NOT_READY',
      tasks: {
        'P4.1': { status: 'PASS', depends_on: [] },
        'P4.2': { status: 'VERIFYING', depends_on: ['P4.1'], blockers: [] },
        'P4.3': { status: 'PENDING', depends_on: ['P4.2'], blockers: [] },
      },
      orchestrator_authorization: {
        stop_at: 'READY_FOR_RELEASE',
        preserve_human_decision_gates: true,
      },
    }),
    'utf8'
  );

  const config = {
    threadId: '01a234b4-cb09-7460-abaa-0b4e059389d8',
    jsonlPath,
    integrationStatePath,
    requestFilePath,
    statePath,
    eventsPath,
    pidPath,
    pollIntervalMs: 45000,
    resetBufferSec: 60,
    maxWakeRetries: 3,
    retryBackoffMs: [15000, 45000, 90000],
    commandTimeoutMs: 5000,
    codexCommand: '/home/primeverose/.local/bin/codex',
    continueMessage: 'Resume Phase 4-7 with independent QA and stop at READY_FOR_RELEASE.',
  };

  return { dir, config, jsonlPath, integrationStatePath, requestFilePath, statePath, eventsPath };
}

function makeTokenCountLine({ tsIso, primaryPct, primaryReset, secondaryPct = 10, secondaryReset = 1796791575, reached = null }) {
  return (
    JSON.stringify({
      timestamp: tsIso,
      type: 'event_msg',
      payload: {
        type: 'token_count',
        rate_limits: {
          limit_id: 'codex',
          primary: {
            used_percent: primaryPct,
            window_minutes: 300,
            resets_at: primaryReset,
          },
          secondary: {
            used_percent: secondaryPct,
            window_minutes: 10080,
            resets_at: secondaryReset,
          },
          rate_limit_reached_type: reached,
        },
      },
    }) + '\n'
  );
}

test('below 100% does not arm or wake even past reset timestamp', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  let nowSec = 1796200000;
  const resetAt = 1796204775;
  const calls = [];

  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date(nowSec * 1000).toISOString(),
      primaryPct: 73,
      primaryReset: resetAt,
    })
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async (cmd, args) => {
      calls.push({ cmd, args });
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
  });

  await monitor.tick();
  assert.equal(monitor.state.activeArm, null);
  assert.equal(calls.length, 0);

  nowSec = resetAt + 120;
  await monitor.tick();
  assert.equal(monitor.state.activeArm, null);
  assert.equal(calls.length, 0);
});

test('exhausted before reset does not wake; wakes once after reset+60s', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt - 600;
  const calls = [];

  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date(nowSec * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt,
    })
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async (cmd, args) => {
      calls.push({ cmd, args, atSec: nowSec });
      return { exitCode: 0, stdout: 'Queued message for thread', stderr: '', error: null };
    },
  });

  // Before reset
  let res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_reset');
  assert.equal(calls.length, 0);

  // Exactly at reset (still within +60s safety buffer)
  nowSec = resetAt;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_reset');
  assert.equal(calls.length, 0);

  // At reset + 59s (must still wait)
  nowSec = resetAt + 59;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_reset');
  assert.equal(calls.length, 0);

  // At reset + 60s -> wake once
  nowSec = resetAt + 60;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'enqueued');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, [
    'queue',
    '--thread',
    config.threadId,
    '--message',
    config.continueMessage,
    '--resume',
  ]);

  // Subsequent ticks do not re-enqueue
  nowSec = resetAt + 180;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'none');
  assert.equal(calls.length, 1);
});

test('persistent dedup prevents re-wake across restarts and handles mid-enqueue crash', async (t) => {
  const { config, jsonlPath, statePath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt + 60;
  const calls = [];

  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((resetAt - 100) * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt,
    })
  );

  const m1 = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async (cmd, args) => {
      calls.push({ cmd, args });
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });
  await m1.tick();
  assert.equal(calls.length, 1);

  // Restart with fresh SupervisorMonitor and duplicate exhausted event for same resetAt
  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((resetAt - 50) * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt,
    })
  );
  nowSec = resetAt + 120;
  const m2 = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async (cmd, args) => {
      calls.push({ cmd, args });
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });
  await m2.tick();
  assert.equal(calls.length, 1);

  // Simulate crash while enqueuing_uncertain for a new window R2
  const resetAt2 = resetAt + 18000;
  const diskState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  diskState.activeArm = {
    armKey: String(resetAt2),
    source: 'rate_limits_primary',
    primaryResetsAt: resetAt2,
    weeklyResetsAt: null,
    effectiveResetsAt: resetAt2,
    status: 'enqueuing_uncertain',
    attempts: 1,
  };
  fs.writeFileSync(statePath, JSON.stringify(diskState, null, 2), 'utf8');

  nowSec = resetAt2 + 120;
  const m3 = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async (cmd, args) => {
      calls.push({ cmd, args });
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });
  await m3.tick();
  assert.equal(calls.length, 1, 'must not spam after uncertain mid-enqueue crash');
  assert.equal(m3.state.wokenResets[String(resetAt2)].status, 'uncertain_on_restart');
});

test('weekly quota exhaustion postpones wake until weekly reset+60s and records reason', async (t) => {
  const { config, jsonlPath, eventsPath } = makeEnv(t);
  const primaryReset = 1796204775;
  const weeklyReset = primaryReset + 3 * 86400;
  let nowSec = primaryReset - 100;
  const calls = [];

  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date(nowSec * 1000).toISOString(),
      primaryPct: 100,
      primaryReset,
      secondaryPct: 100,
      secondaryReset: weeklyReset,
    })
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async (cmd, args) => {
      calls.push({ cmd, args });
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });

  // Past primary reset + 60, still before weekly reset -> must NOT wake
  nowSec = primaryReset + 120;
  let res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_reset');
  assert.equal(monitor.state.activeArm.postponedReason, 'weekly_quota_exhausted');
  assert.equal(calls.length, 0);

  // Just before weekly reset + 60 -> must NOT wake
  nowSec = weeklyReset + 59;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_reset');
  assert.equal(calls.length, 0);

  // At weekly reset + 60 -> wakes once
  nowSec = weeklyReset + 60;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'enqueued');
  assert.equal(calls.length, 1);

  const events = fs
    .readFileSync(eventsPath, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.postponedReason === 'weekly_quota_exhausted'));
});

test('command exit 0 with failed-resume warning records warning and does not re-enqueue', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt + 60;
  const calls = [];

  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((resetAt - 60) * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt,
    })
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async () => {
      calls.push(nowSec);
      return {
        exitCode: 0,
        stdout: '',
        stderr: 'Warning: failed to resume thread on local daemon; message was queued',
        error: null,
      };
    },
  });

  const res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'enqueued_with_warning');
  assert.equal(calls.length, 1);
  assert.equal(monitor.state.wokenResets[String(resetAt)].warningDetected, true);
  assert.match(monitor.state.wokenResets[String(resetAt)].stderrPreview, /failed to resume/i);

  nowSec += 60;
  await monitor.tick();
  assert.equal(calls.length, 1, 'must never re-enqueue after exit 0 warning');
});

test('failed command retries max 3 with bounded backoff and stops retrying after 3 failures', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt + 60;
  const calls = [];

  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((resetAt - 60) * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt,
    })
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async () => {
      calls.push(nowSec);
      return { exitCode: 1, stdout: '', stderr: 'daemon socket unavailable', error: null };
    },
  });

  // Attempt 1 fails -> backoff 15s
  let res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'retry_scheduled');
  assert.equal(calls.length, 1);

  // Within backoff (10s) -> does not retry
  nowSec += 10;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_retry_backoff');
  assert.equal(calls.length, 1);

  // After 15s -> Attempt 2 fails -> backoff 45s
  nowSec += 5;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'retry_scheduled');
  assert.equal(calls.length, 2);

  // Within 45s backoff -> does not retry
  nowSec += 30;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'waiting_for_retry_backoff');
  assert.equal(calls.length, 2);

  // After 45s -> Attempt 3 fails -> exhausted max 3
  nowSec += 15;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'failed_max_retries');
  assert.equal(calls.length, 3);

  // Further ticks never retry again
  nowSec += 300;
  res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'none');
  assert.equal(calls.length, 3);
});

test('malformed lines, partial UTF-8 lines across polls, and file rotation work safely', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt + 60;
  const calls = [];

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async () => {
      calls.push(nowSec);
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });

  // Malformed line + partial UTF-8 line without trailing newline
  fs.appendFileSync(jsonlPath, '{corrupted json line\n', 'utf8');
  const validLine = makeTokenCountLine({
    tsIso: new Date((resetAt - 60) * 1000).toISOString(),
    primaryPct: 100,
    primaryReset: resetAt,
  });
  const half = Math.floor(validLine.length / 2);
  fs.appendFileSync(jsonlPath, validLine.slice(0, half), 'utf8');

  await monitor.tick();
  assert.equal(monitor.state.reader.malformedLines, 1);
  assert.equal(monitor.state.activeArm, null, 'partial line must not be parsed prematurely');
  assert.equal(calls.length, 0);

  // Complete the partial line
  fs.appendFileSync(jsonlPath, validLine.slice(half), 'utf8');
  await monitor.tick();
  assert.equal(calls.length, 1);

  // Rotate/truncate file with a brand new exhausted reset window
  const resetAt2 = resetAt + 18000;
  nowSec = resetAt2 + 60;
  fs.writeFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((resetAt2 - 60) * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt2,
    }),
    'utf8'
  );
  await monitor.tick();
  assert.equal(calls.length, 2);
});

test('ignores stale errors and non-quota HTTP 402; arms on definite current usage-limit error', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt - 300;
  const calls = [];

  // Stale usage-limit error followed by < 100% token_count, plus Claude HTTP 402 and interrupted turn
  fs.appendFileSync(
    jsonlPath,
    JSON.stringify({
      timestamp: new Date((nowSec - 100) * 1000).toISOString(),
      type: 'event_msg',
      payload: { type: 'error', codex_error_info: 'usage_limit_exceeded', resets_at: resetAt },
    }) + '\n'
  );
  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((nowSec - 50) * 1000).toISOString(),
      primaryPct: 50,
      primaryReset: resetAt,
    })
  );
  fs.appendFileSync(
    jsonlPath,
    JSON.stringify({
      timestamp: new Date(nowSec * 1000).toISOString(),
      type: 'event_msg',
      payload: { type: 'error', message: 'Claude worker stopped with HTTP 402 Insufficient Balance' },
    }) + '\n'
  );
  fs.appendFileSync(
    jsonlPath,
    JSON.stringify({
      timestamp: new Date(nowSec * 1000).toISOString(),
      type: 'event_msg',
      payload: { type: 'turn_aborted', reason: 'interrupted', codex_error_info: null },
    }) + '\n'
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async () => {
      calls.push(nowSec);
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });

  await monitor.tick();
  assert.equal(monitor.state.activeArm, null);

  // Now emit definite current usage-limit error tied to resetAt
  fs.appendFileSync(
    jsonlPath,
    JSON.stringify({
      timestamp: new Date((nowSec + 10) * 1000).toISOString(),
      type: 'event_msg',
      payload: {
        type: 'error',
        codex_error_info: 'usage_limit_exceeded',
        message: "You've hit your usage limit",
        resets_at: resetAt,
      },
    }) + '\n'
  );
  await monitor.tick();
  assert.ok(monitor.state.activeArm);
  assert.equal(monitor.state.activeArm.primaryResetsAt, resetAt);

  nowSec = resetAt + 60;
  await monitor.tick();
  assert.equal(calls.length, 1);
});

test('explicit request file validates input strictly and arms when valid', async (t) => {
  const { config, requestFilePath } = makeEnv(t);
  const nowSec = 1796200000;
  const resetAt = 1796204775;

  assert.equal(
    validateRequestPayload(JSON.stringify({ threadId: 'wrong', exhausted: true, resetsAt: resetAt }), config.threadId, nowSec).valid,
    false
  );
  assert.equal(
    validateRequestPayload(JSON.stringify({ threadId: config.threadId, exhausted: true, resetsAt: resetAt * 1000 }), config.threadId, nowSec).valid,
    false
  );

  fs.writeFileSync(
    requestFilePath,
    JSON.stringify({
      threadId: config.threadId,
      exhausted: true,
      resetsAt: resetAt,
      reason: 'manual_usage_limit_no_event',
    }),
    'utf8'
  );

  let curSec = resetAt + 60;
  const calls = [];
  const monitor = new SupervisorMonitor(config, {
    nowMs: () => curSec * 1000,
    runQueueCommand: async () => {
      calls.push(curSec);
      return { exitCode: 0, stdout: 'ok', stderr: '', error: null };
    },
  });

  const res = await monitor.tick();
  assert.equal(res.wakeOutcome.action, 'enqueued');
  assert.equal(calls.length, 1);
});

test('STATE.json stop conditions honor READY_FOR_RELEASE and human/task blocks without stopping on P4.2 VERIFYING', async (t) => {
  // P4.2 VERIFYING must NOT stop
  const verifyingEval = evaluateIntegrationState({
    release_status: 'NOT_READY',
    tasks: {
      'P4.1': { status: 'PASS', depends_on: [] },
      'P4.2': { status: 'VERIFYING', depends_on: ['P4.1'] },
      'P4.3': { status: 'PENDING', depends_on: ['P4.2'] },
    },
    orchestrator_authorization: { preserve_human_decision_gates: true },
  });
  assert.equal(verifyingEval.shouldStop, false);

  // READY_FOR_RELEASE must stop
  const readyEval = evaluateIntegrationState({
    release_status: 'READY_FOR_RELEASE',
    tasks: { G7: { status: 'PASS', depends_on: [] } },
  });
  assert.equal(readyEval.shouldStop, true);
  assert.equal(readyEval.reason, 'release_status_READY_FOR_RELEASE');

  // Explicit human gate must stop
  const gateEval = evaluateIntegrationState({
    release_status: 'NOT_READY',
    human_gate: true,
    tasks: { 'P6.1': { status: 'VERIFYING', depends_on: [] } },
  });
  assert.equal(gateEval.shouldStop, true);

  // All pending tasks transitively blocked must stop
  const blockedEval = evaluateIntegrationState({
    release_status: 'NOT_READY',
    tasks: {
      'P4.1': { status: 'PASS', depends_on: [] },
      'P4.2': { status: 'BLOCKED', depends_on: ['P4.1'], blockers: ['human_decision'] },
      'P4.3': { status: 'PENDING', depends_on: ['P4.2'] },
      G4: { status: 'PENDING', depends_on: ['P4.3'] },
    },
  });
  assert.equal(blockedEval.shouldStop, true);
  assert.equal(blockedEval.reason, 'all_pending_tasks_blocked');

  // Integration with monitor: stops before waking if READY_FOR_RELEASE
  const { config, jsonlPath, integrationStatePath } = makeEnv(t);
  const resetAt = 1796204775;
  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((resetAt - 60) * 1000).toISOString(),
      primaryPct: 100,
      primaryReset: resetAt,
    })
  );
  fs.writeFileSync(
    integrationStatePath,
    JSON.stringify({ release_status: 'READY_FOR_RELEASE', tasks: {} }),
    'utf8'
  );
  const calls = [];
  const monitor = new SupervisorMonitor(config, {
    nowMs: () => (resetAt + 60) * 1000,
    runQueueCommand: async () => {
      calls.push(1);
      return { exitCode: 0, stdout: '', stderr: '', error: null };
    },
  });
  const res = await monitor.tick();
  assert.equal(res.status, 'stopped');
  assert.equal(calls.length, 0);
});

test('usage-limit arm persists across terminal/start events without fresh quota, clears only on fresh below-100 quota', async (t) => {
  const { config, jsonlPath } = makeEnv(t);
  const resetAt = 1796204775;
  let nowSec = resetAt - 200;
  const calls = [];

  fs.writeFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((nowSec - 10) * 1000).toISOString(),
      primaryPct: 99,
      primaryReset: resetAt,
    }) +
      JSON.stringify({
        timestamp: new Date(nowSec * 1000).toISOString(),
        type: 'event_msg',
        payload: {
          type: 'error',
          codex_error_info: 'usage_limit_reached',
          message: "You've hit your usage limit",
        },
      }) +
      '\n' +
      JSON.stringify({
        timestamp: new Date((nowSec + 1) * 1000).toISOString(),
        type: 'event_msg',
        payload: { type: 'task_started' },
      }) +
      '\n' +
      JSON.stringify({
        timestamp: new Date((nowSec + 2) * 1000).toISOString(),
        type: 'event_msg',
        payload: { type: 'task_complete' },
      }) +
      '\n',
    'utf8'
  );

  const monitor = new SupervisorMonitor(config, {
    nowMs: () => nowSec * 1000,
    runQueueCommand: async () => {
      calls.push(nowSec);
      return { exitCode: 0, stdout: 'queued', stderr: '', error: null };
    },
  });

  await monitor.tick();
  assert.ok(monitor.state.activeArm, 'must remain armed across task_started/task_complete');
  assert.equal(monitor.state.activeArm.primaryResetsAt, resetAt);

  // Fresh below-100% quota evidence DOES disarm it
  fs.appendFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date((nowSec + 20) * 1000).toISOString(),
      primaryPct: 12,
      primaryReset: resetAt + 18000,
    })
  );
  await monitor.tick();
  assert.equal(monitor.state.activeArm, null, 'fresh below-100% quota recovers and disarms');
  assert.equal(calls.length, 0);
});

test('CLI config parser accepts --config path and --once runs with custom config path', async (t) => {
  assert.deepEqual(parseCliArgs(['--config', '/tmp/custom.json']), {
    configPath: '/tmp/custom.json',
    once: false,
  });
  assert.deepEqual(parseCliArgs(['--config=/tmp/custom2.json', '--once']), {
    configPath: '/tmp/custom2.json',
    once: true,
  });
  assert.throws(() => parseCliArgs(['--config']), /requires a file path/);

  const { dir, config, jsonlPath } = makeEnv(t);
  const customCfgPath = path.join(dir, 'custom-config.json');
  fs.writeFileSync(customCfgPath, JSON.stringify(config, null, 2), 'utf8');
  fs.writeFileSync(
    jsonlPath,
    makeTokenCountLine({
      tsIso: new Date().toISOString(),
      primaryPct: 55,
      primaryReset: 1796204775,
    }),
    'utf8'
  );

  const stdout = execFileSync(
    process.execPath,
    ['/tmp/diary-agy-supervisor/monitor.mjs', '--config', customCfgPath, '--once'],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.activeArm, null);
  assert.equal(parsed.latestQuota.primary.usedPercent, 55);
  assert.ok(fs.existsSync(config.statePath), 'state.json written to custom config statePath');
});


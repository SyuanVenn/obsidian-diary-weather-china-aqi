# Root deployment verification

AGY implementation and targeted rework independently reviewed by root. 13/13 deterministic tests independently rerun PASS. The error→task_complete wake-loss counterexample failed before and passes after. Agent initial detached launch was denied in AGY; root started using existing user-authorized local exec. No bypass setting was added.

- Daemon PID: 286035; runtime: /tmp/diary-agy-supervisor.
- Actual daemon state running=true; first liveness check via process.kill(pid,0) PASS.
- Incremental reader consumed actual current-thread quota: 81% of300-minute window, reset 2026-12-02T09:46:15.000Z (2026/12/2 17:46:15 Asia/Taipei). Below100 => no wake armed.
- Runtime systemd-inhibit wrapper PID286032 prevents idle/sleep for daemon lifetime; exits/releases when daemon stops. No persistent power configuration change. Reboot/power loss still stops this /tmp runtime.
- Exactly one queue+resume attempt per exhausted reset key; actual future reset/resume has NOT happened yet, no live continuation was injected during active root work. Failed-resume warnings are retained instead of repeatedly enqueueing.
- Release READY_FOR_RELEASE or explicit human blocker stops daemon. Codes, contract, tests and receipts archived; runtime state remains authoritative.

Second independent liveness/heartbeat check PASS: PID286035, last poll 2026-12-02T06:49:56.726Z, primary 85%, no premature wake armed.

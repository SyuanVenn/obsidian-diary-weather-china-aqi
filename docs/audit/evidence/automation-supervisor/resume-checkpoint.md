# Unattended continuation checkpoint

Main user worktree `/home/primeverose/Projects/Diary Weather & China AQI` remains dirty at0721ae9. Never reset/clean/overwrite it. Active integration `/tmp/diary-g02.Was4HG/integration`, branch audit/phase-3-7; verify actualHEAD/status each resume.

P4.1 product D1–D9 explicitly approved (approval.md). P4.2 independentlyPASS at7b7117fe8b31b984bc3c0e1db6bb314ba11f2573, safely integrated1af0d33 + evidence05f8f96. 262tests; source/test/buildinputs identical; bundle7e322b873192d75bb93f2926b27122fcc77f2612090f4e84be4c31c7d69d2304. OriginalB1 fixed; NB1 semantic coherence assignedP4.3. No P4.2 candidate-only failure integrated.

Current worker P4.3 Claude3828ee48 in/tmp/diary-p43-worker, base05f8f96e6d8e0c4b5c64e7dd876e8e35b957980a. Contract docs/audit/evidence/p4-3/contract.md and/tmp/diary-p43-contract.md. Wait real/tmp/diary-p43-evidence/result.json +report; verify candidateclean/range/checklogs. Not integrated, author cannotPASS. Any nativeClaudeHTTP402 => user explicitly requiresAGY fallback, NOT a Codex subagent. Reconcile existing writers before takeover.

Root helpers (temporary runtime, copies archived here):
- node /tmp/diary-orchestrate.mjs status (nativeClaude busy only)
- launch CWD CONTRACT EVIDENCE worker|reviewer MAXTURNS: actual nativeClaude--bg; no modeloverride; now automatically updates returns-config.json after every successfullaunch.
- archive SOURCE RELATIVE_UNDER_docs/audit/evidence (omits rawlogs/generatedbundles); patch-task ID JSONFILE (rootexclusiveSTATE).
- node /tmp/diary-audit-integration-check.mjs EVIDENCE EXPECTEDHASH runs npmci/typecheck/test/build and recordsactualexits/hash, stopsfailure.

Next: independentP4.3QA in detached exactcandidate checkout, different implementer. Full task /tmp/diary-p43-qa-template.md (archived underp4-3). Instantiateplaceholders; priorP4.2 tests imports must pointNEWcheckout. No trackingeditsbyreviewer. Max2targetedreworks; ifstillfailBLOCKED, keepdownstreamPENDING. PASSrequires independentreview+safeintegration+actualchecks. Re-review integrateddifferences; exact source/test/buildinputs equality plusdocsreview and matchinghash acceptable. No ordinaryuserconfirmationneeded. ThenG4 (template/tmp/diary-g4-qa-contract-template.md), P5.1→P5.2→P5.3→G5→P6.1→P6.2→G6→G7 perQUEUE. Preserve realCI/device/licensehuman gates, no fakePASS. Do all independently possible work before asking necessaryhuman decisions. StopREADY_FOR_RELEASE withoutpublish/push/realVault/licensechoice.

After every dispatch, updateSTATE with worker/QA sessions, isolatedworktree/base/candidate/status/attempts/evidence; rootexclusive. Update durable-path-map.json beforearchiving new/tmp sources. Gitcommit authorized isolation/evidence only.

Quota watchdog runtime/tmp/diary-agy-supervisor/monitor.mjs PIDinstate.json/daemon.pid, wrapper systemd-inhibit PIDin inhibitor-launch.json. It watches SAME Codex thread01a234b4-cb09-7460-abaa-0b4e059389d8 localJSONL, arms only exhausted fivehourwindow/definitequotaerror; reset+60s then codexqueue--resume onceperwindow, persistentdedup. Sourceconfirmedactualquota;13testsPASS; nofuturelive-reset claim. Runtimeinhibitorpreventsidle/sleep withoutsettingschanges; reboot/powerlosskills/tmp runtime. Human gate/READY stops. Secondary returns watcher setup ongoing atthischeckpoint; read currentSTATE/runtime receipts toverify deployment, notthishistoricalsnapshot.

For backgroundreturn setup, helperlaunchupdatesreturns-config.json. If manually launching AGYfallback, root MUST update this file {watchId,newunique,sessionId:"agy:<pid>",cwd,evidenceDir,role,createdAt:Date.now()}; sidecar watches receipt files; nativeClaudeidle detection only fornativeClaude. Do NOT leave oldwatch target. Root can observeAGYexit fromitsownwrapper/pid ifno receipt. Sourcecode safety/QA unchanged.

Worker-return sidecar now RUNNING (PID from returns-daemon.pid/STATE), QA007da02a watches P4.3 candidateef02bb4; workerevidence archived underp4-3/worker. 305author tests; independentQA NOT yet passed or integrated. Sidecar waits root task_complete before resuming SAME thread. Root helpers automatically update return-watch on each nativeClaude launch.

Login restored by user; confirmed actual AGY tools and clean305test/typecheck/build run. P4.3 QA now AGY conversationb8f2a6b3-a95f-4533-9f76-7af0e60b60e6 PID311186, evidence/tmp/diary-p43-qa-agy-retry-evidence. No verdict yet. Both supervisors restarted; actual PIDs inSTATE/runtime. An AGY exit sentinel writes explicitly typed supervisor_failure_receipt (verdict:null,status:FAILED) only if process exits withoutQA; this is an operational alert, NEVER reviewerPASS. Reconcile actuallogs on such alert.

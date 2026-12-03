# P6.2 attempt3 / FINAL targeted rework2 of max2 / Worker
Base81104dfa61706a0fd6bf639307d189547165fc1d; isolated /tmp/diary-p62-r2 branch audit/p6-2-r2; evidence /tmp/diary-p62-r2-evidence. Original task/safety /tmp/diary-p62-contract.md + /tmp/diary-p62-r1-contract.md remain. ReadformalQA2FAIL /tmp/diary-p62-qa2-evidence/verdict.json/report.md andadversarial/run_orig_probes.mjs/run_new_probes.mjs/semanticresults. All22originalprobes/Node22PASS independently, preservethose. RootexclusiveSTATE/issues/dispatch/integration. No selfdispatch/push/tag/publish/workflowdispatch/realVault/dirtymain/liveweatherAPI/credentials/modelaccountchanges/licenseauthorversionplatformdecisions/systeminstall. PythonONLYuv. Read-onlyofficialdocs/npm allowed. ReuseofficialverifiedtemporaryNode22 under /tmp/diary-p62-qa2-evidence/node22-tmp orverifiedfreshbinary, no globalinstall.
Allowed ONLY scripts/verify-release.mjs,scripts/build-release.mjs,test/release-tooling.test.mjs, docs/release-provenance.md IFneededaccuratelimits. No source/runtime/existingTS/package/lock/workflows/manifest/LICENSE/versions/author/STATE/audit edits. Minimalexactfixes, no newframework/features/unrelatedrefactor. Existing393TS+9toolingcoverage mustremain.
Firstadaptimports/outputpathsONLY ofQA2newprobes toTHIScheckout, preserveoriginals/precisediff/rawsemanticresults againstbase. AddpermanentregressionsBEFOREfixandrecordfailures. Harnessreturns0evenFAIL, assertsemanticresultsnotexit0alone. Thenfix:
F1 high: JSONmetadata expectedplainobject mustrejectnull/array/boolean/number/string, recorderroratreadboundary/callers; distinguishparseerror vsvalidparsednull, no truthinessskip meansOK. Coverprovenance/stagedmanifest/repo manifest/package/package-lock/versions. Missing/parse/typeerrorfailclosedwithoutuncaughtorfalseok. Preservevalidnormalmetadata/license.
F2 high: onlyrecognizedcanonicalcommandnames; normalize npmci andnpmci--offline asoneinstallationstep; rejectduplicate/conflictingsteps andcombinedverifyrecordvssplitcollisions. Enforcebidirectionalconsistency commandsPASS/SKIPPED,exit0/null, skippedSteps/skips.tests/skips.workflows, verificationComplete inSTRICTandallowIncomplete. Unknownforgedchecks notproof. Removingunusedcombinedlegacyformatallowedifownnewformat/tests/docsconsistent; no externalcompatpromisefornewtools. CompleteverificationmeansALLrequiredactualchecksPASS; partialmustnotpassdefault. PositiveintegerlockfileVersionminorcoverednarrowly; no extrafuturefeatures.
F3 mediumdata-protection: repeatoutDirvalidationimmediatelyBEFOREswap/backup (ancestorcomponentsymlinkchecks/canonicalrepo/sourceoverlap/validnonemptyownedreleasedir), andagainbeforedeletingbackupcontent ifcouldhavechanged. Reporteduserfilecreatedduringnpmci intoinitialnonexistentoutDir mustabortandpreserveuserfile. Collisionfreebackupnaming mkdtemp/exclusive insteadoftimestamponly. Prioroutputchangedafterfirstcheck invalidatesreplacement; don'tdeleteunvalidated/concurrentuserdata. Newstagingverifiedfirst, abortpreservesprioroutputs/sentinels; onlycleanupownedtemporarydirs. Revalidatebackupbeforecleanup; ifcan'tproveunchangedvalidrelease preservebackup/reporterror. TestONLYdisposablemkdtempfixtures, NEVERactualworkspace/home/Vault. Avoidclaiming portableNodefullysolvesarbitraryhostilefilesystemraces; documentprecisecoverage/limits butfixdeterministicreportedrace.
F4 medium: withinGitHubdoublebraceworkflowexpressions rejectanyreference tosecretscontextidentifier, includingbaresecrets/toJSON(secrets)/nestedfunction/dot/bracket/whitespace, acrossrun/env/with/if andnestedfields. AvoidfalsepositiveordinaryEnglishoutsideexpression orquotedliteralifappropriate. Preserveactualenvmappingofuntrustedgithubinputallowedvsdirectruninterpolationblocked. Narrowtokenchecks noarbitraryexpressionevaluator/framework.

Exactformalfindings:
[
  {
    "id": "P62-QA2-F1",
    "kind": "new",
    "severity": "high",
    "owned_paths": [
      "scripts/verify-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/verify-release.mjs:40-51,198-264,879-899",
    "repro": "Run probe N3A-NULL-JSON-BYPASS in /tmp/diary-p62-qa2-evidence/adversarial/run_new_probes.mjs: write `null` to provenance.json, or write `null` to staged manifest.json (with updated SHA256SUMS.txt/provenance artifacts), or write `null` to repo manifest.json / package.json.",
    "actual": "readJson() returns `null` for both parse errors and literal JSON `null` without recording an error. verifyReleaseDir checks `if (prov !== null)` and `if (stagedManifest)`, and verifyRepoRelease checks `if (manifest)` / `if (pkg)` / `if (pkgLock)` / `if (versions && manifest)`, so literal `null` completely bypasses schema/metadata/cross-check validation and returns `{ ok: true, errors: [] }`.",
    "expected": "readJson() (or callers) must distinguish missing/parse-error from parsed JSON values, and verifyReleaseDir / verifyRepoRelease must fail closed if provenance.json, manifest.json, package.json, package-lock.json, or versions.json parses to `null` or any non-plain-object value."
  },
  {
    "id": "P62-QA2-F2",
    "kind": "new",
    "severity": "high",
    "owned_paths": [
      "scripts/verify-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/verify-release.mjs:653-752",
    "repro": "Run probe N2B-COMMANDS-AND-PARTIAL-CONSISTENCY in /tmp/diary-p62-qa2-evidence/adversarial/run_new_probes.mjs testing: (1) forged unknown command `{ command: 'forged-unknown-check', exitCode: 0, durationMs: 1, status: 'PASS' }`; (2) conflicting duplicate `npm ci` + `npm ci --offline`; (3) under `allowIncomplete: true`, combined `verifyRepoRelease + verifyWorkflowsInRepo` PASS alongside `verifyWorkflowsInRepo` SKIPPED; (4) under `allowIncomplete: true`, `verificationComplete: false, skippedSteps: ['npm test'], skips: { tests: true }` while `npm test` command entry claims `status: 'PASS', exitCode: 0`.",
    "actual": "verifyReleaseDir returned `ok: true` for all 4 forged/conflicting cases.",
    "expected": "Allowlist only recognized provenance command names, reject conflicting duplicate step entries (`npm ci` vs `npm ci --offline`, combined `verifyRepoRelease + verifyWorkflowsInRepo` alongside split entries), and enforce bidirectional consistency between `commands` statuses, `skippedSteps`, `skips`, and `verificationComplete` under both strict and `allowIncomplete: true` modes."
  },
  {
    "id": "P62-QA2-F3",
    "kind": "new",
    "severity": "medium",
    "owned_paths": [
      "scripts/build-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/build-release.mjs:259-281",
    "repro": "Run probe N1D-TOCTOU-OUTDIR-RACE in /tmp/diary-p62-qa2-evidence/adversarial/run_new_probes.mjs where a user file is written into an initially-nonexistent `outDir` during the `npm ci` phase of buildCleanRelease.",
    "actual": "stageAndVerifyReleaseDir only checks `existingStat.isSymbolicLink() || !existingStat.isDirectory()` before renaming `outDir` to `backupDir` and executing `rmSync(backupDir, { recursive: true, force: true })`, deleting the concurrently created `user-created-during-build.txt` and exiting 0.",
    "expected": "Re-validate `outDir` (assertNoSymlinkInPath plus non-empty `verifyReleaseDir(outDir, { allowIncomplete: true })` check) immediately before moving/backing up `outDir` for swap, failing closed without deleting unvalidated user files; also use collision-free temp backup naming."
  },
  {
    "id": "P62-QA2-F4",
    "kind": "new",
    "severity": "medium",
    "owned_paths": [
      "scripts/verify-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/verify-release.mjs:14-16,370-377,503-512",
    "repro": "Run probe N4-WORKFLOW-SECURITY-BOUNDARIES (`ci-tojson-secrets` subcase) in /tmp/diary-p62-qa2-evidence/adversarial/run_new_probes.mjs passing `run: echo \"${{ toJSON(secrets) }}\"` to `verifyWorkflowSecurity(..., 'ci')`.",
    "actual": "`verifyWorkflowSecurity` returned `ok: true` because `SECRETS_CONTEXT_RE` (`/\\bsecrets\\s*(?:\\.|\\[)/`) only matches `secrets.` or `secrets[`, missing `toJSON(secrets)` and `${{ secrets }}`.",
    "expected": "Inside `${{ ... }}` workflow expressions (and across `run`/`env`/`with`/`if`), reject any reference to the `secrets` context identifier (`\\bsecrets\\b` inside `${{ ... }}`) while avoiding false positives on plain English text like step names."
  }
]

Validation: npmci/typecheck/393TS+>=9toolingdefault+LA onNode26 ANDofficialNode22(checkactualchildnodePATH), build/verifyrelease hash16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6. All22originalsemanticprobes+QA2newprobespasswithpathonlyadaptations, newpermanenttype/race/contradiction/secretsvarianttests, noassertionweakening. Exactfrozenfinalcandidatecleanarchivebuild+verifyNode22&26 intoFRESHsafeoutputdirs, allcommands+skips/provenance truthful. Onlineauditall/omitdevactualtimestamp/exits, docslinks/protectedpathsdiff/diffcheck. No forcedauditfix/dependencychanges. CommitisolatedbranchbeforeexactSHAcleanbuild, freezeafterreceipt/noamenddeliveredcandidate. ArtifactsunsignedlocalJSONnotcryptographicproof, G6actualremoteCI/SigstoreNOTEXECUTED (nopush/dispatch), G7devicesunexecuted. No fakePASS/READY.
Deliver result.json/report.md taskP6.2attempt3/rework_round2 base/candidateSHA/changedpaths/actualchecks/perfindingclosure/semanticresults/limits. CANDIDATE_READYorFAILED/BLOCKED, neverfinalPASS. Stopafterdelivery, rootfreshindependentQA. LASTautomaticrework: remainingrealFAIL=>BLOCKED, NOthirdroundorrenaming. Providererrorsdon'tconsumeadditionalcodebudget; preservesamecontext/worktreeifquota.

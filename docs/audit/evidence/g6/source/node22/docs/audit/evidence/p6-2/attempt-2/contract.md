# P6.2 attempt2 / targeted rework1 of max2 / Worker
Base0ca03d442090f601199f121b03b396b3017b4583; branch audit/p6-2-r1; isolated /tmp/diary-p62-r1; evidence /tmp/diary-p62-r1-evidence. PriorP6.1PASS, originalP62safety/acceptance /tmp/diary-p62-contract.md retained. ReadformalFAIL /tmp/diary-p62-qa-evidence/verdict.json/report.md andadversarial/run_probes.mjs/probe_results.json/probes.log. RootexclusiveSTATE/issues/dispatch/integration. PythonONLYuv. No realVault/dirtymain/liveweatherAPI/push/tag/publish/workflowdispatch/credentials/account/modelchanges/licenseauthorversionplatformchoices/selfdispatch. Officialreadonlysourceverification/npm registry/audit allowed, no globalsysteminstall. Only disposablemkdtempfixtures for destructiveprobes; NEVER targetactualrepo/main/home/data evenfornegative tests.
Allowed scripts/build-release.mjs,scripts/verify-release.mjs,test/release-tooling.test.mjs; docs/ci.md,docs/release-provenance.md,docs/release-checklist.md foraccuratesafety/verificationsemantics andtimestampminor; .github/workflows/ci.yml,release-build.yml ONLYnecessarypin/input/caching/security consistency; package.json ONLYtest/verification script wiring ifnecessary. No src/runtime/existingTS/tests/deps/lock/manifest/version/LICENSE/author/STATE/audit edits. Existing393TS+5toolingassertionsmustretainintendedcoverage, no droppingassertions togreen. Avoid genericframework/featureexpansion; minimal safe implementation for exactfourissues. Unsafe optionaldebugskipflags MAYbe removed/rejected ratherthanpreservedifthat simplifies correctness; explicitlydocument/test removal, don'tsilentlydowngradechecks.

FIRST reproduce original reviewerprobes onTHIScheckout viaimport-pathadaptationONLY; save original/diff/rawlogs+resultsJSON. Harnessreturns0whilefailcasesrecorded, so don'tclaimpassfromexit0: assert eachsemanticresult. Add permanentregressionsbeforefix and recordfailingtests. Thenfix:
1. CriticalB1: outputpath guard BEFOREbuild/destructiveoperations; rejectempty/missing/flaglike CLIvalues, repo root/ancestors/filesystemroot/home/gitdir/trackedsourcepaths, symlinks andancestorcomponents resolvingthroughsymlinks; verify repoDir actual canonicalgittoplevel. Do not rmSyncarbitraryoutDir. Existingnonemptynonreleaseuserdatafailclosedwithzero mutation. Prefer fresh sibling staging+verify thenatomicreplace ONLYpreviousvalidatedownedreleaseoutput; errorsretainprioroutputsandsentinels, handlecleanup/rollback. Safety mustcoverAPI+CLI default/custom paths, relative/empty/ancestor/.git/src/existinguserdata/symlink/nestedsymlink. Testsprobesonlytempfixtures andstrictno realdata. No bypass via pathnormalize/trailingseparator/--out-dir --skip-tests. Don'tignore errors as success.
2. HighB2: record actualexecutedPASS/FAIL vsSKIPPED/null accurately; separateverifyRepoReleaseandverifyWorkflowsInRepo ifsupportskips; explicit verificationComplete/skippedSteps. verifyReleaseDir rejects incompleteprovenance bydefault. Removing/rejectingskipflagsalsoacceptable ifAPI/CLItests/docsconsistent. Never produce falsePASS flags. Fullrelease pipeline alwaysrequiredchecks. LocalJSON explicitlynotcryptographicattestation.
3. HighB3: releaseDirfullschemaandcrosschecks: checksumduplicates/missing/extra/traversal reject; provenance schemaVersion1/attestationTypelocal-build-metadata-only/sourcecommit+tree40hex/environment Node/npm/lockfileSHA+validstructure/commandsrequiredpassing-exit0+notmissingsteps/exact4artifactkeysandhashsize correct; manifestvalidJSON/id/version/author/minapp matchesactualprovenance/pluginmetadata, licensecanonicalMIT+approvedholder/nonemptystyles/bundlepurity. Rejectmalformedstagedassets evenifhashesupdated; preserveknownformatsemantics. Checksymlink/nonregularassets/extrauntrackedfiles; no accepting selfreportedSigstoreverificationfromJSON. Cannotproveauthenticityagainstattackerrewritingentireunsigneddirectory: documentthislimit, enforceinternalconsistency ratherthanclaimtrustedprovenance. ActualrepoSHA optionalverificationassociations must be truthful, no madeupfullverification.
4. MediumB4: normalizeonmapping/array/scalartriggers, rejectpull_request_target eachform; CIallowedtriggercontract andmanualrelease workflow_dispatchonly. Secretscontextdetect dot/bracket/whitespace forms, untrustedgithub.event/github.head_ref interpolation inrun rejected, safe envmappingnotfalselyblocked; YAMLanchors/mergedpermissions can'tbypassifparserenables. Keep actualworkflows minimalpermissions/pinnedSHA, releaseattestationelevatedpermissionsonlynecessarymanualstage, noreleasepublication.
MinorNB1 timestamps updateaccurately scopedactualrun, don'tsayprecommitauditwaspostcommit. NB2 remove redundantcacheflags ordisablecachinginelevatedworkflowwhereappropriate (nounrequestedCIfeatures). NB3regexbundlelimitsdocumenthonestly. NB5CLI/reporoot fixes includedB1. Node22NOTVERIFIED remainsruntimegap, tryactualtemporaryofficialNode22binarywithverifiedofficialchecksumoravailablelocaltool (no systeminstall/globalpackages), PATHcorrectsoNode22runschildnpm/node; recordexactversions/output. Staticcompatibilitynotactualtest; can'tfetch=>truthfullynotverified, nooverride/model/account.

Full findings for exactrepro/expectation:
[
  {
    "id": "P62-QA-B1",
    "severity": "critical",
    "owned_paths": [
      "scripts/build-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/build-release.mjs:94-96,187-188,278-293",
    "repro": "Run adversarial probes P1A-OUTDIR-REPO-ROOT through P1G-OUTDIR-SYMLINK in /tmp/diary-p62-qa-evidence/adversarial/run_probes.mjs on disposable temp fixtures with sentinels (e.g., buildCleanRelease({ repoDir, outDir: repoDir }), CLI `--out-dir \"\"`, `outDir: parentOfRepo`, `outDir: join(repoDir, '.git')`, `outDir: join(repoDir, 'src')`, `outDir: preexistingUserDir`, `outDir: symlink` / `join(symlink, 'nested')`).",
    "actual": "buildCleanRelease unconditionally executes `rmSync(outDir, { recursive: true, force: true })` before staging. All 7 probes destroyed repo root/.git/src/ancestor sentinel/arbitrary preexisting user files/symlink or nested symlink target directory contents.",
    "expected": "Validate and guard `outDir` fail-closed before any destructive operation: reject empty `--out-dir` or flag-like values, reject `repoDir` itself, any ancestor of `repoDir`, filesystem root, `os.homedir()`, `.git` or paths inside `.git`, tracked repo subdirectories, symlinks or paths resolving through symlinks (`lstatSync` + `realpathSync`), and non-empty preexisting directories containing non-release user files; stage and verify in a temporary directory before replacing a valid prior staging directory so failures cannot delete existing data."
  },
  {
    "id": "P62-QA-B2",
    "severity": "high",
    "owned_paths": [
      "scripts/build-release.mjs",
      "scripts/verify-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/build-release.mjs:155-185,212-260; scripts/verify-release.mjs:499-535",
    "repro": "Run probe P2C-SKIP-TRUTHFULNESS in /tmp/diary-p62-qa-evidence/adversarial/run_probes.mjs invoking buildCleanRelease with `{ skipTests: true, skipWorkflows: true }` on a disposable git repo, then inspect provenance.json and run verifyReleaseDir(outDir).",
    "actual": "When `skipWorkflows: true`, `buildCleanRelease` skips `verifyWorkflowsInRepo(tmpBuildDir)` yet still records `{\"command\": \"verifyRepoRelease + verifyWorkflowsInRepo\", \"exitCode\": 0, \"status\": \"PASS\"}` in `provenance.json`. When `skipTests: true`, `npm test` is silently omitted without any explicit skip/partial/unverified marker, and `verifyReleaseDir` returns `ok: true`.",
    "expected": "Record exact executed vs skipped steps truthfully in `provenance.json` (e.g. `status: \"SKIPPED\"`, `exitCode: null`, separate `verifyRepoRelease` vs `verifyWorkflowsInRepo` records, and explicit `verificationComplete: false` / `skippedSteps` markers when `--skip-tests` or `--skip-workflows` is passed), and have `verifyReleaseDir` enforce complete-verification consistency (or reject incomplete/skipped release provenance unless explicitly allowed)."
  },
  {
    "id": "P62-QA-B3",
    "severity": "high",
    "owned_paths": [
      "scripts/verify-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/verify-release.mjs:465-545",
    "repro": "Run probes P3C-DUPLICATE-CHECKSUM-LINE, P3E-PROVENANCE-JSON-SPOOFING, and P3F-TAMPERED-STAGE-ASSETS in /tmp/diary-p62-qa-evidence/adversarial/run_probes.mjs against disposable staged release directories.",
    "actual": "`verifyReleaseDir` returned `ok: true` for: (1) duplicate asset lines in `SHA256SUMS.txt`; (2) 6/6 `provenance.json` spoofing mutations (invalid `source.treeSha`, spoofed `attestationType: \"sigstore-verified\"`, mismatched `pluginMetadata.version`, deleted `environment`, `commands` with `exitCode: 1 / status: \"FAIL\"`, and extra `artifacts[\"secret.key\"]`); and (3) 4/4 tampered staged assets with updated hashes (malformed JSON `manifest.json`, mismatched `manifest.json` id/version vs `provenance.json`, empty `styles.css`, and non-MIT `LICENSE`).",
    "expected": "`verifyReleaseDir` must reject duplicate lines in `SHA256SUMS.txt`, enforce full `provenance.json` schema/field invariants (`schemaVersion === 1`, `attestationType === \"local-build-metadata-only\"`, 40-hex `source.treeSha`, valid `environment` & `lockfile`, passing `commands` without failures, exact `EXPECTED_RELEASE_ASSETS` keys in `artifacts`), validate staged `manifest.json` / `LICENSE` / non-empty `styles.css`, and cross-check staged `manifest.json` & `LICENSE` against `provenance.json.pluginMetadata`."
  },
  {
    "id": "P62-QA-B4",
    "severity": "medium",
    "owned_paths": [
      "scripts/verify-release.mjs",
      "test/release-tooling.test.mjs"
    ],
    "source": "scripts/verify-release.mjs:312-345,395-400",
    "repro": "Run probes P4A-YAML-ARRAY-PULL-REQUEST-TARGET and P4B-SECRETS-BRACKET in /tmp/diary-p62-qa-evidence/adversarial/run_probes.mjs passing `on: [push, pull_request_target]` and `secrets['TOKEN']` to `verifyWorkflowSecurity(..., \"ci\")`.",
    "actual": "`verifyWorkflowSecurity` returned `ok: true` for `on: [push, pull_request_target]` (because `typeof [] === \"object\"` and `hasOwnProperty(arr, \"pull_request_target\")` is false) and `ok: true` for `${{ secrets['TOKEN'] }}`.",
    "expected": "Handle YAML `on` triggers whether mapping, array, or scalar string (rejecting `pull_request_target` in array or mapping form for `ci` and enforcing mapping/scalar `workflow_dispatch` cleanly), and detect bracketed `secrets[...]` as well as untrusted GitHub context interpolations (`github.event.*`, `github.head_ref`) in `run:` steps."
  }
]

Validate actual npmci/typecheck/npmtest393TS+newtoolingdefault+LA/build/hash16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6, npmrunverifyrelease, safeexactfinalcandidatecleanbuild/verifyoutput andnewadversarials. Re-runoriginalreviewerprobe sourcesonlyimportadapted, preserveanyharnessfixtureadjustmentprecisediffandcontractreason, neverlowerassertions. Requiredcommandsmustnotbe falselyskippedorprovenancepass. Actualonlineauditall/omitdevcapturetimestamp+exits, no forcedfix. Protectedsource/lock/metadataunchangedproof, doclinks anddiffcheck. Freeze finalcommitthenbuildfromexactSHA, preserveevidenceoutsidegit, don'tamenddeliveredcandidate. Stopafterresult/reportCANDIDATE_READYorFAILED/BLOCKED, notPASS. Includeattempt2/reworkround1/perfindingbeforeafter/newhash+limits/remoteCIactualNOTEXECUTED. Rootfreshindependentreview beforeintegration; max2automaticreworks. RemoteCI/Node22futuregaps notcodeFAILandnobudgetconsumption; nopush/dispatchtoforcePASS.

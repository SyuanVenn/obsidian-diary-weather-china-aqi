# P5.3 attempt2 / targeted rework1 of max2 / Worker
Base=d19540f2a6e0219b5f6b3c4e1839dfef6cc98691; branch=audit/p5-3-r1; worktree=/tmp/diary-p53-r1; evidence=/tmp/diary-p53-r1-evidence. Sameoriginalsafety/productclauses /tmp/diary-p53-contract.md; noSTATE/QUEUE/auditreport/commitoutsidescope/dependency/API/AQI/realVault/liveAPI/push/publish/model/accountchange/selfdispatch.
Scope: src/core/noteProcessor.ts, src/core/batchPlanner.ts, src/core/batchRunner.ts onlynecessarypre-request/fullidentityguard; src/core/boundedSnapshot.ts forminorbudget/Proxyfixes; test/batch-planner.test.ts,batch-runner.test.ts,main-batch.test.ts,batch-resources.test.ts,auto-fill-readiness.test.ts necessaryregressions; docs/batch-fill.md/docs/auto-fill-readiness.md onlyifclarifyingboundsemantics. No UI/otherfile/approveddataformat/settingsprotocolchanges.
Read independentFAIL /tmp/diary-p53-qa-evidence/verdict.json/report.md plusindependent/p53-independent-qa.test.ts,p53-guard-probes.test.ts,p53-resources-and-stress.test.ts andlogs. FirstadaptimportsONLY toTHIScheckout and reproduceconfirmedblockingfailuresagainstbase; savebeforeactualexitlogs. Do NOT lowerorignoreassertions; preserveoriginalreviewerevidence. Addpermanentregressions thenfix. Findings:
[
  {
    "id": "P53-B1",
    "severity": "high",
    "owning_paths": [
      "src/core/noteProcessor.ts",
      "src/core/batchRunner.ts"
    ],
    "rootcause": "fillNote() calls batchGuard.validatePreRequest() at line 268 BEFORE reading app.metadataCache.getFileCache(file)?.frontmatter at line 277 and building its NoteSnapshot at lines 345-352, without revalidating the read frontmatter against batchGuard before resolveCityLocation/fetchWeather/fetchAirQuality. Additionally, for requires-lookup cities, after awaiting resolveCityLocation() (geocodeCity + cacheLocation) at line 356, fillNote() proceeds to fetchWeather() (line 403) and fetchAirQuality() (line 428) without calling batchGuard.validatePreRequest() again, so mid-geocode note/settings drift triggers unplanned weather/air-quality network requests before finally failing at line 607/642.",
    "repro": "1) QA-M3: getFileCache returns preview-matching {日期:'2024-01-05',地点:'上海'} for validation reads 1-3, then returns drifted {日期:'2024-01-06',地点:'上海'} on fillNote line 277. 2) PROBE-G2: Note with uncached '杭州' is edited to {天气:'手写晴'} while geocodeCity('杭州') await is suspended.",
    "actual": "QA-M3 fires 2 unplanned Open-Meteo requests (forecast + air-quality for 2024-01-06) before failing with conflict=1, committed=0. PROBE-G2 fires 1 weather + 1 air-quality request after the edit during geocodeCity before failing with conflict=1, committed=0.",
    "expected": "Zero unplanned network requests: fillNote() with batchGuard must validate the exact frontmatter object it reads (or bind snapshot directly to the validated preview precondition) before any network call, and must re-run batchGuard.validatePreRequest() after resolveCityLocation() before dispatching fetchWeather/fetchAirQuality.",
    "evidence": "/tmp/diary-p53-qa-evidence/independent/p53-independent-qa.txt"
  },
  {
    "id": "P53-B2",
    "severity": "medium",
    "owning_paths": [
      "src/core/batchPlanner.ts"
    ],
    "rootcause": "validateBatchCityResolution() (src/core/batchPlanner.ts:1020-1039) checks alias/identity/timezone mismatch when precondition.cityStatus === 'cached', but for 'requires-lookup' it neither verifies alias === precondition.locationName nor checks whether batchResolvedCities.get(alias) already holds a different cityIdentityKey before unconditionally overwriting batchResolvedCities.set(alias, resolvedKey).",
    "repro": "PROBE-G3: Call validateBatchCityResolution(pre, '杭州', rec1, map) then validateBatchCityResolution(pre, '杭州', rec2, map) where rec1.providerId=1 and rec2.providerId=2.",
    "actual": "Second call returns null and silently overwrites map.get('杭州') with rec2's identity key.",
    "expected": "Reject with a non-null conflict error whenever alias !== precondition.locationName or batchResolvedCities already maps alias to a different cityIdentityKey.",
    "evidence": "/tmp/diary-p53-qa-evidence/independent/p53-guard-probes.txt"
  }
]
Minorfindingsincluded:
[
  {
    "id": "P53-NB1",
    "severity": "low",
    "path": "src/core/boundedSnapshot.ts",
    "summary": "createBoundedValueSnapshot calls Object.keys(obj).sort() (line 252) before checking depth >= maxDepth / nodesVisited + keys.length > maxNodes, and calls JSON.stringify(value) (line 179) / JSON.stringify(frame.key) (line 140) before checking charCount + length + 2 > maxChars. In QA-R2 stress, 200k keys (42.64ms) and 20M-char strings (30.53ms) fail closed cleanly, but checking budgets prior to sort/stringify avoids unnecessary CPU/heap work on extreme inputs."
  },
  {
    "id": "P53-NB2",
    "severity": "low",
    "path": "src/core/boundedSnapshot.ts",
    "summary": "createBoundedFrontmatterSnapshot calls isPlainObject(frontmatter) at line 313 outside try/catch, so an adversarial root Proxy whose getPrototypeOf trap throws escapes uncaught (observed in QA-R2: proxyUncaught=Error: proxy proto boom). Nested Proxies inside frontmatter are already caught by line 298, and Obsidian metadataCache returns parsed YAML objects, so production risk is low."
  },
  {
    "id": "P53-NB3",
    "severity": "trivial",
    "path": "test/main-batch.test.ts",
    "summary": "git diff --check exits 2 due to a trailing blank line at EOF in test/main-batch.test.ts:666 (0 whitespace errors in src/ or docs/)."
  }
]

B1 mustvalidate EXACTfrontmatterread intoNoteSnapshot BEFOREfirstrequest, notre-read-differentobjectasproof. Re-check plan after EACHawait preceding outbounddispatch (especially geocode/cacheLocation andhash) andbeforeweather/AQIrequests independently; ifweather response awaitallowsusereditthenAQIwouldbeunplanned, rejectbeforeAQI too. Existingnonbatchbehavior/cancellation/commitguards remain. Zero furtherunplannedrequests orblindfallbackwrites onceplanstale; validatebeforeautomaticcachewrite whenpossible so staleplan cannot mutatecache asunexaminedsideeffect. Readexactsourceinterfaces, avoidtreatingcancelledguardnull asvalidwhen tokenaborted. Allcallbackpreviewguards andperfilelocks remain.
B2 rejectalias!=plannedlocationName forALLcitystatuses; requireslookup firstresolution recordsstable identity, subsequentdifferentidentity ORtimezone mustconflict withoutoverwritingestablishedbatchmap. Samealias/samefullidentity idempotent; distinctaliasesindependent. Preserveknowncachedidentity/timezoneguards; no geocodinginpreview oradoptingfirstambiguouscandidate. Useconsistentfullidentitycomparison/mapsemantics andtests, not rawcoords/logs.
NB1 check cheaprawstring/keylength andnode/depthbudgets BEFOREpotentiallyhugeJSONencoding/sorting/frameexpansion; normalcanonicalform bit-compatible. Wideobject enumeration/sortmustnotdounboundedunnecessarywork beforeknownoverbudget; allowboundedprefixenumerationwhenrejecting. Rejectunsupported/too-large withclearstatus ratherthancoercion/sentinelcollision. NB2 coverrootgetPrototypeOf/accessor/Proxy trapsentirely; no uncaughtmetadatahandler/planner exceptions. NB3 removeextraEOFblankline main-batch.test.ts. Clarifycharacter/codeunitbudgetvsbytecounts indoccommentsifneeded; resourceJSON 'bytes' mustuseactualUTF8measurementintests(orlabelascharacters), notpretendJSONstring.lengthisUTF8bytes. No Node runtimeAPIimports (Buffer devtestsONLY).
Alloriginal387tests plusnew regressions/default+TZAmerica/Los_Angeles/typecheck/npmci/build. Prior G4/P5.1/P5.2independentregressions +currentnewmatrix/guardprobes/resources mustpass, adaptcandidateimportsONLY; preserveknownapprovedfixtureproof. Independently-authoredresource suite latest2048BthresholdwasfixedbyREVIEWERbeforequota androotranit2/2PASSin2TZ: useCURRENTsource, do not resurrectoldarbitrary1500threshold or weakennew2048compactnessassertions. Verify1000actualwritablefiles atpool1/pool2,cancel10/990unstarted,fullplanrows sizeandrealmetrics, no maskingnewM3/G2/G3failures withresourcepasses.
Save tests-before.txt,actualpertestbefore/afterlogs,npmci/typecheck/tests/tests-la/build,main.js.sha256,resource-evidence.json,report.md/result.json withcandidateSHA/changedpaths/per-findingresolvedorunresolved/limits/rollback. Do notselfPASS; authorCANDIDATE_READY|FAILED|BLOCKED. Commitallowlistedfilescleanly thenSTOP/noamendafterdelivery. RootfreshindependentQA; oneadditionalautomaticreworkround remainsafterthisifneeded.

# P6.1 attempt2 / targeted rework1 of max2 / Worker
Base d1c38e2c1236219a85ca0ca52355fee39defedcb; isolated /tmp/diary-p61-r1 branch audit/p6-1-r1; evidence /tmp/diary-p61-r1-evidence. Original task/safety /tmp/diary-p61-contract.md retained. Read actual formal FAIL /tmp/diary-p61-qa-evidence/{verdict.json,report.md}, official captures/sources there and code cited in findings. G5 prerequisitePASS. Root ownsSTATE/integration/dispatch. No realVault, livegeocode/weather/AQIAPI, push/publish/tag, source/test/dependency/workflow/schema changes, license/author/version/minversion/platform/productmonetization decisions, account/model override, selfdispatch. Python ONLYuv. Official read-only source retrieval allowed when needed; verify primary legal/standard text, avoid legal determinations from metadata.

Allowed paths ONLY README.md, PRD.md, docs/attribution.md, docs/maintainer-decisions.md, docs/privacy.md, docs/release-checklist.md, docs/python-maintenance.md (last onlyif necessary consistency). No manifest/package/versions/LICENSE changes: truthful description sync can be classified ordinary follow-up metadata cleanup under later whitelist, NOT human approval. Do not change existing0.1.0/min1.5.0 values or reinterpret themasnewdecision. Complete all doc corrections beforehuman decisions; leave precise LICENSE+author input pending. No source semantic changes.

Six independently confirmed blockers (full detail in review):
B1 attribution: correct overrestricted serverAGPL scope incl relevant modifiedserver remoteinteraction obligations using officialsource; distinguish serverlicense/API datalicense/clientlicense. Do not author sweeping legal opinion; note projectoperational requirement forrecordedmaintainerlicense selection distinct from legal effect of historicalMIT metadata.
B2 neutral accurate copyleft terminology, remove pejorative phrase and unsupported categorical metadatalegalvalidity claim; explain operationalgate and exact genuine inputs.
B3 remove invented perpetualmanualonlypublishban; userpipeline stopREADY_FOR_RELEASE, postREADYpublishingrequiresnewexplicitauthorization (manual orauthorizedautomation). Don'tmake finalpublishauthorization preREADY blocker. Required platformsignoffs remain; desktoptest neverreplacedbyisDesktopOnlyflag, changingmobile scope requiresmaintainerdecision. Do not turn ordinaryfactualdescription sync or disclosureofexistingAPIterms into mandatorypolicychoice; preservingexistingversion/minversion no newchoice, actualversionbumprequiresmaintainer. Preserve genuineLICENSE/author gates; don't fabricate choices torequest. Clearly separateCURRENT P61requiredacceptance, futureP62/G6CI, G7device gates, postREADYpublishstep.
B4 privacy: accurate cityalias/name in Notices/logs, unexpectedtoErrorMessage boundary, distinguish sanitizedOpenMeteoError from arbitraryunexpectederror content; don't falselyguarantee exclusion if codecannot. Exact useralias vs IANAtimezone disclosure, no directplugin vaultbodyread but ObsidianprocessFrontMatter internallyreads/reserializes file. Do not change code. Sourceverify all logclaims, no rawrealdata evidence.
B5 exactPRDweatherparamsincltemperature_unit=celsius andAQIhourlyparams. B6 correctdayevaluationconcentration rounding scopeinclO3dailymax8h; don'tclaimall exceedancescap: HJ6332012 O3-8h>800 treatedmissing/fallbackO3-1h,1habove1200cap500 peracceptedsourcefixtures. No recalculation/newstandards choices. MinorPRDheading numberingcleanupallowed. PROVENANCE_WRITER_VERSION0.1.0 only futurebump note, no bump now.

Firstrecord precise failing claim/source/policy comparisons against base in /tmp/diary-p61-r1-evidence/before.md, then after.md with eachissuebefore/after +fileline+source reference. No mirroringprosetestsneeded. CorrectALLcrossdococcurrences, don'tonlypatchonequotedline. Readwhole finaldocs for coherence/defaultnames/status. For legal/standardsclaims rely originalprimarysources andacceptedalgorithm; recordsource support andscope, noinventedquote/term. Keep terminology simple, concise docs, no unnecessaryapproval forms. Exact review findings follow forreference:
[
  {
    "id": "P61-QA-B1",
    "severity": "medium",
    "owned_paths": [
      "docs/attribution.md"
    ],
    "location": "docs/attribution.md:8-9",
    "repro_and_evidence": "Compare docs/attribution.md:8 ('Open-Meteo 服务端源码许可（AGPLv3+）：仅约束 Open-Meteo 服务端软件本身的源码分发与自托管') with GNU AGPLv3 Section 13 network-interaction scope and Open-Meteo Licence page (/tmp/diary-p61-qa-evidence/sources/openmeteo_licence.txt:136-141).",
    "actual": "Restricts AGPLv3+ server license scope solely to source distribution and self-hosting ('仅约束...源码分发与自托管'). Also line 9 ('不构成维护者正式授权') can be clearer that it is a project governance gate.",
    "expected": "State accurately that AGPLv3+ governs Open-Meteo's server software (including modifications, distribution, and remote network interaction with modified server software under AGPLv3+ terms) and is independent of the CC BY 4.0 API data license and this plugin's client source license. Clarify line 9 as a project release-governance constraint rather than a legal validity determination."
  },
  {
    "id": "P61-QA-B2",
    "severity": "medium",
    "owned_paths": [
      "docs/maintainer-decisions.md"
    ],
    "location": "docs/maintainer-decisions.md:6,12",
    "repro_and_evidence": "Read docs/maintainer-decisions.md:12 Option C ('强传染性开源许可') and line 6 ('历史元数据不等于维护者授权').",
    "actual": "Uses pejorative legal shorthand '强传染性开源许可' for GPL-3.0 / AGPL-3.0, and line 6 lacks explicit framing that declining to treat historical package.json MIT as approval is a project operational constraint.",
    "expected": "Replace '强传染性开源许可' with neutral accurate copyleft terminology (e.g. '著佐权（Copyleft / 互惠型）开源许可：要求衍生作品——AGPL 亦涵盖经由网络向用户提供修改版交互服务——按相同许可提供源码'). Clarify line 6 that treating historical package.json MIT as unapproved is our project operational governance gate, not a legal determination on copyright/license effect."
  },
  {
    "id": "P61-QA-B3",
    "severity": "high",
    "owned_paths": [
      "docs/maintainer-decisions.md",
      "docs/release-checklist.md"
    ],
    "location": "docs/maintainer-decisions.md:14-16; docs/release-checklist.md:29,49,51-55",
    "repro_and_evidence": "Compare against docs/audit/orchestration/ORCHESTRATOR.md:6,16, AGENTS-remediation.md:13, and TASKS.md Phase 6-7.",
    "actual": "(1) docs/release-checklist.md:55 invents an unapproved permanent ban/human-only constraint ('仅维护者本人手动操作，禁止任何自动化工具代为推送或发布'). (2) D-P6-5 and release-checklist.md:55 mix post-READY tag/GitHub Release/submit approval into pre-READY blockers. (3) D-P6-3 ('3. 是否批准同步更新 manifest.json 与 package.json 的 description') and release-checklist.md:29 treat ordinary factual description sync (HJ 633-2012 -> HJ 633-2026 / HJ 633-2012) as a mandatory human policy gate, and D-P6-4 frames factual API-terms disclosure as choosing a product monetization strategy. (4) release-checklist.md:53-54 ('（或调整 isDesktopOnly）') does not clearly state desktop sign-off is never replaced by flipping isDesktopOnly:true and dropping mobile is only if maintainer explicitly chooses not to pursue mobile sign-off.",
    "expected": "(1) State that automated tools must not automatically tag/push/publish without explicit maintainer authorization, while the maintainer may later choose manual release or explicitly authorize automation (no permanent ban). (2) Clearly separate READY_FOR_RELEASE (G7) from post-READY release/tag/submit authorization. (3) Separate genuine mandatory human choices (root LICENSE/SPDX/copyright holder, manifest/package author, target release version/minAppVersion if changing from 0.1.0/1.5.0, platform device sign-offs or explicit isDesktopOnly scope choice) from routine factual cleanups (description sync deferred only by P6.1 allowed_paths; factual disclosure of Open-Meteo's existing free non-commercial terms). (4) Explicitly note desktop testing remains mandatory for desktop release regardless of isDesktopOnly."
  },
  {
    "id": "P61-QA-B4",
    "severity": "medium",
    "owned_paths": [
      "docs/privacy.md"
    ],
    "location": "docs/privacy.md:9,18-20,74",
    "repro_and_evidence": "Verify against src/core/noteProcessor.ts:431, src/core/provenanceActions.ts:326, src/main.ts:722,725,795,805,1230,1234,1254,1258, src/core/batchRunner.ts:330,342, and src/api/openMeteo.ts:538,608.",
    "actual": "(1) Line 74 claims Notice and console.warn/console.error '仅记录笔记路径（file.path）、字段名、脱敏后的错误类别或跳过原因', omitting that city aliases/names (locationName/alias) ARE included in skip/refusal notices and quiet console.warn logs (e.g. '已跳过城市「...」', '地点「...」不在城市缓存中'), and unexpected non-OpenMeteo errors log/display toErrorMessage(error). (2) Lines 18-20 state forecast/archive/air-quality do not send city name text without noting they DO send the resolved IANA timezone identifier (e.g. Asia/Shanghai), which can incidentally reflect region/city. (3) Line 9 states the plugin never calls vault.read/cachedRead without noting that app.fileManager.processFrontMatter delegates disk file read/re-serialization to Obsidian internally.",
    "expected": "Update docs/privacy.md:74 to accurately state Notice and console logs include file.path, field names, city alias/name on city-skip/refusal notices, and sanitized OpenMeteoError messages (or toErrorMessage on unexpected errors), while excluding coordinates, full request URLs, upstream error bodies, and note body content. Clarify in 2.x that forecast/archive/air-quality omit user city aliases but send the IANA timezone ID, and clarify in 1/4.3 that plugin code never reads/uploads note bodies while Obsidian's processFrontMatter internally serializes the note file on write."
  },
  {
    "id": "P61-QA-B5",
    "severity": "medium",
    "owned_paths": [
      "PRD.md"
    ],
    "location": "PRD.md:32,40",
    "repro_and_evidence": "Compare PRD.md:32 against src/api/openMeteo.ts:533-541 and PRD.md:40 against src/api/openMeteo.ts:604-611.",
    "actual": "PRD.md:32 lists weather query parameters as latitude, longitude, daily=weather_code,temperature_2m_max,temperature_2m_min, timezone, start_date, end_date, omitting temperature_unit=celsius actually sent in src/api/openMeteo.ts:537.",
    "expected": "Add temperature_unit=celsius to PRD.md:32 (and list exact parameter names latitude, longitude, hourly=..., timezone, start_date, end_date in PRD.md:40 for consistency with docs/privacy.md)."
  },
  {
    "id": "P61-QA-B6",
    "severity": "medium",
    "owned_paths": [
      "README.md",
      "PRD.md"
    ],
    "location": "README.md:146,161; PRD.md:50",
    "repro_and_evidence": "Compare against src/core/aqi.ts:497,511-523 and test/aqi-standards.test.ts:643-650.",
    "actual": "(1) README.md:146 says '日均值按 GB/T 8170 四舍六入五成双修约一次：CO 保留 1 位小数，其余保留整数', whereas src/core/aqi.ts:497 also rounds O3 daily max 8-hour concentration (not a 24h mean) via roundHalfEven(max8h, 0). (2) README.md:161 and PRD.md:50 state unconditionally '超过最高断点时取最高档位上限', omitting the implemented HJ 633-2012 rule (src/core/aqi.ts:511-523) where O3-8h > 800 µg/m³ is NOT capped at IAQI 300 and instead marks O3-8h missing to fall back to O3-1h.",
    "expected": "Use '日评价浓度（含 24 小时均值与 O3 日最大 8 小时浓度）' in README.md:146, and note in README.md:161 and PRD.md:50 that under HJ 633-2012, O3 8-hour concentrations > 800 µg/m³ are not capped at IAQI 300 and instead fall back to O3-1h (capped at IAQI 500 above 1200)."
  }
]

Validation npmci/typecheck/full393tests/build +main.jshash16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6; internalMarkdownlinks/sensitivepathscan/diffcheck originalphasebase8f605972b7aabbf3248f048a2eb8987deb8ced94; source/runtime/tests/manifests unchanged proof. Do not run testagain merelysameSHAcost ifalreadyvalid but finalchangedcandidate musthavecontractchecks. Logs actualcommands/exits. Metadata decisions remain blocked; no humanchoice invented in result. Return result.json/report.md taskP6.1attempt2/rework_round1/base/candidate/changedpaths/actualchecks/perissue closure/precisehumanacceptancegaps. CANDIDATE_READY is reviewable candidate, NOT formalPASS; separate technicalstatus. CommitONLYisolatedbranch, freezeafterreceipt, no destructive rollback. Stop after delivery; root commissionsfreshindependentQA, max2reworks.

# G6 actual remote CI gate — reviewed proposal, NOT EXECUTED

Independent gate reviewedSHA5d459ef31a10af62d3ec6f19d3823dc2911dc17b, treeabee9256c8a22b6e9ebc09820b1bba5cac38125d. TechnicalPASS, **overallBLOCKED** solelyG6-RCI-1actualremoteCI absent. AlloriginalPhase6localchecks passed:393TS+15toolingNode22/26/bothTZ,cleanexactSHAarchive+assets,onlineaudit0,privacy/license/metadata/workflows/officialpins.

Remoteorigin git@github.com:SyuanVenn/obsidian-diary-weather-china-aqi.git currentlyonlymain0721ae9 withoutworkflows. No candidateupload/runs exist. User nopush/workflow_dispatch rule prevents autonomousremoteverification. OriginalTASKSPhase6acceptance: “CI 真正运行并通过”; QUEUE G6: “实际 CI 状态；不能执行则 BLOCKED”. G7dependency notmet.

Proposed explicitlybounded action ifuserapproves:

1. Push ONLY reviewedcommit5d459ef31a10af62d3ec6f19d3823dc2911dc17b to NEW refs/heads/audit/g6-ci-candidate (no force; no mainupdate). This uploads the full reviewed trackedtree/history, including existing auditdocumentation/evidence. Knowncredential/privatekeypatternread-onlyscan saved separately; no matchedsecretvalues printed.
2. Create a DRAFT pull request audit/g6-ci-candidate -> main solelyto trigger pull_request CI. No merge. IfauthenticatedAPItoolingnotavailable, requestlocalGitHublogin orprovidepreparedPRURL; never extracttokens/browsercredentials.
3. ReadactualCIrunURL/headSHA/tree/conclusion/logs/artifactchecksums. PRmerge-refsource mustbetiedtocandidate usingactualtreeequality (remote mainancestorand syntheticmergeequal alreadyproved). RepeatindependentG6onactualevidence, don'tacceptlocalasremote.
4. Manualnonpublishingrelease-build/Sigstore onlyifworkflow_dispatchavailable withoutdefaultbranchchanges; otherwise recordNOTEXECUTEDandreportconcretepath, noautomaticmainmerge/defaultbranchchange. Originalhardrequirement isactualCI+traceableartifacts; optionalSigstoreclaim mustnotbe fabricatedorbecomeunapprovedextraoriginalgate.

Exactcandidatepushcommand (NOTEXECUTED):

    git push origin 5d459ef31a10af62d3ec6f19d3823dc2911dc17b:refs/heads/audit/g6-ci-candidate

PRtitle: ci: validate reviewed Phase 6 candidate
PRbody: Reviewed candidate5d459ef; requestCIverification only. Do not merge, tag orpublish. Local393TS+15toolingNode22/26/cleanbuild/audit0 passed; remoteCI pending. main.jsSHA25616cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6.

No changes touserdirtymain checkout orrealVault. No forcepush/tag/GitHubRelease/communitysubmission/publicationauthorized. Finalpipeline stopREADY_FOR_RELEASE. G7devicegatesremain.

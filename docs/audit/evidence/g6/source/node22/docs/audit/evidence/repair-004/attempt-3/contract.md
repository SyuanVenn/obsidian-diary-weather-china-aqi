# REPAIR-004 attempt3 · 第二次且最后一次自动返工
Worker，基线4025c842ad736e3014aeb3598cea9c2e0debe75c，分支audit/repair-004-attempt-3，worktree/tmp/diary-repair004-w3。只修/tmp/diary-repair004-qa2-evidence/verdict.json QA2-R4-1；读原合同与probe-src/probe2-template.ts。其余已有184项与同轮顺序修复必须保留。
缺陷：saveSettings/saveCityChoice有pending rollback时先await屏障才settingsVersion++；回滚disk慢时，用户已改设置且调用保存，但cached-city fillNote不走settings队列，version仍旧，故以旧城市/天气写笔记且success。原9260790在同样条件下同步递增version，fill正确conflict。
最小修复：在调用保存/选择时同步使旧任务失效，等待屏障之后才创建和入队数据快照；不要因有等待而延迟版本递增。保持无屏障场景以及save→rollback同轮顺序，保留并发/失败行为。必要时同样核对回滚自身在修改live缓存前的版本失效时机，但不发散接口或产品政策。
先新增真实assert失败回归，覆盖slow rollback期间saveSettings改defaultCity与saveCityChoice两种情况：defer天气，调用保存后立即version变化，release天气但仍hold disk，笔记不得写旧地点或天气，应conflict；geocoding既有保护、反向顺序、回滚失败重试、184项均不回退。记录before；不能仅打印FAIL却node测试返回0。
允许 src/main.ts 保存/队列/回滚的最小接线，test/settings-rollback-race.test.ts，必要新增 test/settings-version-race.test.ts 与最小测试harness适配；不得改noteProcessor绕过保护、API、AQI、模板、格式/默认值、持久策略、调度状态或集成分支。不操作真实Vault/实时API/push/release。Python仅uv。
产出/tmp/diary-repair004-w3-evidence/{tests-before.txt,npm-ci.txt,typecheck.txt,tests.txt,build.txt,main.js.sha256,report.md,result.json}，npm ci/typecheck/test/build真实退出码。只提交允许路径候选，result task_id/attempt3/base_sha/candidate_sha/status CANDIDATE_READY|FAILED|BLOCKED/changed_files/checks/findings/decisions_required。作者不判最终PASS。完成停止。

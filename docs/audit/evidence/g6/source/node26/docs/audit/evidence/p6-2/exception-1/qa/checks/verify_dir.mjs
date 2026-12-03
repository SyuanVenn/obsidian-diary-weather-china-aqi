import { verifyReleaseDir } from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";
const dir = process.argv[2];
const res = verifyReleaseDir(dir);
console.log(JSON.stringify(res, null, 2));
process.exitCode = res.ok ? 0 : 1;

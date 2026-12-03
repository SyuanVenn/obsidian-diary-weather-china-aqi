import { verifyReleaseDir } from "/tmp/diary-p62-exception-1/scripts/verify-release.mjs";
const res = verifyReleaseDir(process.argv[2]);
console.log(JSON.stringify(res, null, 2));
process.exitCode = res.ok ? 0 : 1;

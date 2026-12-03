#!/bin/bash
set -u
export PATH=/tmp/diary-g6-evidence/toolchain/node-v22.23.5-linux-x64/bin:$PATH
cd /tmp/diary-g7-qa
echo "node=$(node -v) npm=$(npm -v)" > /tmp/diary-g7-evidence/logs/versions.txt
npm run typecheck > /tmp/diary-g7-evidence/logs/typecheck.txt 2>&1; echo "typecheck exit=$?" >> /tmp/diary-g7-evidence/logs/exits.txt
npm test > /tmp/diary-g7-evidence/logs/test-default.txt 2>&1; echo "test-default exit=$?" >> /tmp/diary-g7-evidence/logs/exits.txt
TZ=America/Los_Angeles npm test > /tmp/diary-g7-evidence/logs/test-la.txt 2>&1; echo "test-la exit=$?" >> /tmp/diary-g7-evidence/logs/exits.txt
npm run build > /tmp/diary-g7-evidence/logs/build.txt 2>&1; echo "build exit=$?" >> /tmp/diary-g7-evidence/logs/exits.txt
npm run verify:release > /tmp/diary-g7-evidence/logs/verify-release.txt 2>&1; echo "verify-release exit=$?" >> /tmp/diary-g7-evidence/logs/exits.txt
node scripts/build-release.mjs --out-dir release > /tmp/diary-g7-evidence/logs/build-release.txt 2>&1; echo "build-release exit=$?" >> /tmp/diary-g7-evidence/logs/exits.txt
sha256sum main.js release/main.js > /tmp/diary-g7-evidence/logs/mainjs-sha.txt 2>&1
echo DONE

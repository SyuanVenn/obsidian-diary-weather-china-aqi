import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const [dir, expectedHash] = process.argv.slice(2);
if (!dir) throw new Error('Evidence directory required');
const cwd = '/tmp/diary-g02.Was4HG/integration';
mkdirSync(dir, { recursive: true });
const checks = [];
for (const [name, args] of [['npm-ci',['ci']],['typecheck',['run','typecheck']],['tests',['test']],['build',['run','build']]]) {
  const r = spawnSync('npm',args,{cwd,encoding:'utf8'});
  writeFileSync(`${dir}/${name}.txt`,(r.stdout??'')+(r.stderr??''));
  checks.push({command:`npm ${args.join(' ')}`,exit_code:r.status,evidence:`${dir}/${name}.txt`});
  writeFileSync(`${dir}/checks.json`,JSON.stringify(checks,null,2)+'\n');
  console.log(`${name}: ${r.status}`);
  if(r.status!==0) process.exit(1);
}
const hash=createHash('sha256').update(readFileSync(`${cwd}/main.js`)).digest('hex');
writeFileSync(`${dir}/main.js.sha256`,`${hash}  main.js\n`);
console.log(`main.js SHA256 ${hash}`);
if(expectedHash && hash!==expectedHash) throw new Error('Artifact differs from reviewed candidate');

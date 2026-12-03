import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = '/tmp/diary-g02.Was4HG/integration';
const [command, ...args] = process.argv.slice(2);
function run(cmd, argv, cwd = root) {
  const result = spawnSync(cmd, argv, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || String(result.error));
  return result.stdout;
}
function archive(source, relativeDestination) {
  const base = path.join(root, 'docs/audit/evidence');
  const target = path.resolve(base, relativeDestination);
  if (!target.startsWith(base + path.sep)) throw new Error('Destination outside audit evidence');
  const omit = new Set(['node_modules', '.git', '.test-dist', 'dist', 'roots', 'probe-dist', 'baseline-root', 'candidate-root', 'baseline-src']);
  const visit = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const file of fs.readdirSync(src, { withFileTypes: true })) {
      if (omit.has(file.name) || file.isSymbolicLink()) continue;
      const from = path.join(src, file.name), to = path.join(dst, file.name);
      if (file.isDirectory()) visit(from, to);
      else if (/\.(txt|json|md|ts|mjs|py|diff|sha256|exit|second)$/.test(file.name)) fs.copyFileSync(from, to);
    }
  };
  visit(source, target);
  return target;
}
if (command === 'status') {
  const agents = JSON.parse(run('claude', ['agents', '--json']));
  console.log(JSON.stringify(agents.filter(a => a.status === 'busy').map(a => ({ id: a.id, name: a.name, state: a.state, cwd: a.cwd })), null, 2));
} else if (command === 'archive') {
  console.log(archive(args[0], args[1]));
} else if (command === 'launch') {
  const [cwd, contractFile, evidenceDir, role = 'worker', maxTurns = '180'] = args;
  fs.mkdirSync(evidenceDir, { recursive: true });
  const tools = role === 'reviewer' ? 'Read,Glob,Grep,Bash,Write' : 'Read,Glob,Grep,Bash,Write,Edit';
  const launchStartedAt = Date.now();
  const receipt = run('claude', ['--bg', fs.readFileSync(contractFile, 'utf8'), '--allowedTools', tools, '--max-turns', maxTurns], cwd);
  fs.writeFileSync(path.join(evidenceDir, 'launch.txt'), receipt);
  const sessionId = receipt.match(/backgrounded\s+·\s+([a-f0-9]+)/)?.[1];
  if (sessionId && fs.existsSync('/tmp/diary-agy-supervisor')) {
    const configFile = '/tmp/diary-agy-supervisor/returns-config.json';
    fs.writeFileSync(configFile + '.tmp', JSON.stringify({watchId:sessionId,sessionId,cwd,evidenceDir,role,createdAt:launchStartedAt},null,2)+'\n');
    fs.renameSync(configFile + '.tmp', configFile);
  }
  console.log(receipt);
} else if (command === 'patch-task') {
  const [taskId, patchFile] = args;
  const file = path.join(root, 'docs/audit/orchestration/STATE.json');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!state.tasks[taskId]) throw new Error('Unknown task');
  Object.assign(state.tasks[taskId], JSON.parse(fs.readFileSync(patchFile, 'utf8')));
  fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(file + '.tmp', file);
  console.log(JSON.stringify(state.tasks[taskId], null, 2));
} else {
  throw new Error('Use status, archive, launch, or patch-task');
}

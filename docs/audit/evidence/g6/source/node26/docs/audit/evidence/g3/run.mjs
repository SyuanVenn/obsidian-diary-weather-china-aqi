import { readFileSync, openSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const dir = '/tmp/diary-g3-resume-evidence';
const prompt = readFileSync(`${dir}/contract.md`, 'utf8');
const log = openSync(`${dir}/qa.log`, 'a');
const child = spawn('/home/primeverose/.local/bin/claude', ['-p', prompt, '--allowedTools', 'Read,Glob,Grep,Bash,Write', '--max-turns', '150', '--output-format', 'stream-json', '--verbose'], { cwd: '/tmp/diary-g02.Was4HG/integration', stdio: ['ignore', log, log] });
writeFileSync(`${dir}/process.json`, JSON.stringify({ pid: child.pid, startedAt: new Date().toISOString(), task: 'P3.3 integration verification / G3' }, null, 2));
console.log(`Claude Code PID ${child.pid}; logs: ${dir}/qa.log`);
child.on('exit', (code, signal) => { writeFileSync(`${dir}/exit.json`, JSON.stringify({ code, signal, finishedAt: new Date().toISOString() }, null, 2)); console.log(`Claude Code exit=${code} signal=${signal}`); });

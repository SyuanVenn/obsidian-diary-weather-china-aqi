import fs from 'node:fs';
import path from 'node:path';
const [pidText, dir, role = 'reviewer', taskId = 'P4.3'] = process.argv.slice(2);
const pid = Number(pidText);
if (!Number.isInteger(pid) || pid <= 0 || !path.isAbsolute(dir)) throw Error('Expected PID and absolute evidence directory');
const receipt = path.join(dir, role === 'worker' ? 'result.json' : 'verdict.json');
function alive() {
 try {
  const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
  if (/\) Z /.test(stat)) return false;
  const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
  return cmd.includes('agy');
 } catch { return false; }
}
function tick() {
 if (fs.existsSync(receipt)) return;
 if (alive()) { setTimeout(tick, 10000); return; }
 const alert = {type:'supervisor_failure_receipt',role:'process-supervisor',status:'FAILED',verdict:null,task_id:taskId,provider:'agy',pid,observed_at:new Date().toISOString(),reason:'AGY process exited without an independent QA verdict',checks:[],notice:'Operational alert only; NOT a reviewer verdict and never evidence of task PASS. Root must reconcile process logs.'};
 try { fs.writeFileSync(receipt, JSON.stringify(alert,null,2)+'\n', {flag:'wx'}); } catch(e) { if(e.code!=='EEXIST') throw e; }
 fs.writeFileSync(path.join(dir,'process-exit.json'),JSON.stringify(alert,null,2)+'\n');
}
tick();

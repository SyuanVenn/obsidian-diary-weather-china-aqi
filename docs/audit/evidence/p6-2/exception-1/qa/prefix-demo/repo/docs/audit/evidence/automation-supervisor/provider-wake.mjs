import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeJsonAtomic, defaultRunQueueCommand, evaluateIntegrationState} from './monitor.mjs';
export function decide(plan, root, state, now, returnsState) {
 if(['QUEUED','UNCERTAIN','STOPPED','FAILED'].includes(state.status))return 'STOP';
 if(evaluateIntegrationState(root).shouldStop || returnsState?.daemon?.stopReason==='root_turn_aborted_interrupted')return 'CANCEL';
 const task=root.tasks?.[plan.taskId];
 if(!task || task.resume_plan_id!==plan.id || task.status!=='PENDING' || task.wait_reason?.code!=='AGY_QUOTA')return 'CANCEL';
 if(now < plan.resumeAtMs || now < (state.retryAtMs||0))return 'WAIT';
 return 'WAKE';
}
export async function tick(plan, deps) {
 const s=deps.readState(), now=deps.now();
 if(s.status==='ENQUEUING'){s.status='UNCERTAIN';s.reason='Restart after uncertain enqueue; no duplicate message';deps.persist(s);return 'STOP';}
 const action=decide(plan,deps.readRoot(),s,now,deps.readReturns());
 if(action==='STOP')return 'STOP';
 if(action==='CANCEL'){s.status='STOPPED';s.reason='Task resumed/replaced, manual interrupt, release or human gate';deps.persist(s);return 'STOP';}
 if(action==='WAIT')return 'WAIT';
 s.status='ENQUEUING';s.attempts=(s.attempts||0)+1;s.attemptedAt=new Date(now).toISOString();deps.persist(s);
 let r;try{r=await deps.queue(plan);}catch(e){r={exitCode:1,stdout:'',stderr:'',error:String(e)};}
 const output=(r.stdout||'')+'\n'+(r.stderr||'');
 s.command={exit_code:r.exitCode,stdout:(r.stdout||'').slice(0,800),stderr:(r.stderr||'').slice(0,800),error:r.error||null};
 if(r.exitCode===0&&!r.error){s.status='QUEUED';deps.persist(s);return 'STOP';}
 if(/\bqueued\b|\benqueued\b/i.test(output)){s.status='UNCERTAIN';deps.persist(s);return 'STOP';}
 if(s.attempts>=3){s.status='FAILED';deps.persist(s);return 'STOP';}
 s.status='RETRY';s.retryAtMs=now+[30000,90000][s.attempts-1];deps.persist(s);return 'WAIT';
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const planPath=process.argv[2],plan=JSON.parse(fs.readFileSync(planPath,'utf8'));
 const read=(p)=>JSON.parse(fs.readFileSync(p,'utf8'));
 if(!fs.existsSync(plan.statePath))writeJsonAtomic(plan.statePath,{status:'PENDING',planId:plan.id});
 fs.writeFileSync(plan.pidPath,String(process.pid)+'\n');
 const deps={readState:()=>read(plan.statePath),readRoot:()=>read(plan.integrationStatePath),readReturns:()=>read(plan.returnsStatePath),now:()=>Date.now(),persist:s=>writeJsonAtomic(plan.statePath,s),queue:p=>defaultRunQueueCommand(p.codexCommand,['queue','--thread',p.threadId,'--message',p.message,'--resume'],60000)};
 const loop=async()=>{try{if(await tick(plan,deps)==='STOP')return;}catch(e){fs.appendFileSync(plan.logPath,new Date().toISOString()+' '+e.message+'\n');}setTimeout(loop,45000);};
 await loop();
}

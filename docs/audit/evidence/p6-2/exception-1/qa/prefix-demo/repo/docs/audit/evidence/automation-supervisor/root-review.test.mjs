import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SupervisorMonitor } from './monitor.mjs';

test('terminal task_complete after quota error must keep the reset wake armed', async t => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'diary-supervisor-root-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const config={threadId:'01a234b4-cb09-7460-abaa-0b4e059389d8',jsonlPath:path.join(dir,'session.jsonl'),statePath:path.join(dir,'state.json'),eventsPath:path.join(dir,'events.jsonl'),integrationStatePath:path.join(dir,'STATE.json'),resetBufferSec:60,continueMessage:'Continue',codexCommand:'codex'};
 fs.writeFileSync(config.integrationStatePath,JSON.stringify({release_status:'NOT_READY',tasks:{'P4.2':{status:'REWORK'}}}));
 const reset=1796204775;let now=reset-100,calls=0;
 const event=payload=>JSON.stringify({timestamp:new Date(now*1000).toISOString(),type:'event_msg',payload})+'\n';
 fs.writeFileSync(config.jsonlPath,event({type:'token_count',rate_limits:{primary:{used_percent:99,window_minutes:300,resets_at:reset}}})+event({type:'error',codex_error_info:'usage_limit_reached',message:"You've hit your usage limit"})+event({type:'task_complete'}));
 const monitor=new SupervisorMonitor(config,{nowMs:()=>now*1000,runQueueCommand:async()=>{calls++;return {exitCode:0,stdout:'queued',stderr:'',error:null}}});
 await monitor.tick();
 assert.ok(monitor.state.activeArm,'terminal event is not evidence that quota recovered');
 now=reset+61;await monitor.tick();assert.equal(calls,1);
});

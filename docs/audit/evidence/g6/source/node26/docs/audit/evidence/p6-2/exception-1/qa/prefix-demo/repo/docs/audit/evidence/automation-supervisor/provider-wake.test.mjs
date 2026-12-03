import test from 'node:test';
import assert from 'node:assert/strict';
import {decide,tick} from './provider-wake.mjs';
const plan={id:'g4-quota',taskId:'G4',resumeAtMs:100000};
const root=()=>({release_status:'NOT_READY',tasks:{G4:{status:'PENDING',resume_plan_id:plan.id,wait_reason:{code:'AGY_QUOTA'}}}});
test('waits for provider reset, respects task replacement, release, human gate and manual interruption',()=>{
 assert.equal(decide(plan,root(),{},99999),'WAIT');assert.equal(decide(plan,root(),{},100000),'WAKE');
 const r=root();r.tasks.G4.status='RUNNING';assert.equal(decide(plan,r,{},100000),'CANCEL');
 assert.equal(decide(plan,{...root(),release_status:'READY_FOR_RELEASE'},{},100000),'CANCEL');
 assert.equal(decide(plan,{...root(),human_gate:{active:true}},{},100000),'CANCEL');
 assert.equal(decide(plan,root(),{},100000,{daemon:{stopReason:'root_turn_aborted_interrupted'}}),'CANCEL');
});
function env(queue){let s={status:'PENDING'},now=100000;const d={readState:()=>structuredClone(s),readRoot:root,readReturns:()=>({}),now:()=>now,persist:x=>{s=structuredClone(x)},queue};return {d,get:()=>s,time:n=>now=n};}
test('one successful/warning queue per plan, restart uncertainty never requeues',async()=>{let calls=0;const e=env(async()=>{calls++;return{exitCode:0,stdout:'Queued message',stderr:'Warning: resume failed'}});assert.equal(await tick(plan,e.d),'STOP');assert.equal(await tick(plan,e.d),'STOP');assert.equal(calls,1);const u=env(async()=>{throw Error('must not run')});u.d.persist({status:'ENQUEUING'});assert.equal(await tick(plan,u.d),'STOP');assert.equal(u.get().status,'UNCERTAIN');});
test('definite failure retries are bounded and obey backoff; uncertain queue does not duplicate',async()=>{let calls=0;const e=env(async()=>{calls++;return{exitCode:1,stderr:'daemon unavailable'}});await tick(plan,e.d);await tick(plan,e.d);assert.equal(calls,1);e.time(130000);await tick(plan,e.d);e.time(220000);await tick(plan,e.d);assert.equal(calls,3);assert.equal(e.get().status,'FAILED');assert.equal(await tick(plan,e.d),'STOP');const u=env(async()=>({exitCode:1,stdout:'Queued message but lost connection'}));await tick(plan,u.d);assert.equal(u.get().status,'UNCERTAIN');});

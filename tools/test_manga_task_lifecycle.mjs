import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const plugin=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const text=fs.readFileSync(process.env.XVE_LIFECYCLE_SOURCE || path.join(plugin,'web_20261004_upload_fix/xiantu_video_editor.js'),'utf8');
const extract=(start,end)=>{const a=text.indexOf(start);assert.ok(a>=0,start);const b=text.indexOf(end,a+start.length);assert.ok(b>a,end);return text.slice(a,b);};
const recover=extract('    const recoverMangaTask = async () => {','    taskResumeButton.onclick');
const generate=extract('    const generateOrCancel = async () => {','    q("[data-generate]").onclick');
const apply=extract('    const applyMangaTask = async task => {','    const watchMangaTask');
const watch=extract('    const watchMangaTask = async initial => {','    const observeRecoveredTask');
const observe=extract('    const observeRecoveredTask = async task => {','    const recoverMangaTask');
const tests=[];
const quiet={warn(){},info(){},error(){}};
const root={isConnected:true};
const shot=(id)=>({id,title:id,mode:'reference',prompt:id,status:'queued'});
const makeTask=(status='running')=>({id:'batch',status,jobs:[
 {shotId:'one',title:'one',promptId:'p1',status:'done',records:[{filename:'one.mp4'}],run:{inputs:{prompt:{}},outputs:[]},historyOutputs:{},startedAt:10,completedAt:20},
 {shotId:'two',title:'two',promptId:'p2',status:status==='done'?'done':'running',records:status==='done'?[{filename:'two.mp4'}]:[],run:{inputs:{prompt:{}},outputs:[]},historyOutputs:{},startedAt:20,completedAt:30},
]});
async function test(name,fn){try{await fn();tests.push({name,passed:true});console.log('PASS',name);}catch(error){tests.push({name,passed:false,error:String(error.stack||error)});console.log('FAIL',name,error.message);}}
for(const recoveredStatus of ['done','running']) await test('late initial '+recoveredStatus+' response cannot override a new generation',async()=>{
 let resolve;const pending=new Promise(r=>resolve=r);let started=0,stopped=0,observed=0;
 const button={},runtime={busy:false};
 const context={root,node:{_xveWorkbench:root},runtime,backendTaskRequest:()=>pending,
  applyMangaTask:async()=>{},observeRecoveredTask:()=>{observed++;runtime.busy=true;},mangaQueueOwner:'owner',mangaTaskId:'',
  q:()=>button,stopGenerationClock(){},setGenerationProgress(){},console:quiet,
  startGenerate:async()=>{started++;runtime.busy=true;runtime.currentBatch={index:1,cacheKey:"second-shot"};},promptOptimizer:{isBusy:()=>false,cancel:async()=>{}},cleanupController:null};
 Object.assign(context,{taskResumeButton:context.taskResumeButton||{},completeSequentialJob:context.completeSequentialJob||(()=>{}),hasSequentialRemainder:context.hasSequentialRemainder||(()=>false)});vm.createContext(context);vm.runInContext(recover+generate+';globalThis.begin=generateOrCancel;globalThis.restore=recoverMangaTask;',context);
 context.taskRecovery=context.restore();
 const click=context.begin();await Promise.resolve();
 const startedWhileRecoveryPending=started;
 resolve(makeTask(recoveredStatus));await context.taskRecovery;await click;
 assert.equal(startedWhileRecoveryPending,0,'generation started before pending old-task recovery finished');
 assert.equal(started,recoveredStatus==='done'?1:0,'a recovered running batch must not be replaced or stopped by the start click');
 assert.equal(observed,recoveredStatus==='running'?1:0);
 assert.equal(runtime.busy,true,'late old terminal response cleared the new generation busy state');
 assert.equal(stopped,0);
 if(recoveredStatus==='done')assert.equal(runtime.currentBatch.cacheKey,'second-shot','old recovery must not clear the second-shot cache/progress state');
});
await test('temporary first-shot result delivery failure does not stop observing second shot',async()=>{
 const shots=[shot('one'),shot('two')],runtime={busy:true},button={};let polls=0,deliveries=0,warnings=0;
 const context={root,node:{_xveWorkbench:root},runtime,shots,generationRuns:[],backendDelivered:new Set(),backendDisplayedPrompt:'',mangaTaskId:'',
  taskResumeButton:{},q:()=>button,structuredClone,console:{warn(){warnings++;}},Date,
  ingestHistoryVideos:async(history,s)=>{deliveries++;if(deliveries===1)throw new Error('Fetch timeout while synchronizing video');s.lastOutput={filename:s.id+'.mp4'};return {stageOutputs:new Map([['before',s.lastOutput]])};},
  renderShots(){},loadShot(){},setGenerationProgress(){},renderResults(){},save(){},
  setTimeout:cb=>queueMicrotask(cb),backendTaskRequest:async()=>{polls++;return makeTask('done');}};
 Object.assign(context,{taskResumeButton:context.taskResumeButton||{},completeSequentialJob:context.completeSequentialJob||(()=>{}),hasSequentialRemainder:context.hasSequentialRemainder||(()=>false)});vm.createContext(context);vm.runInContext(apply+watch+';globalThis.run=watchMangaTask;',context);
 const result=await context.run(makeTask());
 assert.equal(result.status,'done');assert.equal(polls,1);assert.equal(warnings,1);
 assert.equal(deliveries,3,'failed delivery must be retried; both shots must still be delivered');
 assert.deepEqual(shots.map(s=>s.status),['done','done']);
 assert.deepEqual(Array.from(context.backendDelivered),['p1','p2']);
});
await test('real backend execution error stays visible and is not silently skipped',async()=>{
 const failed=makeTask('error');failed.error='node sampler failed';failed.jobs[1].status='error';
 const context={root,node:{_xveWorkbench:root},applyMangaTask:async()=>{},backendTaskRequest:()=>{throw new Error('terminal task must not be resubmitted');},setTimeout:cb=>queueMicrotask(cb)};
 Object.assign(context,{taskResumeButton:context.taskResumeButton||{},completeSequentialJob:context.completeSequentialJob||(()=>{}),hasSequentialRemainder:context.hasSequentialRemainder||(()=>false)});vm.createContext(context);vm.runInContext(watch+';globalThis.run=watchMangaTask;',context);
 const result=await context.run(failed);assert.equal(result.status,'error');assert.equal(result.error,'node sampler failed');
});
await test('closing the observer does not submit a stop request',async()=>{
 const closedRoot={isConnected:false};let calls=0;
 const context={root:closedRoot,node:{_xveWorkbench:closedRoot},applyMangaTask:async()=>{},backendTaskRequest:()=>{calls++;},setTimeout:cb=>queueMicrotask(cb)};
 Object.assign(context,{taskResumeButton:context.taskResumeButton||{},completeSequentialJob:context.completeSequentialJob||(()=>{}),hasSequentialRemainder:context.hasSequentialRemainder||(()=>false)});vm.createContext(context);vm.runInContext(watch+';globalThis.run=watchMangaTask;',context);
 await context.run(makeTask());assert.equal(calls,0);
});
await test('recovered task stop clears cancellation and enables the next generation',async()=>{
 const runtime={busy:true,cancelRequested:true},button={};let stoppedClock=0;
 const stopped=makeTask('stopped');stopped.jobs[1].status='stopped';
 const context={root,node:{_xveWorkbench:root},runtime,backendObserver:false,backendDisplayedPrompt:'',q:()=>button,
  startGenerationClock(){},stopGenerationClock(){stoppedClock++;},watchMangaTask:async()=>stopped,
  setGenerationProgress(){button.disabled=Boolean(runtime.cancelRequested);},save(){},showDirectorError:e=>{throw e;}};
 Object.assign(context,{taskResumeButton:context.taskResumeButton||{},completeSequentialJob:context.completeSequentialJob||(()=>{}),hasSequentialRemainder:context.hasSequentialRemainder||(()=>false)});vm.createContext(context);vm.runInContext(observe+';globalThis.run=observeRecoveredTask;',context);
 await context.run(stopped);
 assert.equal(runtime.cancelRequested,false);assert.equal(runtime.busy,false);assert.equal(button.disabled,false);assert.equal(stoppedClock,1);
});
for(const permanent of [false,true]) await test('final snapshot delivery '+(permanent?'failure is bounded':'failure is retried without resampling'),async()=>{
 const shots=[shot('one'),shot('two')],runtime={busy:true},button={};let oneAttempts=0,polls=0;
 const context={root,node:{_xveWorkbench:root},runtime,shots,generationRuns:[],backendDelivered:new Set(),backendDisplayedPrompt:'',mangaTaskId:'',taskResumeButton:{},q:()=>button,structuredClone,Date,console:quiet,
  ingestHistoryVideos:async(history,s)=>{if(s.id==='one'&&(++oneAttempts===1||permanent))throw new Error('temporary result delivery failure');s.lastOutput={filename:s.id+'.mp4'};return {stageOutputs:new Map([['before',s.lastOutput]])};},
  renderShots(){},loadShot(){},setGenerationProgress(){},renderResults(){},save(){},setTimeout:cb=>queueMicrotask(cb),
  backendTaskRequest:async()=>{polls++;throw new Error('must not resubmit/poll a completed generation to retry UI delivery');}};
 Object.assign(context,{taskResumeButton:context.taskResumeButton||{},completeSequentialJob:context.completeSequentialJob||(()=>{}),hasSequentialRemainder:context.hasSequentialRemainder||(()=>false)});vm.createContext(context);vm.runInContext(apply+watch+';globalThis.run=watchMangaTask;',context);
 const result=await context.run(makeTask('done'));assert.equal(result.status,'done');assert.equal(polls,0);
 assert.equal(oneAttempts,permanent?4:2);
 assert.equal(context.backendDelivered.has('p2'),true);assert.equal(context.backendDelivered.has('p1'),!permanent);
});
if(process.env.XVE_LIFECYCLE_REPORT)fs.writeFileSync(process.env.XVE_LIFECYCLE_REPORT,JSON.stringify(tests,null,2));
if(tests.some(t=>!t.passed))process.exitCode=1;

import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const file=process.argv[2] || fileURLToPath(new URL('../web_20261004_upload_fix/xiantu_video_editor.js',import.meta.url));
const text=fs.readFileSync(file,'utf8');
const extract=(a,b)=>text.slice(text.indexOf(a),text.indexOf(b,text.indexOf(a)));
const generate=extract('    const startGenerate = async (resumePlan','    const generateOrCancel');
async function scenario(count,{failure='',stop=false,resume=false}={}) {
 const events=[],pending=[],button={},errors=[];
 const shots=Array.from({length:count},(_,i)=>({id:String(i),title:String(i),prompt:'原文'+i,selected:true,mode:'reference',seconds:5,inheritPrevious:i>0}));
 const root={isConnected:true,dataset:{}};
 const runtime={busy:false,listeners:new Set()};
 const node={id:'1',_xveWorkbench:root,widgets:[]};
 const ctx={runtime,root,node,shots,activeShotId:'0',selfLiftCompatibility:false,
  activeShot:()=>shots.find(s=>s.id===ctx.activeShotId),q:()=>button,
  updatePrompt(){},applyShotFunctionSelections(){},save(){},startGenerationClock(){},stopGenerationClock(){},
  setGenerationProgress(){},renderShots(){},loadShot(){},renderResults(){},
  showDirectorError:e=>{if(e)errors.push(e);},
  reportPreparationStep:async()=>{},runtimeOverallPercent:x=>x,
  promptOptimizer:{beforeGenerate:async shot=>{events.push('opt:'+shot.id);shot.prompt='优化'+shot.id;}},
  syncSelfLiftCanvasBridges(){},resolutionFor:()=>({width:1376,height:768}),resolutionState:{fps:24},continuityOverlapFrames:22,
  creationAssets:()=>[],effectiveAssetsForShot:()=>[],assetList:[],
  recoverPreviousShotOutput:async previous=>previous?.successfulOutput,
  refreshWorkflowSeed:()=>123,buildEditorState:()=>({shots}),editorStateWidget:{value:''},filenamePrefix:'演示',
  app:{graphToPrompt:async()=>({output:{'1':{class_type:'XiantuVideoEditorWorkbench',inputs:{}}},workflow:{nodes:[]}})},
  injectWorkflowSeed(){},injectContinuationPipeline:p=>p,injectEncoderCompatibility:p=>p,
  injectPostProcessingPipeline:p=>p,injectH3FaceRefinement(){},faceRepairSettings:{enabled:false},
  generationRecord:async()=>({}),mangaQueueOwner:'owner',api:{clientId:'client'},cleanupSettings:{},mangaTaskId:'',taskResumeButton:{},
  backendTaskRequest:async(path,payload)=>{
   assert.equal(payload.jobs.length,1,'only current shot may be submitted');
   const id=payload.jobs[0].shotId;
   assert.equal(events.at(-1),'opt:'+id);
   const state=JSON.parse(payload.jobs[0].graph.output['1'].inputs.editor_state);
   const current=state.shots.find(s=>s.id===id);
   assert.equal(current.prompt,'优化'+id);
   if(Number(id)>0)assert.equal(current.previousOutput.filename,`shot-${Number(id)-1}.mp4`);
   events.push('submit:'+id);
   return {id:'task-'+id,status:'running',jobs:payload.jobs,batchIndex:payload.batch.index,batchTotal:payload.batch.total};
  },
  watchMangaTask:async task=>{
   const id=task.jobs[0].shotId;
   if(id===failure)return {...task,status:'error',error:'节点 280：failure'};
   if(stop&&id==='0'){runtime.cancelRequested=true;return {...task,status:'stopped'};}
   await new Promise(resolve=>pending.push({id,resolve}));
   events.push('saved:'+id);
   shots[Number(id)].successfulOutput={filename:`shot-${id}.mp4`};shots[Number(id)].status='done';
   task.jobs[0].status='done';task.status='done';return task;
  },
  completeSequentialJob:task=>{for(const j of task.jobs)if(j.status==='done')runtime.sequentialPlan.completedShotIds.push(j.shotId);},
  hasSequentialRemainder:()=>runtime.sequentialPlan?.shotIds.some(id=>!runtime.sequentialPlan.completedShotIds.includes(id)),
  promptExecutionError:e=>({message:e.message}),cleanupResources:async()=>{},close(){},
  setTimeout(){},structuredClone,console:{error(){}},String,Number,Boolean,JSON,Set,Map,
 };
 vm.createContext(ctx);vm.runInContext(generate+';globalThis.start=startGenerate;',ctx);
 let plan=null;
 if(resume){plan={shotIds:shots.map(s=>s.id),completedShotIds:['0']};shots[0].successfulOutput={filename:'shot-0.mp4'};}
 const done=ctx.start(plan);
 for(let guard=0;guard<count*100+100;guard++) {
  await new Promise(resolve=>setImmediate(resolve));
  if(pending.length){
   const next=pending.shift();
   assert.equal(events.at(-1),'submit:'+next.id,'no future optimization before this file is saved');
   assert.equal(events.filter(e=>e.startsWith('opt:')).length,Number(next.id)+1-(resume?1:0));
   next.resolve();
  }
  if(!runtime.busy)break;
 }
 await done;
 if(failure||stop){assert.equal(events.some(e=>e==='opt:'+ (failure?Number(failure)+1:1)),false);assert.ok(runtime.sequentialPlan);}
 else {assert.equal(runtime.sequentialPlan,null);assert.equal(events.length,(count-(resume?1:0))*3);}
 return {events,errors};
}
await scenario(100);
await scenario(4,{failure:'1'});
await scenario(4,{stop:true});
await scenario(4,{resume:true});
console.log('PASS 100-shot ordering, one-shot submission, optimized payload, actual previous-file continuation, failure/stop isolation, resume skips completed shots');
{
 const complete=extract('    const completeSequentialJob = task => {','    const hasSequentialRemainder');
 const shots=[{id:'one',successfulOutput:{filename:'old.mp4'}}];
 const runtime={sequentialPlan:{shotIds:['one'],completedShotIds:[],taskIds:{one:'new-task'}}};
 const context={shots,runtime,save(){}};
 vm.createContext(context);vm.runInContext(complete+';globalThis.complete=completeSequentialJob;',context);
 const task={id:'old-task',status:'done',jobs:[{shotId:'one',status:'done',preferredOutput:{filename:'old.mp4'}}]};
 context.complete(task);assert.equal(runtime.sequentialPlan.completedShotIds.length,0);
 task.id='new-task';task.jobs[0].preferredOutput.filename='current.mp4';context.complete(task);
 assert.equal(shots[0].successfulOutput.filename,'current.mp4');
 assert.equal(runtime.sequentialPlan.completedShotIds.length,1);
 console.log('PASS stale earlier task cannot complete a new shot; exact saved output survives preview delivery failure');
}
{
 const closeCode=extract('    const close = () => {','    q("[data-close-workbench]").onclick');
 const root={isConnected:true,dataset:{},style:{removeProperty(key){delete this[key];}}};
 const node={_xveWorkbench:root};let paused=0;
 const context={runtime:{busy:true,sequentialPlan:{shotIds:['1','2']}},root,node,video:{pause(){paused++;}},promptOptimizer:{isBusy:()=>true}};
 vm.createContext(context);vm.runInContext(closeCode+';globalThis.close=close;',context);context.close();
 assert.equal(root.style.display,'none');assert.equal(root.isConnected,true);assert.equal(paused,1);
 const openCode=extract('        const open = async () => {','        node.__xveOpen = open;');
 vm.runInContext(openCode+';globalThis.open=open;',context);await context.open();
 assert.equal(root.style.display,undefined);assert.equal(root.dataset.sequentialSuspended,undefined);
 assert.equal(node._xveWorkbench,root);
 console.log('PASS closing/reopening workbench retains the same per-shot producer without early submission');
}

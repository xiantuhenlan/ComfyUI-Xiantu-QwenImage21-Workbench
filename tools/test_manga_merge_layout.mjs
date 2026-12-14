import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const support = process.env.XVE_SUPPORT_ROOT || root;
const read = name => fs.readFileSync(path.join(root, "web_20261004_upload_fix", name), "utf8");
const main = read("xiantu_video_editor.js"), css = read("xiantu_video_editor.css");
const html = main.slice(main.indexOf("root.innerHTML = `", main.indexOf("function createWorkbench"))).split("`;")[0]
    .slice("root.innerHTML = `".length).replaceAll("${WORKBENCH_LOGO_URL}", "data:,");
const results = await import("data:text/javascript;base64," + Buffer.from(read("xiantu_video_results.js")).toString("base64"));
const shots = [{ id: "one" }, { id: "two" }];
const records = [
 { filename: "old.mp4", shotId: "one", stage: "before", selected: false },
 { filename: "two-before.mp4", shotId: "two", stage: "before", selected: true },
 { filename: "one-after.mp4", shotId: "one", stage: "after", selected: true },
 { filename: "one-before.mp4", shotId: "one", stage: "before", selected: true },
 { filename: "merged.mp4", stage: "merged", selected: true },
];
assert.deepEqual(results.selectedMergeVideos(records, "before", shots).map(r => r.filename), ["one-before.mp4", "two-before.mp4"]);
assert.deepEqual(results.selectedMergeVideos(records, "after", shots).map(r => r.filename), ["one-after.mp4"]);
assert.deepEqual(results.selectedMergeVideos(records, "merged", shots), []);
assert.deepEqual(results.selectedMergeVideos(records.map(r => ({ ...r, selected: false })), "before", shots), []);
const mergeHandler = main.slice(main.indexOf('q("[data-result-merge]").onclick'), main.indexOf('    const setTimelineScale'));
assert.ok(!mergeHandler.includes("timelinePayload"));
assert.ok(mergeHandler.includes("timeoutMs: null"));
assert.ok(mergeHandler.includes("selectedMergeVideos(results, mergeKind, shots)"));
// The context given to the optimizer must keep Picture numbering independent of guide frames.
const features = await import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(path.join(support, "web_20261004_upload_fix/xiantu_director_features.js"), "utf8")).toString("base64"));
const assetList = [
 { id:"person",shotId:"one",type:"image/png",serverName:"person.png",voiceAssetId:"voice",alias:"小晴" },
 { id:"scene",shotId:"one",type:"image/png",serverName:"scene.png" },
 { id:"voice",shotId:"one",type:"audio/mpeg",voiceOnly:true,serverName:"voice.mp3" },
 { id:"guide",shotId:"one",type:"image/png",keyframeOnly:true,serverName:"guide.png" },
];
const testShot = {id:"one",mode:"reference",seconds:5,keyframes:[{assetId:"guide",seconds:2},{assetId:"guide",seconds:3,enabled:false}]};
const contextSource = main.slice(main.indexOf("        getShotContext: (shot) => {"),main.indexOf("        writePrompt: (shot, prompt) => {"));
const makeContext = vm.runInNewContext("(" + contextSource.trim().replace(/^getShotContext: /, "").replace(/,$/, "") + ")", {
 shots:[testShot], assetList, mentionItems: () => assetList.filter(a=>!a.voiceOnly&&!a.keyframeOnly).map((asset,i)=>({asset,kind:"image",tag:`<Picture ${i+1}>`,label:asset.alias||asset.id})),
 effectiveAssetsForShot: () => assetList.filter(a=>!a.voiceOnly&&!a.keyframeOnly),
 creationAssets:features.creationAssets, roleVoiceId:features.roleVoiceId, assetNote:()=>"",annotatedFile:name=>name,
 resolutionState:{aspect:"16:9",fps:24},resolutionFor:()=>({width:1376,height:768}),
});
const context = makeContext(testShot);
assert.deepEqual(Array.from(context.materials,m=>m.h3_media_tag),["<Picture 1>","<Picture 2>","<Audio 1>"]);
assert.equal(context.director_context.voice_bindings[0].picture,"<Picture 1>");
assert.equal(context.director_context.voice_bindings[0].audio,"<Audio 1>");
assert.equal(context.guide_frames.length,1);assert.equal(context.guide_frames[0].seconds,2);
assert.equal(context.guide_frames[0].file,"guide.png");
assert.equal(testShot.keyframes.length,2);
assert.match(main,/activeShotId = shot.id;\s*\/\/[^\n]+\s*renderShots\(\); loadShot\(\);\s*await promptOptimizer.beforeGenerate/);
const loaderStart=main.search(/\{\r?\n    const styleUrl/),loaderEnd=main.indexOf("const escapeHtml",loaderStart);
assert.ok(loaderStart>0);
const loader=main.slice(loaderStart,loaderEnd).replaceAll("import.meta.url",JSON.stringify("https://fixture.local/xiantu_video_editor.js"));
const optimizer = read("xiantu_video_prompt_optimizer.js").replace(/^import[^\n]+\n/,"").replace("export function mountVideoPromptOptimizer","function mountVideoPromptOptimizer");
const bundledHeadless = "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe";
const bridgeCode=main.slice(main.indexOf('const H3_DATA_BRIDGE ='),main.indexOf('const FUNCTION_TAG ='));
const compatHandler=main.slice(main.indexOf('    q("[data-selflift-compat]").onchange ='),main.indexOf('    const close = () => {',main.indexOf('    q("[data-selflift-compat]").onchange =')));
const browsers = process.env.XVE_BROWSER ? [process.env.XVE_BROWSER] : fs.existsSync(bundledHeadless) ? [bundledHeadless] : [
 "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
];
for (const executablePath of browsers) {
 const browser=await chromium.launch({executablePath,headless:true,args:["--no-first-run","--disable-gpu"]});
 try {
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  await page.route("https://fixture.local/**",route=>route.fulfill({body:css,contentType:"text/css"}));
  await page.setContent('<html><head><style data-xiantu-video-editor-inline-style="1">.foreign-workbench{display:grid}</style><link data-xiantu-video-editor-style="1" href="data:text/css,.foreign-workbench{}"></head><body><div class="xve-overlay">'+html+'</div></body></html>');
  if (process.env.XVE_BASELINE_JS) {
   const old=fs.readFileSync(process.env.XVE_BASELINE_JS,"utf8");
   const a=old.search(/\{\r?\n    const styleUrl/),b=old.indexOf("const escapeHtml",a);
   const oldLoader=old.slice(a,b).replaceAll("import.meta.url",JSON.stringify("https://fixture.local/old.js"));
   const evidence=await page.evaluate(async ({oldLoader,css})=>{
    const legacy=document.querySelector('link[data-xiantu-video-editor-style]'),oldHref=legacy.href;
    window.fetch=async()=>new Response(css);
    await (new Function("return (async()=>{let videoEditorStyleReady;"+oldLoader+";await videoEditorStyleReady;})()"))();
    const replaced=legacy.href!==oldHref;
    legacy.href="data:text/css,.foreign-workbench{}";
    await new Promise(resolve=>setTimeout(resolve,20));
    return {replaced,display:getComputedStyle(document.querySelector('.xve-main')).display};
   },{oldLoader,css});
   assert.equal(evidence.replaced,true,"baseline must reproduce the shared stylesheet key collision");
   assert.notEqual(evidence.display,"grid","baseline loses editor layout after foreign loader refresh");
   console.log("Baseline stylesheet collision reproduced");
  }
  await page.evaluate(async ({loader,css})=>{
   // Another installed plugin owns the legacy keys. Loading this editor must not touch them.
   window.fetch=async()=>new Response(css,{headers:{"Content-Type":"text/css"}});
   window.legacyLink=document.querySelector('link[data-xiantu-video-editor-style]');
   window.legacyHref=legacyLink.href;
   await (new Function("return (async()=>{let videoEditorStyleReady;"+loader+";await videoEditorStyleReady;})()"))();
  },{loader,css});
  assert.equal(await page.evaluate(()=>legacyLink.href===legacyHref),true,"must not replace another plugin's stylesheet link");
  assert.equal(await page.locator("style[data-xiantu-manga-editor-inline-style]").count(),1);
  await page.evaluate(({bridgeCode,compatHandler})=>{
    let sequence=100;
    const graph={_nodes:[],links:{},getNodeById(id){return this._nodes.find(n=>String(n.id)===String(id));},
     beforeChange(){},afterChange(){},change(){},setDirtyCanvas(){},
     add(node){node.id=++sequence;this._nodes.push(node);},remove(node){
      for(const [id,link] of Object.entries(this.links))if(link.origin_id===node.id||link.target_id===node.id)delete this.links[id];
      this._nodes=this._nodes.filter(n=>n!==node);
     }};
    const makeNode=(id,type,names,outputs)=>({id,type,comfyClass:type,pos:[500,50],size:[200,120],properties:{},
     inputs:names.map(name=>({name,link:null})),outputs:Array.from({length:outputs},()=>({links:[]})),
     connect(slot,target,input){const old=graph.links[target.inputs[input].link];
      if(old){const source=graph.getNodeById(old.origin_id);source.outputs[old.origin_slot].links=source.outputs[old.origin_slot].links.filter(id=>id!==old.id);delete graph.links[old.id];}
      const link={id:++sequence,origin_id:this.id,origin_slot:slot,target_id:target.id,target_slot:input};
      graph.links[link.id]=link;this.outputs[slot].links.push(link.id);target.inputs[input].link=link.id;return link;
     }});
    const director=makeNode(1,"XiantuVideoEditorWorkbench",[],2),model=makeNode(2,"Model",[],1),sampler=makeNode(3,"SelfLiftH3Sampler",["model","positive","latent_image","model_hires"],1);
    graph._nodes=[director,model,sampler];sampler.outputs[0].links=[999];
    model.connect(0,sampler,0);director.connect(0,sampler,1);director.connect(1,sampler,2);
    globalThis.LiteGraph={createNode:type=>makeNode(null,type,["model","positive","latent","model_hires"],4)};
    const root=document.querySelector('.xve-overlay');
    (new Function('graph','root',bridgeCode+';const node={graph,id:1};const app={graph};let selfLiftCompatibility=false;const q=s=>root.querySelector(s);const showDirectorError=e=>{throw e;};const refreshSelfLiftCompatibility=()=>{};const save=()=>{};'+compatHandler))(graph,root);
    window.fixtureGraph=graph;
  },{bridgeCode,compatHandler});
  for (const width of [1920,1440,1280]) {
   await page.setViewportSize({width,height:900});
   const rects = () => page.evaluate(()=>["xve-workflow-nav","xve-library","xve-director","xve-right-column","xve-timeline"].map(c=>{
    const e=document.querySelector(".xve-main > ."+c),r=e.getBoundingClientRect();return {c,x:r.x,y:r.y,w:r.width,h:r.height};
   }));
   const before=await rects();
   assert.ok(before[0].x<before[1].x&&before[1].x<before[2].x&&before[2].x<before[3].x);
   assert.ok(before.slice(0,4).every(r=>Math.abs(r.y-before[0].y)<1));
   assert.ok(before[4].y>before[0].y&&before[4].x<=before[0].x);
   assert.ok(before[3].x+before[3].w<=width+1,"right panel must fit the viewport");
   await page.evaluate(()=>{
    const check=document.querySelector('[data-selflift-compat]');check.disabled=false;check.checked=!check.checked;
    check.dispatchEvent(new Event("change",{bubbles:true}));
    const bridges=fixtureGraph._nodes.filter(n=>n.type==="XiantuH3ContinuationDataBridge");
    if(bridges.length!==(check.checked?1:0))throw new Error("compatibility bridge toggle failed");
    // Simulate the other editor refreshing its loader after graph/node changes.
    legacyLink.href="data:text/css,.foreign-workbench{display:block}";
   });
   assert.deepEqual(await rects(),before,"compatibility control and foreign stylesheet reload cannot move panels");
  }
  // Exercise the real optimizer controller with a stub local service: global, reopen, two shots and deselection.
  const optimized=await page.evaluate(async source=>{
   const requests=[],listeners=new Map();
   const api={fetchApi:async(url,opts)=>{
    if(url.includes("/models"))return new Response(JSON.stringify({models:[{display:"model.gguf",name:"model.gguf"}],mmproj_models:[],dependency_installed:true,pairings_verified:true}));
    requests.push({url,...JSON.parse(opts.body),timeoutMs:opts.timeoutMs});
    return new Response(JSON.stringify({ok:true,prompt:JSON.parse(opts.body).prompt+" 已优化"}));
   },addEventListener:(n,f)=>listeners.set(f,n),removeEventListener:(n,f)=>listeners.delete(f)};
   const mount=(new Function("api",source+";return mountVideoPromptOptimizer"))(api);
   const root=document.querySelector(".xve-overlay"),node={properties:{},graph:{change(){}}};
   const shots=[{id:"one",title:"镜1",mode:"reference",prompt:"第一镜原文"},{id:"two",title:"镜2",mode:"reference",prompt:"第二镜原文"}];let active=shots[0];
   const options={root,node,activeShot:()=>active,getShots:()=>shots,getShotContext:s=>({shot_id:s.id}),writePrompt:(s,p)=>s.prompt=p,isGenerating:()=>true};
   let ctrl=mount(options);
   root.querySelector('[data-xve-opt-open]').click();
   for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));
   root.querySelector('[name="optimization_scope"][value="all"]').checked=true;
   root.querySelector('[data-xve-opt="confirm"]').click();
   const saved=structuredClone(node.properties.xiantuVideoPromptSettings);
   ctrl=mount(options); // reopening the workbench reads persisted global settings
   await ctrl.beforeGenerate(shots[0]);active=shots[1];await ctrl.beforeGenerate(shots[1]);
   const after=shots.map(s=>s.prompt);
   root.querySelector('[data-xve-opt-open]').click();for(let i=0;i<8;i++)await new Promise(r=>setTimeout(r,0));
   for(const input of root.querySelectorAll('[name="optimization_scope"]'))input.checked=false;
   root.querySelector('[data-xve-opt="confirm"]').click();
   const skipped=await ctrl.beforeGenerate(shots[1]);
   return {requests,after,saved,skipped,listeners:listeners.size,busy:ctrl.isBusy()};
  },optimizer);
  assert.equal(optimized.saved.autoOptimizeAll,true);
  assert.deepEqual(optimized.requests.map(r=>r.shot_id),["one","two"]);
  assert.ok(optimized.requests.every(r=>r.timeoutMs===null));
  assert.deepEqual(optimized.after,["第一镜原文 已优化","第二镜原文 已优化"]);
  assert.equal(optimized.skipped,false);assert.equal(optimized.busy,false);assert.equal(optimized.listeners,0);
  console.log(path.basename(executablePath)+": layout + compatibility toggle + stylesheet isolation + two-shot global optimization PASS");
 } finally {await browser.close();}
}
console.log("Stage selection and bound-voice/guide context PASS");

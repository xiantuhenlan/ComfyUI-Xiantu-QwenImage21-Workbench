import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const url=new URL('../web_20261004_upload_fix/xiantu_director_features.js',import.meta.url);
const module=await import('data:text/javascript;base64,'+Buffer.from(await readFile(url,'utf8')).toString('base64'));
const base=[{id:'person',type:'image/png',shotId:'s',voiceAssetId:'voice'}];
const all=[...base,{id:'voice',type:'audio/wav',voiceOnly:true},{id:'anchor',type:'image/png',keyframeOnly:true}];
const shot={id:'s',mode:'reference',keyframes:[{id:'k',seconds:1,assetId:'anchor'}]};
const roleCopies=[{id:'c1',type:'image/png',sourceAssetId:'role',voiceAssetId:'voice'},{id:'c2',type:'image/png',sourceAssetId:'role'},all[1]];
assert.equal(module.roleVoiceId(roleCopies[1],roleCopies),'voice');
assert.equal(module.creationAssets([roleCopies[1]],roleCopies,{mode:'reference'})[0].voiceAssetId,'voice');
assert.deepEqual(module.creationAssets(base,all,shot).map(a=>a.id),['person','voice','anchor']);
const serialized=module.creationArchive(shot,base,all);let n=0;
const copy={id:'new'};const restored=module.restoreCreationArchive(serialized,copy,()=>`new${++n}`);
assert.equal(restored[0].voiceAssetId,restored[1].id);assert.equal(copy.keyframes[0].assetId,restored[2].id);
assert.equal(restored[0].shotId,'new');
const graph={output:{'1':{class_type:'XiantuVideoEditorWorkbench',inputs:{CLIP:['11',0],VAE:['12',0]}},
 '2':{class_type:'BasicGuider',inputs:{model:['13',0],conditioning:['1',0]}},
 '3':{class_type:'SamplerCustomAdvanced',inputs:{guider:['2',0],latent_image:['1',1]}},
 '4':{class_type:'VAEDecode',inputs:{samples:['3',0]}},
 '5':{class_type:'CreateVideo',inputs:{images:['4',0],audio:['30',0],fps:24}}}};
const original=structuredClone(graph);module.injectH3FaceRefinement(graph,'1',{enabled:false,method:'h3'},{},99);
assert.deepEqual(graph,original);
module.injectH3FaceRefinement(graph,'1',{enabled:true,method:'h3'},{assets:all},99);
const face=Object.values(graph.output).find(n=>n.class_type==='XiantuH3TrackedFaceRefine');
assert(face);assert.deepEqual(face.inputs.images,['4',0]);assert.deepEqual(face.inputs.model,['13',0]);
assert.deepEqual(graph.output['5'].inputs.audio,['30',0]);assert.equal(graph.output['5'].inputs.fps,24);
assert.deepEqual(graph.output['3'],original.output['3']);assert.equal(face.inputs.seed,99);
assert.deepEqual(module.orderTerminalVideos([{sourceNodeId:'99'},{sourceNodeId:'5'}],{'99':{inputs:{}},'5':{inputs:{images:['99',0]}}}).map(r=>r.sourceNodeId),['99','5']);
console.log('Creation metadata, CSV identity remapping, disabled behavior and isolated H3 face graph tests passed. No generation.');

// Two queued shots must not inherit the same global identity mapping.
for (const [faceReferenceIds, expected] of [[{'1':'face-a'},{'1':'face-a'}],[{'1':'face-b'},{'1':'face-b'}],[undefined,{}]]) {
    const isolated=structuredClone(original);
    const settings={enabled:true,method:'h3',steps:4,referenceIds:{'1':'stale-global'}};
    module.injectH3FaceRefinement(isolated,'1',settings,{shots:[{faceReferenceIds}],assets:all},99);
    const repair=Object.values(isolated.output).find(n=>n.class_type==='XiantuH3TrackedFaceRefine');
    assert.deepEqual(JSON.parse(repair.inputs.settings).referenceIds,expected);
    assert.equal(JSON.parse(repair.inputs.settings).steps,4);
    assert.deepEqual(settings.referenceIds,{'1':'stale-global'});
    assert.deepEqual(isolated.output['3'],original.output['3']);
    assert.deepEqual(isolated.output['5'].inputs.audio,original.output['5'].inputs.audio);
}
console.log('Per-shot face identity isolation and unchanged sampling/audio passed.');

assert(module.isAudioLibraryAsset({mimeType:'audio/wav',name:'voice'}));
assert(module.isAudioLibraryAsset({filename:'voice.MP3',category:'other'}));
assert(!module.isAudioLibraryAsset({mimeType:'image/png',category:'audio',name:'fake.wav'}));
assert(!module.isAudioLibraryAsset({mimeType:'video/mp4',category:'audio'}));
assert(!module.isAudioLibraryAsset({category:'audio',name:'unknown'}));
assert.equal(module.roleVoiceId(roleCopies[1],roleCopies),'voice');
console.log('Audio-only library media filtering and shared role binding display data passed.');

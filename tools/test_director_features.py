import importlib.util
from pathlib import Path
import unittest
import sys
import types
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('features',ROOT/'director_features.py')
features=importlib.util.module_from_spec(spec);spec.loader.exec_module(features)

def asset(id,kind,**kwargs): return dict(id=id,type=kind+'/',shotId='s',**kwargs)

class Features(unittest.TestCase):
 def test_disabled_behavior(self):
  shot=dict(id='s',mode='reference',seconds=5);image=asset('person','image')
  self.assertEqual(features.effective_assets(dict(assets=[image]),shot),[image])
  self.assertEqual(features.voice_prompt('unchanged',[image],[]),'unchanged')
  self.assertEqual(features.keyframe_plan({},shot),[])
 def test_shared_voice_and_video_soundtrack(self):
  images=[asset('p1','image',voiceAssetId='v'),asset('p2','image',voiceAssetId='v')]
  voice=asset('v','audio',voiceOnly=True,shotId2='other');voice['shotId']='other'
  state=dict(assets=images+[voice]);shot=dict(id='s',mode='reference')
  effective=features.effective_assets(state,shot)
  self.assertEqual(len(effective),3);self.assertTrue(effective[-1]['_boundVoice'])
  prompt=features.voice_prompt('<Picture 1> 与 <Picture 2> 对话',images,[effective[-1]],1)
  self.assertEqual(prompt.count('<Audio 2>'),2);self.assertNotIn('<Audio 1>',prompt)
 def test_explicit_voice_priority(self):
  image=asset('p','image',voiceAssetId='v');audio=asset('v','audio')
  self.assertEqual(features.voice_prompt('<Picture 1> 使用 <Audio 1>',[image],[audio],1),'<Picture 1> 使用 <Audio 2>')
 def test_voice_inline_at_character_reference(self):
  image=asset('p','image',voiceAssetId='v');voice=asset('v','audio',_boundVoice=True)
  original='subject_definitions:\n<Subject 7>: <Picture 1> adult actor.\n<Subject 7>: <d>Hello.</d>'
  compiled=features.voice_prompt(original,[image],[voice])
  self.assertEqual(compiled,original.replace('<Picture 1>','<Picture 1> <Audio 1>'))
  self.assertEqual(original.count('<Audio'),0)
 def test_unrelated_audio_mention_does_not_skip_binding(self):
  image=asset('p','image',voiceAssetId='v');voice=asset('v','audio')
  original='subject_definitions:\n<Subject 9>: <Picture 1> actor.\noverall_soundscape:\n<Audio 1> reference.'
  compiled=features.voice_prompt(original,[image],[voice])
  self.assertIn('<Subject 9>: <Picture 1> <Audio 1> actor.',compiled)
  self.assertTrue(compiled.endswith('overall_soundscape:\n<Audio 1> reference.'))
 def test_chinese_picture_number_is_not_speaker_number(self):
  images=[asset('p1','image'),asset('p2','image',voiceAssetId='v')]
  voice=asset('v','audio',_boundVoice=True)
  original='subject_definitions:\n<Subject 8> (S3)：参考图片2「角色」。\n<Subject 8>: <d>原台词。</d>'
  compiled=features.voice_prompt(original,images,[voice],1)
  self.assertEqual(compiled,original.replace('参考图片2','参考图片2 <Picture 2> <Audio 2>'))
  self.assertNotIn('<Subject 2>',compiled)
 def test_picture_twelve_does_not_match_picture_one(self):
  image=asset('p','image',voiceAssetId='v');voice=asset('v','audio',_boundVoice=True)
  self.assertEqual(features.voice_prompt('参考图片12',[image],[voice]),'参考图片12\n<Picture 1> <Audio 1>')
 def test_two_characters_keep_their_own_audio(self):
  images=[asset('p1','image',voiceAssetId='v2'),asset('p2','image',voiceAssetId='v1')]
  voices=[asset('v1','audio',_boundVoice=True),asset('v2','audio',_boundVoice=True)]
  original='<Picture 1> speaks.\n<Picture 2> replies.'
  self.assertEqual(features.voice_prompt(original,images,voices,1),'<Picture 1> <Audio 3> speaks.\n<Picture 2> <Audio 2> replies.')
 def test_pre_authored_wrong_binding_is_corrected_in_definition_only(self):
  images=[asset('p1','image',voiceAssetId='v1'),asset('p2','image',voiceAssetId='v2')]
  voices=[asset('v1','audio'),asset('v2','audio')]
  original='参考图列表：<Picture 1>、<Picture 2>\nsubject_definitions:\n<Subject 9>: <Picture 1> 使用 <Audio 2> 声线。\n<Subject 4>: <Picture 2> 使用 <Audio 1> 声线。\ndetailed_description:\n<Subject 9>: <d>原台词 <Picture 1> 不改。</d>'
  compiled=features.voice_prompt(original,images,voices)
  self.assertIn('<Subject 9>: <Picture 1> 使用 <Audio 1> 声线。',compiled)
  self.assertIn('<Subject 4>: <Picture 2> 使用 <Audio 2> 声线。',compiled)
  self.assertTrue(compiled.startswith('参考图列表：<Picture 1>、<Picture 2>'))
  self.assertTrue(compiled.endswith('<d>原台词 <Picture 1> 不改。</d>'))
  self.assertNotIn('<Audio',original.split('subject_definitions:')[0])
 def test_first_and_continued_shot_guides_keep_local_timing_and_original_refs(self):
  state={'assets':[asset('guide','image',keyframeOnly=True)]}
  first=dict(id='s',seconds=5,keyframes=[dict(seconds=1,assetId='guide')])
  second=dict(id='s2',seconds=7,keyframes=[dict(seconds=2,assetId='guide')])
  self.assertEqual(features.keyframe_plan(state,first)[0]['frame'],24)
  self.assertEqual(features.keyframe_plan(state,second,22)[0]['frame'],70)
 def test_chinese_label_and_canonical_picture_do_not_duplicate_or_keep_wrong_voice(self):
  images=[asset('p1','image',voiceAssetId='voice')];voices=[asset('voice','audio'),asset('other','audio')]
  original='subject_definitions:\n<Subject 1>: 参考图片1 <Picture 1> 小晴，声音使用 <Audio 2>。\nsummary:\n日常。'
  compiled=features.voice_prompt(original,images,voices)
  self.assertEqual(compiled.count('<Picture 1>'),1)
  self.assertEqual(compiled,original.replace('<Audio 2>','<Audio 1>'))
 def test_video_audio_offset_does_not_rewrite_verbatim_dialogue(self):
  image=asset('p1','image',voiceAssetId='voice');voice=asset('voice','audio')
  original='subject_definitions:\n<Subject 1>: <Picture 1> 使用 <Audio 1>。\ndetailed_description:\n<Subject 1>: <d>请念出文字 <Audio 1>。</d>'
  compiled=features.voice_prompt(original,[image],[voice],1)
  self.assertIn('<Picture 1> 使用 <Audio 2>',compiled)
  self.assertTrue(compiled.endswith('<d>请念出文字 <Audio 1>。</d>'))
 def test_missing_binding_and_native_limit(self):
  image=asset('p','image',voiceAssetId='v')
  with self.assertRaisesRegex(ValueError,'不存在'):features.effective_assets({'assets':[image]},{'id':'s','mode':'reference'})
  audios=[asset(str(i),'audio') for i in range(4)]+[asset('v','audio')]
  with self.assertRaisesRegex(ValueError,'最多'):features.effective_assets({'assets':[image]+audios},{'id':'s','mode':'reference'})
 def test_same_character_in_another_shot_keeps_voice(self):
  first=asset('p1','image',sourceAssetId='library-character',voiceAssetId='v')
  second=asset('p2','image',sourceAssetId='library-character');second['shotId']='s2'
  voice=asset('v','audio',voiceOnly=True)
  effective=features.effective_assets({'assets':[first,second,voice]},{'id':'s2','mode':'reference'})
  self.assertEqual(effective[0]['id'],'p2');self.assertEqual(effective[0]['voiceAssetId'],'v')
  self.assertEqual(effective[1]['id'],'v')
 def test_keyframes_exact_timing_and_context(self):
  state={'assets':[asset('k','image',keyframeOnly=True)]}
  shot={'id':'s','seconds':8,'keyframes':[{'id':'1','seconds':2.5,'assetId':'k'}]}
  plan=features.keyframe_plan(state,shot,22)
  self.assertEqual(plan[0]['frame'],82)
  self.assertEqual(shot['keyframes'][0]['seconds'],2.5)
 def test_keyframe_conflict_and_disabled_draft(self):
  state={'assets':[asset('k','image')]};shot={'id':'s','seconds':3,'keyframes':[{'seconds':2,'assetId':'k'},{'seconds':2.001,'assetId':'k'}]}
  with self.assertRaisesRegex(ValueError,'同一个'):features.keyframe_plan(state,shot)
  shot['keyframes']=[{'seconds':99,'assetId':'k','enabled':False}]
  self.assertEqual(features.keyframe_plan(state,shot),[])
  shot['keyframes'][0]['enabled']=True
  with self.assertRaisesRegex(ValueError,'超出'):features.keyframe_plan(state,shot)
 def test_multiframe_matches_native_workflow_chain(self):
  state={'assets':[asset('p2','image'),asset('p3','image'),asset('p4','image')]}
  shot={'id':'s','seconds':8,'prompt':'original','keyframes':[{'seconds':5,'assetId':'p4'},{'seconds':1.5,'assetId':'p2'},{'seconds':3,'assetId':'p3'}]}
  original=[['embedding',{'minimax_refs':['original-audio-reference']}]];latent=object();vae=object();calls=[]
  class AddGuide:
   @staticmethod
   def execute(**kwargs):
    calls.append(kwargs)
    previous=kwargs['positive'];conditions={**previous[0][1],'minimax_keyframes':list(previous[0][1].get('minimax_keyframes',[]))+[{'resolved_frame_index':kwargs['frame_idx']}]}
    return types.SimpleNamespace(result=([['embedding',conditions]],))
  native=types.ModuleType('comfy_extras.nodes_minimax_h3');native.MiniMaxH3AddGuide=AddGuide
  package=types.ModuleType('comfy_extras');package.__path__=[]
  with patch.dict(sys.modules,{'comfy_extras':package,'comfy_extras.nodes_minimax_h3':native}):
   result=features.apply_keyframes(original,latent,state,shot,vae,lambda a:a['id'])
  self.assertEqual([c['frame_idx'] for c in calls],[36,72,120])
  self.assertEqual([c['image'] for c in calls],['p2','p3','p4'])
  self.assertTrue(all(c['latent'] is latent and c['vae'] is vae for c in calls))
  self.assertIs(calls[0]['positive'],original)
  self.assertEqual(len(calls[1]['positive'][0][1]['minimax_keyframes']),1)
  self.assertEqual(len(result[0][1]['minimax_keyframes']),3)
  self.assertEqual(result[0][1]['minimax_refs'],['original-audio-reference'])
  self.assertNotIn('minimax_keyframes',original[0][1]);self.assertEqual(shot['prompt'],'original')
 def test_multiframe_empty_does_not_import_or_change_conditions(self):
  original=[['embedding',{}]]
  self.assertIs(features.apply_keyframes(original,None,{},dict(seconds=8),None,None),original)
if __name__=='__main__':unittest.main()

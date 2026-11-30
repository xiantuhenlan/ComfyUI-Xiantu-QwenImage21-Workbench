import asyncio
import copy
import importlib.util
import json
import logging
from pathlib import Path
import sys
import tempfile
import threading
import types
import unittest
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('queue_module',ROOT/'director_queue.py')
q=importlib.util.module_from_spec(spec);spec.loader.exec_module(q)

def job(sid,previous=''):
 state={'activeShotId':sid,'shots':[{'id':sid,'previousOutput':None}],'assets':[]}
 graph={'output':{'1':{'class_type':'XiantuVideoEditorWorkbench','inputs':{'editor_state':json.dumps(state)}},'2':{'class_type':'XiantuVideoLatentCacheLoad','inputs':{'previous_output':'','target_latent':['1',1]}}}}
 return {'shotId':sid,'title':sid,'previousShotId':previous,'graph':graph,'run':{'directorId':'1','inputs':{},'outputs':[{'nodeId':'9','stage':'before'}]}}

class StoreTests(unittest.TestCase):
 def test_roundtrip_and_immutable_snapshot(self):
  jobs=[job('a'),job('b','a')];task=q.new_task('owner',jobs);jobs[0]['graph']['output'].clear()
  self.assertTrue(task['jobs'][0]['graph']['output'])
  with tempfile.TemporaryDirectory() as d:
   store=q.TaskStore(d);store.write(task);self.assertEqual(store.read(task['id']),task)
   self.assertIsNone(store.latest('other'));self.assertEqual(store.latest('owner')['id'],task['id'])
 def test_previous_output_version(self):
  a=job('a');a.update(status='done',records=[{'filename':'a-before.mp4','stage':'before'},{'filename':'a-after.mp4','stage':'after'}])
  b=job('b','a');graph=q.bind_previous(b,[a]);s=json.loads(graph['output']['1']['inputs']['editor_state'])
  self.assertEqual(s['shots'][0]['previousOutput']['filename'],'a-after.mp4')
  self.assertEqual(json.loads(graph['output']['2']['inputs']['previous_output'])['filename'],'a-after.mp4')
  self.assertIsNone(json.loads(b['graph']['output']['1']['inputs']['editor_state'])['shots'][0]['previousOutput'])
  with self.assertRaises(ValueError):q.bind_previous(b,[])
 def test_only_bound_readable_videos(self):
  history={'outputs':{'9':{'video':[{'filename':'valid.mp4'},{'filename':'missing.mp4'}]},'8':{'video':{'filename':'other.mp4'}}}}
  result=q.extract_records(history,[{'nodeId':'9','stage':'before'}],lambda r:r['filename']=='valid.mp4')
  self.assertEqual([r['filename'] for r in result],['valid.mp4']);self.assertEqual(result[0]['stage'],'before')
 def test_restart_is_not_auto_sampling(self):
  with tempfile.TemporaryDirectory() as d:
   store=q.TaskStore(d);manager=q.QueueManager(store,object());task=q.new_task('o',[job('a')]);store.write(task)
   self.assertEqual(manager.recover(task)['status'],'interrupted');self.assertFalse(manager.workers)
 def test_stop_never_interrupts_a_neighbouring_prompt(self):
  calls=[];deleted=[]
  queue=types.SimpleNamespace(mutex=threading.RLock(),currently_running={1:(0,'foreign')},
     delete_queue_item=lambda predicate:deleted.append(predicate((0,'own'))))
  with tempfile.TemporaryDirectory() as d:
   manager=q.QueueManager(q.TaskStore(d),types.SimpleNamespace(prompt_queue=queue));task=q.new_task('o',[job('a')])
   task['jobs'][0].update(status='running',promptId='own')
   nodes=types.ModuleType('nodes');nodes.interrupt_processing=lambda:calls.append(True)
   old=sys.modules.get('nodes');sys.modules['nodes']=nodes
   try:
    manager.stop(task);self.assertFalse(calls);self.assertEqual(deleted,[True])
    queue.currently_running[2]=(0,'own');manager.stop(task);self.assertEqual(calls,[True])
   finally:
    if old is None:sys.modules.pop('nodes',None)
    else:sys.modules['nodes']=old
 def test_downstream_terminal_preferred_over_ic_intermediate(self):
  j=job('a');j['records']=[{'filename':'final.mp4','stage':'after','sourceNodeId':'5'},{'filename':'ic.mp4','stage':'after','sourceNodeId':'99'}]
  j['run']['inputs']['prompt']={'99':{'inputs':{}},'5':{'inputs':{'images':['99',0]}}}
  self.assertEqual(q.preferred_record(j)['filename'],'final.mp4')

class AsyncTests(unittest.IsolatedAsyncioTestCase):
 async def test_native_validate_old_and_new_signatures(self):
  for modern in [False,True]:
   execution=types.ModuleType('execution')
   if modern:
    async def validate(prompt_id,prompt,partial):return True,None,['9'],{}
    execution.SENSITIVE_EXTRA_DATA_KEYS=['secret']
   else:
    def validate(prompt):return True,None,['9'],{}
   execution.validate_prompt=validate
   old=sys.modules.get('execution');sys.modules['execution']=execution
   try:
    queue=types.SimpleNamespace(items=[],put=lambda item:queue.items.append(item))
    server=types.SimpleNamespace(number=1,prompt_queue=queue,trigger_on_prompt=lambda data:data)
    with tempfile.TemporaryDirectory() as d:
     manager=q.QueueManager(q.TaskStore(d),server);task=q.new_task('o',[job('a')]);j=task['jobs'][0]
     await manager.submit(task,j,j['graph'])
     self.assertEqual(len(queue.items[0]),6 if modern else 5)
     self.assertTrue(j['actualInputSha256']);self.assertTrue(j['promptId'])
   finally:
    if old is None:sys.modules.pop('execution',None)
    else:sys.modules['execution']=old
 async def test_closed_browser_driver_continues_and_resume_skips_done(self):
  class FakeQueue:
   def __init__(self):self.history={}
   def get_history(self,pid):return {pid:self.history[pid]} if pid in self.history else {}
   def get_current_queue(self):return [],[]
  queue=FakeQueue();server=types.SimpleNamespace(prompt_queue=queue)
  with tempfile.TemporaryDirectory() as d:
   class Manager(q.QueueManager):
    async def submit(self,task,j,graph):
     j['promptId']=j['shotId'];j['status']='running';j['run']['inputs']['prompt']=copy.deepcopy(graph['output'])
     queue.history[j['shotId']]={'status':{'status_str':'success'},'outputs':{'9':{'videos':[{'filename':j['shotId']+'.mp4'}]}}}
    def resolve(self,record):return True
   manager=Manager(q.TaskStore(d),server);task=q.new_task('o',[job('a'),job('b','a')]);await manager.drive(task)
   self.assertEqual(task['status'],'done');self.assertTrue(all(j['status']=='done' for j in task['jobs']))
   self.assertEqual(json.loads(task['jobs'][1]['run']['inputs']['prompt']['2']['inputs']['previous_output'])['filename'],'a.mp4')
   first_id=task['jobs'][0]['promptId'];task['jobs'][1]['status']='pending';await manager.drive(task)
   self.assertEqual(task['jobs'][0]['promptId'],first_id)
class Errors(unittest.IsolatedAsyncioTestCase):
 async def test_kernel_error_logged_once_and_details_preserved(self):
  messages=[['execution_start',{'prompt_id':'own'}],['execution_error',{'node_id':'280','node_type':'MiniMaxH3MemoryEfficientSageAttentionPatch','exception_message':'sageattention is not new enough\n','traceback':['CORE ORIGINAL TRACEBACK']}]]
  graph={'output':{}}
  job={'shotId':'1','title':'第一镜','graph':graph,'run':{'outputs':[]}}
  class Manager(q.QueueManager):
   async def submit(self,task,job,graph):job.update(promptId='own',status='running')
  queue=types.SimpleNamespace(get_history=lambda pid:{pid:{'status':{'status_str':'error','messages':messages},'outputs':{}}})
  with tempfile.TemporaryDirectory() as directory:
   manager=Manager(q.TaskStore(directory),types.SimpleNamespace(prompt_queue=queue))
   task=q.new_task('owner',[job])
   with self.assertLogs(q.LOG,logging.ERROR) as capture:await manager.drive(task)
   self.assertEqual(task['status'],'error')
   self.assertEqual(task['error'],'节点 280 · MiniMaxH3MemoryEfficientSageAttentionPatch：sageattention is not new enough')
   self.assertEqual(len(capture.records),1)
   self.assertIsNone(capture.records[0].exc_info)
   self.assertNotIn('CORE ORIGINAL TRACEBACK',capture.output[0])
   self.assertEqual(manager.store.read(task['id'])['jobs'][0]['errorDetails'],messages)
   self.assertNotIn('errorDetails',manager.snapshot(task)['jobs'][0])

 def test_single_shot_batch_progress_and_output_version(self):
  job={'shotId':'3','title':'第三镜','graph':{'output':{}},'run':{'outputs':[],'inputs':{'prompt':{}}}}
  task=q.new_task('owner',[job],batch={'index':2,'total':100})
  task['jobs'][0].update(status='done',records=[{'filename':'before.mp4','stage':'before'},{'filename':'after.mp4','stage':'after'}])
  with tempfile.TemporaryDirectory() as directory:
   snapshot=q.QueueManager(q.TaskStore(directory),None).snapshot(task)
   self.assertEqual((snapshot['batchIndex'],snapshot['batchTotal']),(2,100))
   self.assertEqual(snapshot['jobs'][0]['preferredOutput']['filename'],'after.mp4')
   self.assertNotIn('graph',snapshot['jobs'][0])


if __name__=='__main__':unittest.main()

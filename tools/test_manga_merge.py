"""CPU-only regression of the actual merge route; no ComfyUI server/model launch."""
import ast
import asyncio
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import types
import unittest
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'local_image_import.py'

class MergeTests(unittest.TestCase):
 def test_copy_selected_stage_without_rescale_or_reencode(self):
  tree = ast.parse(SOURCE.read_text('utf-8'))
  route = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == 'video_editor_merge')
  route.decorator_list = []
  ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
  with tempfile.TemporaryDirectory(prefix='xiantu-merge-regression-') as directory:
   output_root = Path(directory)
   files = []
   for stage,size in [('before','320x180'),('after','640x360')]:
    for index,color in enumerate(['red','blue']):
     target = output_root / stage / f'{index+1}.mp4';target.parent.mkdir(exist_ok=True)
     subprocess.run([ffmpeg,'-y','-f','lavfi','-i',f'color=c={color}:s={size}:r=24:d=0.25',
      '-f','lavfi','-i','sine=frequency=400:sample_rate=48000:duration=0.25',
      '-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac',str(target)],check=True,capture_output=True)
     files.append(target)
   calls=[]
   def run(command,**kwargs):
    calls.append(command)
    return subprocess.run(command,**kwargs)
   namespace={'asyncio':asyncio,'Path':Path,'folder_paths':types.SimpleNamespace(get_output_directory=lambda:directory),
    'shutil':types.SimpleNamespace(which=lambda _:ffmpeg),'tempfile':tempfile,
    'subprocess':types.SimpleNamespace(run=run,SubprocessError=subprocess.SubprocessError),
    'web':types.SimpleNamespace(json_response=lambda value:value),
    '_error':lambda message,**kwargs:dict(error=message,**kwargs)}
   exec(compile(ast.fix_missing_locations(ast.Module(body=[route],type_ignores=[])),str(SOURCE),'exec'),namespace)
   class Request:
    def __init__(self,payload):self.payload=payload
    async def json(self):return self.payload
   for stage,expected_size in [('before',(320,180)),('after',(640,360))]:
    selected=[dict(filename=f'{i}.mp4',subfolder=stage,stage=stage) for i in (1,2)]
    response=asyncio.run(namespace['video_editor_merge'](Request(dict(videos=selected,stage=stage))))
    self.assertNotIn('error',response)
    self.assertTrue(response['subfolder'].endswith('放大前' if stage=='before' else '放大后'))
    target=output_root/response['subfolder']/response['filename'];self.assertTrue(target.is_file())
    command=calls[-1]
    self.assertEqual(command[command.index('-c')+1],'copy')
    for forbidden in ['-vf','-filter_complex','-c:v','-c:a','-ar','-fflags','-avoid_negative_ts']:
     self.assertNotIn(forbidden,command)
    def decode(file):
     reader=imageio_ffmpeg.read_frames(str(file),pix_fmt='rgb24',output_params=['-vsync','0']);meta=next(reader);frames=[hashlib.sha256(frame).hexdigest() for frame in reader];return meta,frames
    meta,actual=decode(target);self.assertEqual(meta['size'],expected_size)
    original=decode(output_root/stage/'1.mp4')[1]+decode(output_root/stage/'2.mp4')[1]
    self.assertEqual(actual,original,'decoded pixels and frame order must be byte-for-byte unchanged')
    self.assertEqual(len(actual),12)
   self.assertNotEqual((output_root/'短剧-漫剧/合并成品/放大前/成品-001.mp4').read_bytes(),
                       (output_root/'短剧-漫剧/合并成品/放大后/成品-001.mp4').read_bytes())
 def test_legacy_timeline_renderer_remains_unchanged(self):
  source=SOURCE.read_text('utf-8');start=source.index('def _render_video_editor_timeline')
  body=source[start:source.index('@PromptServer.instance.routes.post("/xiantu/video-editor/merge")',start)]
  self.assertNotIn('if stage in',body)
  self.assertIn('"剪辑成品-',body)

if __name__=='__main__':unittest.main()

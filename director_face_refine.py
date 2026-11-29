"""Plugin-owned tracked H3 crop refinement. No third-party node imports."""
from __future__ import annotations
import json
import logging
import math
import numpy as np
import torch
import torch.nn.functional as F
from . import video_postprocess as tracking

LOG = logging.getLogger(__name__)


def window_spans(length, chunk=73, overlap=22):
    if length <= 0: return []
    spans=[]; start=0
    while start < length:
        end=min(length, start+chunk); spans.append((start,end))
        if end == length: break
        start=end-overlap
    return spans


def feather(height, width, device, dtype):
    y=torch.linspace(-1,1,height,device=device,dtype=dtype)[:,None]
    x=torch.linspace(-1,1,width,device=device,dtype=dtype)[None,:]
    return (1-(x.square()+y.square()).sqrt()).clamp(0,1).mul(4).clamp(0,1)[...,None]


def unpack(value):
    return value.result if hasattr(value,'result') else value


class XiantuH3TrackedFaceRefine:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required':{'images':('IMAGE',),'model':('MODEL',),'clip':('CLIP',),'vae':('VAE',),
                            'settings':('STRING',{'default':'{}'}),'editor_state':('STRING',{'default':'{}'}),
                            'seed':('INT',{'default':0,'min':0,'max':0xffffffffffffffff})}}
    RETURN_TYPES=('IMAGE','STRING')
    RETURN_NAMES=('修复后画面','处理报告')
    FUNCTION='run'
    CATEGORY='闲兔/视频编辑/修复'

    def run(self,images,model,clip,vae,settings='{}',editor_state='{}',seed=0):
        config=json.loads(settings)
        if not config.get('enabled'): return images,'H3 人脸修复未启用'
        from comfy_extras.nodes_minimax_h3 import MiniMaxH3ReferenceToVideo, _empty_av_latent
        from comfy_extras.nodes_custom_sampler import BasicGuider, BasicScheduler, KSamplerSelect, RandomNoise, SamplerCustomAdvanced
        from comfy.nested_tensor import NestedTensor
        from comfy.utils import ProgressBar
        import comfy.model_management as management
        from .video_editor import _load_image
        frame_count,height,width,_=images.shape
        LOG.info('[闲兔漫剧] H3 修脸：开始跟踪检测，%d 帧，原画布 %dx%d',frame_count,width,height)
        detector=tracking._load_yolo(tracking.FACE_MODEL_PATH,'人脸检测')
        detections=[]; progress=ProgressBar(1000)
        confidence=float(config.get('confidence',.25))
        for i in range(frame_count):
            management.throw_exception_if_processing_interrupted()
            frame=np.clip(images[i].detach().cpu().numpy()[...,:3]*255,0,255).astype(np.uint8)
            detections.append(tracking._boxes(detector,frame,confidence,imgsz=1280,max_det=100))
            if (i+1)%24==0 or i+1==frame_count:LOG.info('[闲兔漫剧] 人脸跟踪检测 %d/%d 帧',i+1,frame_count)
            progress.update_absolute(round(180*(i+1)/frame_count))
        tracks=tracking._track_boxes(detections)
        tracks=[t for t in tracks if len(t['boxes'])>=min(2,frame_count)]
        tracks.sort(key=lambda t:(min(t['boxes']),t['boxes'][min(t['boxes'])][0]))
        if config.get('target')=='主要人物' and tracks:
            tracks=[max(tracks,key=lambda t:sum((b[2]-b[0])*(b[3]-b[1]) for b in t['boxes'].values()))]
        tracks=tracks[:int(config.get('maxFaces',4))]
        if not tracks: return images,'没有检测到可修复的人脸，原画面保持不变'
        state=json.loads(editor_state); by_id={str(a.get('id')):a for a in state.get('assets',[])}
        refs=config.get('referenceIds') or {}
        size=int(config.get('canvas',512)); size=max(256,round(size/32)*32)
        steps=int(config.get('steps',4)); strength=float(config.get('strength',.48))
        result=images.clone(); repaired_count=0
        for ti,track in enumerate(tracks):
            boxes=tracking._smooth_track(track,frame_count)
            if not boxes: continue
            start,end=min(boxes),max(boxes)+1
            crops=[]; locations=[]
            for fi in range(start,end):
                x1,y1,x2,y2=tracking._expanded_square(boxes[fi],width,height,1.8)
                x2=max(x1+1,x2);y2=max(y1+1,y2)
                crop=images[fi:fi+1,y1:y2,x1:x2,:3].movedim(-1,1)
                crops.append(F.interpolate(crop.float(),size=(size,size),mode='bilinear',align_corners=False).movedim(1,-1).cpu())
                locations.append((x1,y1,x2,y2))
            sequence=torch.cat(crops)
            reference_id=str(refs.get(str(ti+1)) or '')
            reference=by_id.get(reference_id) if reference_id else None
            if reference_id and not reference: raise ValueError(f'人脸 {ti+1} 的身份参考图已不存在，请重新选择或取消绑定。')
            identity=_load_image(reference) if reference else sequence[:1]
            prompt=('在输入连续裁脸画面的基础上，仅恢复面部五官与皮肤细节；保持每帧原有的动作、表情、口型、朝向及光影，不新增动作。'
                    '人物面部身份、五官和发型参考 <Picture 1>，只参考身份，不复制参考图固定表情或姿势。')
            # Identity/text encoding is constant for this track. Do it once;
            # each window starts from its own encoded source motion below.
            positive,_=unpack(MiniMaxH3ReferenceToVideo.execute(clip=clip,vae=vae,prompt=prompt,
                width=size,height=size,length=5,ref_images={'ref_image_0':identity}))
            spans=window_spans(len(sequence)); accumulated=torch.zeros_like(sequence); weights=torch.zeros((len(sequence),1,1,1))
            for wi,(ws,we) in enumerate(spans):
                management.throw_exception_if_processing_interrupted()
                crop=sequence[ws:we]
                padded=max(5,len(crop))
                while padded%17!=5:padded+=1
                crop=crop[torch.arange(padded).clamp(max=len(crop)-1)]
                LOG.info('[闲兔漫剧] H3 修脸 %d/%d · 窗口 %d/%d · 帧 %d–%d · %d 步 · %dx%d',ti+1,len(tracks),wi+1,len(spans),start+ws,start+we,steps,size,size)
                latent,_=_empty_av_latent(size,size,padded)
                LOG.info('[闲兔漫剧] H3 修脸：编码连续裁脸窗口')
                encoded=vae.encode(crop)
                audio=latent['samples'].tensors[1]
                latent={**latent,'samples':NestedTensor((encoded,audio)),
                        'noise_mask':NestedTensor((torch.ones_like(encoded),torch.zeros_like(audio)))}
                sigmas=unpack(BasicScheduler.execute(model,'simple',steps,strength))[0]
                guider=unpack(BasicGuider.execute(model,positive))[0]
                sampler=unpack(KSamplerSelect.execute('euler'))[0]
                noise=unpack(RandomNoise.execute((int(seed)+ti*1009+wi)&0xffffffffffffffff))[0]
                sampled=unpack(SamplerCustomAdvanced.execute(noise,guider,sampler,sigmas,latent))[0]
                LOG.info('[闲兔漫剧] H3 修脸：解码窗口并羽化贴回原画布')
                refined=vae.decode(sampled['samples'].tensors[0])[:we-ws,...,:3].detach().cpu().float()
                if len(refined)<we-ws:raise ValueError('H3 修脸解码帧数不足，未拼接不完整结果。')
                w=torch.ones((we-ws,1,1,1))
                if wi>0:
                    overlap=spans[wi-1][1]-ws
                    w[:overlap]=torch.linspace(1/(overlap+1),overlap/(overlap+1),overlap).view(-1,1,1,1)
                if wi+1<len(spans):
                    overlap=we-spans[wi+1][0]
                    w[-overlap:]*=torch.linspace(overlap/(overlap+1),1/(overlap+1),overlap).view(-1,1,1,1)
                accumulated[ws:we]+=refined*w;weights[ws:we]+=w
                progress.update_absolute(180+round(750*(ti+(wi+1)/len(spans))/len(tracks)))
            repaired=accumulated/weights.clamp_min(1e-6)
            for offset,(x1,y1,x2,y2) in enumerate(locations):
                fi=start+offset
                patch=F.interpolate(repaired[offset:offset+1].movedim(-1,1),size=(y2-y1,x2-x1),mode='bilinear',align_corners=False).movedim(1,-1)[0].to(result.device,result.dtype)
                mask=feather(y2-y1,x2-x1,result.device,result.dtype)*float(config.get('blend',.85))
                source=result[fi,y1:y2,x1:x2,:3]
                result[fi,y1:y2,x1:x2,:3]=source*(1-mask)+patch*mask
                repaired_count+=1
        progress.update_absolute(1000)
        report=f'H3 连续裁脸修复 {len(tracks)} 人 / {repaired_count} 帧；原尺寸 {width}×{height}、帧数 {frame_count}、音频保持原路线'
        LOG.info('[闲兔漫剧] %s',report)
        return result.clamp(0,1),report

NODE_CLASS_MAPPINGS={'XiantuH3TrackedFaceRefine':XiantuH3TrackedFaceRefine}
NODE_DISPLAY_NAME_MAPPINGS={'XiantuH3TrackedFaceRefine':'闲兔｜H3 连续裁脸修复'}

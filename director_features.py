"""Optional manga authoring metadata; native H3 still owns conditioning/sampling."""
from __future__ import annotations
import copy
import math
import re


def role_key(asset):
    for key in ('sourceAssetId','sourceContentHash','contentHash','sourcePath'):
        if asset.get(key): return (key,str(asset[key]))
    if asset.get('serverName'):
        return ('file',str(asset.get('sourceType') or 'input'),str(asset.get('subfolder') or ''),str(asset['serverName']))
    return ('id',str(asset.get('id')))


def effective_assets(state, shot):
    assets = [a for a in state.get('assets', []) if isinstance(a, dict)]
    result = [a for a in assets if not a.get('voiceOnly') and not a.get('keyframeOnly') and
              (str(a.get('shotId', '')) == str(shot['id']) or (shot.get('mode') == 'reference' and a.get('global')))]
    if shot.get('mode') != 'reference':
        return result
    # Shot-local copies of the same project/library character share its voice.
    # Match stable asset/file identity, never aliases or visible shot numbers.
    voices = {role_key(a):str(a['voiceAssetId']) for a in assets if a.get('voiceAssetId')}
    result = [{**a,'voiceAssetId':voices[role_key(a)]} if not a.get('voiceAssetId') and role_key(a) in voices else a for a in result]
    by_id = {str(a.get('id')): a for a in assets}
    for character in list(result):
        voice_id = str(character.get('voiceAssetId') or '')
        if not voice_id:
            continue
        voice = by_id.get(voice_id)
        if not voice or not str(voice.get('type', '')).startswith('audio/'):
            raise ValueError(f"角色“{character.get('alias') or character.get('name')}”绑定的音色素材不存在，请重新选择或取消绑定。")
        if all(str(a.get('id')) != voice_id for a in result):
            result.append({**voice, '_boundVoice': True})
    if any(a.get('voiceAssetId') for a in result):
        for kind, maximum in [('image', 9), ('video', 3), ('audio', 3)]:
            if sum(str(a.get('type', '')).startswith(kind + '/') for a in result) > maximum:
                raise ValueError(f'H3 原生接口最多接收 {maximum} 个{kind}参考（包括绑定音色），请调整当前分镜素材。')
    return result


def voice_prompt(prompt, images, audios, video_audio_count=0):
    """Label audio after video soundtracks, exactly as native Ref2VA tokenization."""
    if not any(a.get('voiceAssetId') for a in images):
        return prompt
    labels = {str(a.get('id')): f'<Audio {video_audio_count + i + 1}>' for i, a in enumerate(audios)}
    # The editor's authored Audio tags count standalone audio; native H3 emits
    # video soundtrack tags first. Remap once, only in this optional compilation.
    if video_audio_count:
        parts = re.split(r'(<d>[\s\S]*?</d>)', prompt, flags=re.I)
        prompt = ''.join(part if index % 2 else re.sub(
            r'<\s*Audio\s+(\d+)\s*>', lambda m: f'<Audio {int(m[1]) + video_audio_count}>', part, flags=re.I)
            for index, part in enumerate(parts))
    for i, image in enumerate(images):
        voice_id = str(image.get('voiceAssetId') or '')
        if not voice_id:
            continue
        tag = labels.get(voice_id)
        if not tag:
            raise ValueError('绑定音色没有进入当前分镜的实际音频条件。')
        picture = f'<Picture {i + 1}>'
        mentions = rf'<\s*Picture\s+{i + 1}\s*>|(?:参考图片|参考图|图片)\s*{i + 1}(?!\d)'
        # Prefer the character definition, not an earlier picture list. Do not
        # insert reference labels into dialogue spoken verbatim by a character.
        dialogue = [(m.start(), m.end()) for m in re.finditer(r'<d>.*?</d>', prompt, re.I | re.S)]
        matches = [m for m in re.finditer(mentions, prompt, re.I)
                   if not any(start <= m.start() < end for start, end in dialogue)]
        section = re.search(r'(?:^|\n)\s*(?:subject_definitions|人物定义|主体定义)\s*[:：]', prompt, re.I)
        section_end = len(prompt)
        if section:
            end = re.search(r'\n\s*(?:summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music|内容概述|保留度分析)\s*[:：]', prompt[section.end():], re.I)
            if end: section_end = section.end() + end.start()
        definition_matches = [m for m in matches if section and section.end() <= m.start() < section_end]
        candidates = definition_matches or matches
        # Chinese labels can already be followed by their canonical Picture tag.
        # Prefer that tag so we neither duplicate it nor leave a stale voice link.
        match = next((m for m in candidates if m[0].startswith('<')), next(iter(candidates), None))
        if match:
            # An existing explicit association for this picture must follow the
            # saved binding. Keep every other character's audio label untouched.
            line_end = prompt.find('\n', match.end())
            line_end = len(prompt) if line_end < 0 else line_end
            following = prompt[match.end():line_end]
            next_role = re.search(r'<\s*(?:Picture|Subject)\s+\d+\s*>|(?:参考图片|参考图|图片)\s*\d+|<d>', following, re.I)
            limit = next_role.start() if next_role else len(following)
            audio = re.search(r'<\s*Audio\s+\d+\s*>', following[:limit], re.I)
            if audio:
                start, end = match.end() + audio.start(), match.end() + audio.end()
                prompt = prompt[:start] + tag + prompt[end:]
            else:
                label = match[0] if match[0].startswith('<') else match[0] + ' ' + picture
                prompt = prompt[:match.start()] + label + ' ' + tag + prompt[match.end():]
        else:
            prompt += '\n' + picture + ' ' + tag
    return prompt


def keyframe_plan(state, shot, context_frames=0):
    assets = {str(a.get('id')): a for a in state.get('assets', []) if isinstance(a, dict)}
    duration = float(shot.get('seconds') or 5)
    visible = max(1, round(duration * 24))
    seen = set()
    output = []
    for item in shot.get('keyframes') or []:
        if item.get('enabled', True) is False:
            continue
        second = float(item.get('seconds', 0))
        if not math.isfinite(second) or second < 0 or second >= duration:
            raise ValueError(f'关键帧 {second} 秒超出分镜可见区间 0–{duration} 秒；请修改时间或取消勾选，草稿不会删除。')
        frame = min(visible - 1, round(second * 24)) + int(context_frames)
        if frame in seen:
            raise ValueError('两个关键帧落在同一个 24 FPS 采样帧，请调整时间。')
        seen.add(frame)
        asset = assets.get(str(item.get('assetId')))
        if not asset or not str(asset.get('type', '')).startswith('image/'):
            raise ValueError('关键帧图片不存在，请重新上传或选择。')
        output.append({'id': str(item.get('id', '')), 'seconds': second, 'frame': frame, 'asset': copy.deepcopy(asset)})
    return sorted(output, key=lambda item: item['frame'])


def apply_keyframes(positive, latent, state, shot, vae, load_image, context_frames=0):
    plan = keyframe_plan(state, shot, context_frames)
    if not plan:
        return positive
    from comfy_extras.nodes_minimax_h3 import MiniMaxH3AddGuide
    existing = {int(k['resolved_frame_index']) for k in positive[0][1].get('minimax_keyframes', [])}
    for item in plan:
        if item['frame'] in existing:
            raise ValueError(f"{item['seconds']} 秒关键帧与已有首尾帧条件重合，请调整时间。")
        positive = MiniMaxH3AddGuide.execute(positive=positive, latent=latent, vae=vae,
                                           image=load_image(item['asset']), frame_idx=item['frame']).result[0]
    return positive

export const CREATION_COLUMN = "角色音色与关键帧（自动保存）";

export function isAudioLibraryAsset(asset) {
    const mime = String(asset.mimeType || asset.type || "").toLowerCase();
    if (mime.startsWith("audio/")) return true;
    if (mime.startsWith("image/") || mime.startsWith("video/")) return false;
    return /\.(wav|mp3|flac|m4a|ogg|aac|wma|opus|aiff?)$/i.test(String(asset.filename || asset.relativePath || asset.name || ""));
}

export function roleKey(asset) {
    for (const key of ["sourceAssetId", "sourceContentHash", "contentHash", "sourcePath"]) if (asset[key]) return JSON.stringify([key, String(asset[key])]);
    return JSON.stringify(asset.serverName ? ["file", asset.sourceType || "input", asset.subfolder || "", asset.serverName] : ["id", String(asset.id)]);
}

export function roleVoiceId(asset, all) {
    return String(asset.voiceAssetId || all.find(a => a.voiceAssetId && roleKey(a) === roleKey(asset))?.voiceAssetId || "");
}

export function orderTerminalVideos(records, nodes = {}) {
    const memo = new Map();
    const depth = (id, path = new Set()) => {
        id = String(id); if (memo.has(id)) return memo.get(id); if (path.has(id)) return 0;
        const next = new Set(path); next.add(id);
        const value = 1 + Math.max(0, ...Object.values(nodes[id]?.inputs || {}).filter(v => Array.isArray(v) && v.length === 2).map(v => depth(v[0], next)));
        memo.set(id, value); return value;
    };
    // Prefer the actual downstream terminal, never the largest numeric node ID.
    return [...records].sort((a, b) => depth(a.sourceNodeId) - depth(b.sourceNodeId));
}

export function creationAssets(base, all, shot) {
    base = base.map(a => shot?.mode === "reference" && roleVoiceId(a, all) ? { ...a, voiceAssetId: roleVoiceId(a, all) } : a);
    const ids = new Set(base.map(a => String(a.id)));
    if (shot?.mode === "reference") base.forEach(a => { if (a.voiceAssetId) ids.add(String(a.voiceAssetId)); });
    (shot?.keyframes || []).forEach(k => { if (k.assetId) ids.add(String(k.assetId)); });
    return [...base, ...all.filter(a => ids.has(String(a.id)) && !base.some(b => String(b.id) === String(a.id)))];
}

export function creationArchive(shot, base, all) {
    if (!(shot.keyframes?.length || base.some(a => roleVoiceId(a, all)))) return "";
    return JSON.stringify({ version: 1, keyframes: shot.keyframes || [], assets: creationAssets(base, all, shot).map(({ url, file, ...a }) => a) });
}

export function restoreCreationArchive(raw, shot, makeId) {
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.version !== 1 || !Array.isArray(data.assets)) throw new Error("音色/关键帧附加配置格式无效");
    const ids = new Map(data.assets.map(a => [String(a.id), makeId()]));
    const assets = data.assets.map(a => ({ ...a, id: ids.get(String(a.id)), shotId: shot.id,
        voiceAssetId: a.voiceAssetId ? ids.get(String(a.voiceAssetId)) || String(a.voiceAssetId) : "" }));
    shot.keyframes = (data.keyframes || []).map(k => ({ ...k, id: makeId(), assetId: ids.get(String(k.assetId)) || String(k.assetId) }));
    return assets;
}

export function multiframeTimelineFrames(shot, assets, sourceStart = 0, duration = Number(shot?.seconds || 0)) {
    if (!(duration > 0)) return [];
    const byId = new Map(assets.filter(asset => asset.type?.startsWith("image/")).map(asset => [String(asset.id), asset]));
    return (shot?.keyframes || []).filter(frame => frame.enabled !== false)
        .map(frame => ({ ...frame, seconds: Number(frame.seconds || 0), asset: byId.get(String(frame.assetId)) || null }))
        .filter(frame => Number.isFinite(frame.seconds) && frame.seconds >= sourceStart && frame.seconds < sourceStart + duration)
        .sort((left, right) => left.seconds - right.seconds)
        .map(frame => ({ ...frame, offset: frame.seconds - sourceStart, percent: (frame.seconds - sourceStart) / duration * 100 }));
}

export function mountCreationFeatures({ root, api, getAssets, getShot, getShots, onChange, onError, uploadMedia, makeId, openAudioLibrary, openImageLibrary }) {
    const q = s => root.querySelector(s);
    const button = (text, action) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.onclick = action; return b; };
    const dialog = (title, modifier = "") => {
        const overlay = document.createElement("div"); overlay.className = "xve-creation-shade";
        const panel = document.createElement("section"); panel.className = `xve-creation-dialog${modifier ? " " + modifier : ""}`;
        const header = document.createElement("header"); const heading = document.createElement("b"); heading.textContent = title;
        header.append(heading, button("×", () => overlay.remove()));
        const body = document.createElement("div"); body.className = "xve-creation-body";
        const footer = document.createElement("footer"); panel.append(header, body, footer); overlay.append(panel); root.append(overlay);
        return { body, footer, close: () => overlay.remove() };
    };
    const select = (options, value = "") => {
        const s = document.createElement("select");
        options.forEach(([key, label]) => { const o = document.createElement("option"); o.value = key; o.textContent = label; s.append(o); }); s.value = value; return s;
    };
    const images = () => getAssets().filter(a => a.type?.startsWith("image/"));
    const storedUrl = a => api.apiURL(`/view?${new URLSearchParams({ filename: a.serverName, subfolder: a.subfolder || "", type: a.sourceType || "input" })}`);
    let hoverPreview = null;
    const hideImageHover = () => { hoverPreview?.remove(); hoverPreview = null; };
    const bindImagePreview = image => {
        image.title = "悬停放大，点击查看原图";
        image.classList.add("xve-guide-preview-image");
        image.onmouseenter = () => {
            if (!image.src) return;
            hideImageHover();
            const preview = document.createElement("img"); preview.className = "xve-guide-hover";
            preview.src = image.src; preview.alt = image.alt;
            const bounds = image.getBoundingClientRect();
            const width = Math.min(520, window.innerWidth - 32), height = Math.min(400, window.innerHeight - 32);
            preview.style.left = `${Math.max(16, Math.min(window.innerWidth - width - 16, bounds.left))}px`;
            preview.style.top = `${Math.max(16, bounds.top >= height + 24 ? bounds.top - height - 12 : Math.min(bounds.bottom + 12, window.innerHeight - height - 16))}px`;
            root.append(preview); hoverPreview = preview;
        };
        image.onmouseleave = hideImageHover;
        image.onclick = event => {
            if (!image.src) return;
            event.preventDefault(); event.stopPropagation(); hideImageHover();
            const shade = document.createElement("div"); shade.className = "xve-guide-viewer"; shade.tabIndex = -1;
            const header = document.createElement("header");
            const title = document.createElement("b"); title.textContent = image.alt || "参考帧原图";
            const viewport = document.createElement("div"); viewport.className = "xve-guide-viewer-image";
            const full = document.createElement("img"); full.src = image.src; full.alt = image.alt; viewport.append(full);
            let original = false;
            const zoom = button("原图 1:1", () => { original = !original; viewport.classList.toggle("original", original); zoom.textContent = original ? "适应窗口" : "原图 1:1"; });
            const close = () => { shade.remove(); image.focus?.(); };
            header.append(title, zoom, button("×", close)); shade.append(header, viewport);
            shade.onkeydown = event => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
            root.append(shade); shade.focus();
        };
    };
    const uploadButton = (text, accept, callback) => {
        const input = document.createElement("input"); input.type = "file"; input.accept = accept; input.hidden = true;
        const b = button(text, event => { event.stopPropagation(); if (event.target !== input) input.click(); });
        input.onclick = event => event.stopPropagation();
        input.onchange = async () => {
            const file = input.files?.[0]; if (!file) return;
            b.disabled = true;
            try {
                const stored = await uploadMedia(file);
                const a = { id: makeId(), name: file.name, shotId: "", serverName: stored.name, subfolder: stored.subfolder || "", sourceType: stored.type || "input", type: stored.mimeType || file.type };
                a.url = storedUrl(a); getAssets().push(a); callback(a); onChange();
            } catch (error) { onError(error); }
            finally { b.disabled = false; input.value = ""; }
        };
        b.append(input); return b;
    };
    const bindVoice = asset => {
        const d = dialog(`绑定音色 · ${asset.alias || asset.name}`);
        const controls = document.createElement("div"); controls.className = "xve-creation-row";
        let chosen = roleVoiceId(asset, getAssets());
        const assign = voice => getAssets().filter(a => roleKey(a) === roleKey(asset)).forEach(a => { a.voiceAssetId = voice; });
        const audioSelect = select([]);
        const preview = document.createElement("audio"); preview.controls = true; preview.preload = "metadata";
        const refresh = () => {
            audioSelect.replaceChildren(...select([["", "不绑定音色"], ...getAssets().filter(a => a.type?.startsWith("audio/")).map(a => [a.id, a.alias || a.name])], chosen).children);
            audioSelect.value = chosen;
            const audio = getAssets().find(a => String(a.id) === chosen);
            if (audio) preview.src = audio.url || storedUrl(audio); else preview.removeAttribute("src");
        };
        audioSelect.onchange = () => { chosen = audioSelect.value; refresh(); };
        const hint = document.createElement("p"); hint.textContent = "关联此角色的参考声音；跨分镜保持绑定，生成时作为 H3 音频条件。";
        controls.append(audioSelect, uploadButton("上传音色", "audio/*", a => { a.voiceOnly = true; chosen = a.id; refresh(); }));
        controls.append(button("资产库", () => openAudioLibrary(audio => { chosen = audio.id; refresh(); })));
        d.body.append(hint, controls, preview); refresh();
        d.footer.append(button("取消绑定", () => { assign(""); onChange(); d.close(); }),
            button("取消", d.close), button("确认", () => { assign(chosen); onChange(); d.close(); }));
    };
    const editKeyframes = () => {
        const shot = getShot(); if (!shot) return;
        const draft = structuredClone(shot.keyframes || []); const d = dialog(`多帧参考 · ${shot.title}`, "xve-keyframes-dialog");
        const list = document.createElement("div");
        const hint = document.createElement("p"); hint.textContent = `为每张参考帧设置分镜内时间，范围 0–${shot.seconds} 秒，按 24 FPS 换算；保留原有首尾帧和左侧参考图编号。`;
        const render = () => {
            list.replaceChildren();
            if (!draft.length) {
                const empty = document.createElement("p"); empty.className = "xve-multiframe-empty";
                empty.textContent = "添加参考帧，设置希望画面出现的时间。"; list.append(empty);
            }
            draft.forEach((entry, index) => {
                const row = document.createElement("div"); row.className = "xve-creation-row xve-multiframe-row";
                const enable = document.createElement("input"); enable.type = "checkbox"; enable.title = "启用此参考帧"; enable.checked = entry.enabled !== false; enable.onchange = () => { entry.enabled = enable.checked; };
                const label = document.createElement("b"); label.textContent = `参考帧 ${String(index + 1).padStart(2, "0")}`;
                const position = document.createElement("label"); position.className = "xve-multiframe-time";
                const time = document.createElement("input"); time.type = "number"; time.min = "0"; time.step = "0.1"; time.value = Number(entry.seconds || 0); time.title = "分镜内秒数";
                const frame = document.createElement("small");
                const roundFrame = seconds => { const value = Number(seconds) * 24; return value % 1 === 0.5 ? Math.round(value / 2) * 2 : Math.round(value); };
                const refreshFrame = () => { frame.textContent = `第 ${Math.min(Math.max(1, roundFrame(shot.seconds || 5)) - 1, roundFrame(time.value))} 帧`; };
                time.oninput = () => { entry.seconds = Number(time.value); refreshFrame(); }; refreshFrame();
                position.append(time, document.createTextNode("秒"), frame);
                const preview = document.createElement("img"); const asset = images().find(a => a.id === entry.assetId);
                preview.alt = asset?.alias || asset?.name || "参考帧预览"; if (asset) preview.src = asset.url || storedUrl(asset);
                bindImagePreview(preview);
                const actions = document.createElement("div"); actions.className = "xve-multiframe-actions";
                const remove = button("删除", () => { draft.splice(index, 1); render(); }); remove.className = "xve-multiframe-delete";
                actions.append(uploadButton("上传图片", "image/*", a => { a.keyframeOnly = true; entry.assetId = a.id; render(); }), remove);
                row.append(enable, label, position, preview, actions); list.append(row);
            });
        };
        const tools = document.createElement("div"); tools.className = "xve-multiframe-actions";
        tools.append(button("＋ 添加参考帧", () => { draft.push({ id: makeId(), seconds: 0, assetId: "", enabled: true }); render(); }),
            button("资产库", () => openImageLibrary(selected => {
                for (const asset of selected) draft.push({ id: makeId(), seconds: 0, assetId: asset.id, enabled: true });
                render();
            })));
        d.body.append(hint, list, tools);
        d.footer.append(button("取消", d.close), button("确认", () => { shot.keyframes = draft; onChange(); d.close(); })); render();
    };
    const anchorButton = button("多帧参考", editKeyframes); anchorButton.dataset.creationKeyframes = "";
    q("[data-face-repair]")?.after(anchorButton);
    return { bindVoice, editKeyframes, bindImagePreview, hideImageHover };
}

export function injectH3FaceRefinement(prompt, directorId, settings, state, seed) {
    if (!settings.enabled || settings.method !== "h3") return prompt;
    // The execution state contains this job's single shot. Never reuse a global face mapping.
    const scopedSettings = { ...settings, referenceIds: { ...(state.shots?.[0]?.faceReferenceIds || {}) } };
    const nodes = prompt.output; const workbench = nodes[String(directorId)];
    const link = name => workbench.inputs[name];
    const belongs = (id, seen = new Set()) => {
        id = String(id); if (id === String(directorId)) return true; if (seen.has(id)) return false; seen.add(id);
        return Object.values(nodes[id]?.inputs || {}).some(v => Array.isArray(v) && v.length === 2 && belongs(v[0], seen));
    };
    const samplers = Object.entries(nodes).filter(([id, n]) => n.class_type === "SamplerCustomAdvanced" && belongs(id));
    const guider = nodes[String(samplers[0]?.[1]?.inputs.guider?.[0])];
    let model = guider?.inputs.model;
    if (nodes[String(model?.[0])]?.class_type === "XiantuH3LatentContinuation") model = nodes[String(model[0])].inputs.model;
    if (!model || !link("CLIP") || !link("VAE")) throw new Error("H3 修脸未找到当前一采模型、CLIP 或 VAE");
    const targets = Object.entries(nodes).filter(([id, n]) => n.class_type === "CreateVideo" && belongs(id)
        && /VAEDecode|XiantuVideoContinuationTrim/.test(String(nodes[String(n.inputs.images?.[0])]?.class_type || ""))).slice(0, 1);
    if (!targets.length) throw new Error("未找到一采与 VSR 之间的图像接点，未修改其他输出分支");
    let next = Math.max(0, ...Object.keys(nodes).map(Number).filter(Number.isFinite)) + 1;
    for (const [, target] of targets) {
        const id = String(next++);
        nodes[id] = { class_type: "XiantuH3TrackedFaceRefine", inputs: { images: target.inputs.images, model, clip: link("CLIP"), vae: link("VAE"), settings: JSON.stringify(scopedSettings), editor_state: JSON.stringify(state), seed: Number(seed || 0) } };
        target.inputs.images = [id, 0];
    }
    return prompt;
}

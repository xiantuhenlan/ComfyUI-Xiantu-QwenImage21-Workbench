import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.value = ''; this.text = ''; this.clicks = 0; this.style = {}; const classes = new Set(); this.classList = { add: name => classes.add(name), toggle: (name, force) => { if (force) classes.add(name); else classes.delete(name); } }; }
    set textContent(value) { this.text = String(value); this.children = []; }
    get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    after(child) { this.parent.append(child); }
    click() { this.clicks++; }
    focus() {}
    getBoundingClientRect() { return { left: 100, top: 500, bottom: 588 }; }
    removeAttribute(key) { delete this[key]; }
    querySelector() { return this.face; }
}
globalThis.document = { createElement: tag => new Element(tag), createTextNode: text => { const node = new Element('#text'); node.textContent = text; return node; } };
globalThis.window = { innerWidth: 1200, innerHeight: 800 };
const code = readFileSync(new URL('../web_20261004_upload_fix/xiantu_director_features.js', import.meta.url), 'utf8');
const features = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const laneShot = { seconds: 7, keyframes: [{ id: 'a', seconds: 5, assetId: 'frame2' }, { id: 'b', seconds: 2, assetId: 'frame1' }, { id: 'c', seconds: 3, assetId: 'unused', enabled: false }] };
const laneAssets = [{ id: 'ordinary', type: 'image/png', voiceAssetId: 'voice' }, { id: 'frame1', type: 'image/png', keyframeOnly: true }, { id: 'frame2', type: 'image/png', keyframeOnly: true }];
const frozenLane = JSON.stringify({ laneShot, laneAssets });
let timelineFrames = features.multiframeTimelineFrames(laneShot, laneAssets);
assert.deepEqual(timelineFrames.map(frame => frame.id), ['b', 'a']);
assert.deepEqual(timelineFrames.map(frame => frame.offset), [2, 5]);
assert.equal(timelineFrames[0].asset.id, 'frame1');
assert.equal(timelineFrames[0].percent, 2 / 7 * 100);
timelineFrames = features.multiframeTimelineFrames(laneShot, laneAssets, 2, 3);
assert.deepEqual(timelineFrames.map(frame => frame.id), ['b']); assert.equal(timelineFrames[0].percent, 0);
timelineFrames = features.multiframeTimelineFrames(laneShot, laneAssets, 5, 2);
assert.deepEqual(timelineFrames.map(frame => frame.id), ['a']); assert.equal(timelineFrames[0].offset, 0);
assert.deepEqual(features.multiframeTimelineFrames({ seconds: 5 }, laneAssets), []);
assert.equal(features.multiframeTimelineFrames({ seconds: 5, keyframes: [{ seconds: 1, assetId: 'missing' }] }, laneAssets)[0].asset, null);
assert.equal(JSON.stringify({ laneShot, laneAssets }), frozenLane);
const findAll = (root, predicate) => [root, ...root.children.flatMap(child => findAll(child, predicate))].filter(predicate);
const find = (root, predicate) => findAll(root, predicate)[0];
const root = new Element('main'); root.face = new Element('button'); root.append(root.face);
const assets = [1, 2, 3].map(number => ({ id: `p${number}`, type: 'image/png', name: `${number}.png`, serverName: `${number}.png` }));
assets[0].voiceAssetId = 'voice';
const shot = { id: 's', title: '分镜 01', seconds: 8, mode: 'reference', prompt: 'unchanged', keyframes: [1.5, 3, 5].map((seconds, i) => ({ id: `k${i}`, seconds, assetId: `p${i + 1}`, enabled: true })) };
let changes = 0; let nextId = 0; let libraryCallback;
const mounted = features.mountCreationFeatures({ root, api: { apiURL: value => value }, getAssets: () => assets, getShot: () => shot, getShots: () => [shot], onChange: () => changes++, onError: error => { throw error; }, makeId: () => `new${++nextId}`, uploadMedia: async file => ({ name: file.name, type: 'input', mimeType: 'image/png' }), openImageLibrary: callback => { libraryCallback = callback; } });
const button = (scope, text) => find(scope, node => node.tagName === 'button' && node.textContent === text);
assert.ok(button(root, '多帧参考'));
const original = JSON.stringify(shot); const originalAssets = JSON.stringify(assets);
mounted.editKeyframes();
let dialog = find(root, node => node.tagName === 'section');
assert.ok(dialog.textContent.includes('多帧参考 · 分镜 01'));
assert.equal(findAll(dialog, node => node.tagName === 'select').length, 0);
assert.deepEqual(findAll(dialog, node => node.tagName === 'small').map(node => node.textContent), ['第 36 帧', '第 72 帧', '第 120 帧']);
const time = find(dialog, node => node.type === 'number'); time.value = '2'; time.oninput();
assert.equal(find(dialog, node => node.tagName === 'small').textContent, '第 48 帧');
time.value = '0.1875'; time.oninput(); assert.equal(find(dialog, node => node.tagName === 'small').textContent, '第 4 帧');
time.value = '7.99'; time.oninput(); assert.equal(find(dialog, node => node.tagName === 'small').textContent, '第 191 帧');
button(dialog, '删除').onclick(); button(dialog, '＋ 添加参考帧').onclick();
button(dialog, '取消').onclick();
assert.equal(JSON.stringify(shot), original); assert.equal(JSON.stringify(assets), originalAssets); assert.equal(changes, 0);
mounted.editKeyframes(); dialog = find(root, node => node.tagName === 'section');
const enabled = find(dialog, node => node.type === 'checkbox'); enabled.checked = false; enabled.onchange();
button(dialog, '确认').onclick();
assert.equal(shot.keyframes[0].enabled, false); assert.equal(shot.keyframes[0].assetId, 'p1'); assert.equal(shot.keyframes[1].seconds, 3); assert.equal(changes, 1);
mounted.editKeyframes(); dialog = find(root, node => node.tagName === 'section');
const upload = button(dialog, '上传图片'); const input = find(upload, node => node.type === 'file');
upload.onclick({ target: upload, stopPropagation() {} }); assert.equal(input.clicks, 1);
upload.onclick({ target: input, stopPropagation() {} }); assert.equal(input.clicks, 1);
input.files = [{ name: 'new-frame.png' }]; await input.onchange();
assert.equal(assets.at(-1).keyframeOnly, true);
assert.equal(shot.keyframes[0].assetId, 'p1');
button(dialog, '确认').onclick();
assert.equal(shot.keyframes[0].assetId, assets.at(-1).id); assert.equal(shot.prompt, 'unchanged'); assert.equal(assets[0].voiceAssetId, 'voice');
const archive = features.creationArchive(shot, assets.slice(0, 3), assets);
const restored = { id: 'other' }; const imported = features.restoreCreationArchive(archive, restored, () => `import${++nextId}`);
assert.deepEqual(restored.keyframes.map(frame => frame.seconds), [1.5, 3, 5]);
assert.ok(imported.some(asset => asset.keyframeOnly));
mounted.editKeyframes(); dialog = find(root, node => node.tagName === 'section');
const beforeLibrary = JSON.stringify(shot.keyframes);
button(dialog, '资产库').onclick();
const shared = { id: 'shared', name: 'shared.png', serverName: 'shared.png', type: 'image/png', keyframeOnly: true };
assets.push(shared); libraryCallback([shared]);
assert.equal(JSON.stringify(shot.keyframes), beforeLibrary, 'library choice remains a draft');
button(dialog, '确认').onclick();
assert.equal(shot.keyframes.at(-1).assetId, 'shared');
assert.equal(assets[0].voiceAssetId, 'voice');

mounted.editKeyframes(); dialog = find(root, node => node.tagName === 'section');
const preview = find(dialog, node => node.tagName === 'img');
const originalUrl = preview.src;
preview.onmouseenter();
let hover = find(root, node => node.className === 'xve-guide-hover');
assert.equal(hover.src, originalUrl); assert.ok(parseFloat(hover.style.top) >= 16);
preview.onmouseleave(); assert.equal(find(root, node => node.className === 'xve-guide-hover'), undefined);
let stopped = false;
preview.onclick({ preventDefault() {}, stopPropagation() { stopped = true; } });
const viewer = find(root, node => node.className === 'xve-guide-viewer');
assert.equal(stopped, true); assert.equal(find(viewer, node => node.tagName === 'img').src, originalUrl);
button(viewer, '原图 1:1').onclick(); assert.ok(button(viewer, '适应窗口'));
viewer.onkeydown({ key: 'Escape', stopPropagation() {} });
assert.equal(find(root, node => node.className === 'xve-guide-viewer'), undefined);
button(dialog, '取消').onclick();

const timelineImage = new Element('img'); timelineImage.src = originalUrl; root.append(timelineImage);
mounted.bindImagePreview(timelineImage); timelineImage.onmouseenter();
assert.equal(find(root, node => node.className === 'xve-guide-hover').src, originalUrl);
timelineImage.onmouseleave();
console.log('PASS: 24 FPS positions, no dropdown, shared-library draft/confirm, upload/deletion, voice isolation, archive, hover, original image zoom and Escape. No generation.');

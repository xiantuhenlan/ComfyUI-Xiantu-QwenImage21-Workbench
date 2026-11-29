import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createHash } from "node:crypto";

const source = await readFile(new URL("../web_20261004_upload_fix/xiantu_video_results.js", import.meta.url), "utf8");
const { videoStage, outputBindings, historyVideos, generationRecord, canPromoteResult, sha256Bytes } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

const graph = {
    1: { class_type: "XiantuVideoEditorWorkbench", inputs: { editor_state: "{}" } },
    2: { class_type: "SamplerCustomAdvanced", inputs: { latent_image: ["1", 1] } },
    3: { class_type: "VAEDecode", inputs: { samples: ["2", 0] } },
    4: { class_type: "CreateVideo", inputs: { images: ["3", 0] } },
    5: { class_type: "SaveVideo", inputs: { video: ["4", 0], filename_prefix: ["1", 2] } },
    6: { class_type: "SaveVideo", inputs: { video: ["4", 0], filename_prefix: ["1", 3] } },
    7: { class_type: "SaveVideo", inputs: { video: ["4", 0], save_output: false } },
    10: { class_type: "XiantuVideoEditorWorkbench", inputs: {} },
    11: { class_type: "SaveVideo", inputs: { video: ["10", 1] } },
};
const history = {
    prompt: [null, "old-prompt", graph],
    outputs: { 5: { videos: [{ filename: "first.mp4", subfolder: "custom", type: "output" }] },
        6: { nested: [{ filename: "second.mp4", subfolder: "custom", metadata: { fps: 24, frame_count: 124 } }] },
        11: { videos: [{ filename: "foreign.mp4" }] },
        4: { videos: [{ filename: "intermediate.mp4" }] } },
};

test("Output stages follow filename sockets, and ignore a neighbouring director and intermediate previews", () => {
    assert.deepEqual(outputBindings(graph, 1).map(b => [b.nodeId, b.stage]), [["5", "before"], ["6", "after"]]);
    const records = historyVideos(history, 1);
    assert.deepEqual(records.map(r => [r.filename, r.stage, r.sourceNodeId]), [["first.mp4", "before", "5"], ["second.mp4", "after", "6"]]);
    assert.equal(records[1].frameCount, 124);
    assert.equal(videoStage(records[0]), "before");
});

test("Explicit saved stage takes precedence over misleading folder names; legacy files still work", () => {
    assert.equal(videoStage({ stage: "before", subfolder: "放大后", filename: "a.mp4" }), "before");
    assert.equal(videoStage({ subfolder: "短剧-漫剧/放大前", filename: "a.mp4" }), "before");
    assert.equal(videoStage({ subfolder: "合并成品", filename: "a.mp4" }), "merged");
    assert.equal(outputBindings(graph, 1, [{ id: 6, properties: { xiantuDirectorOutputStage: "before" } }])[1].stage, "before");
});

test("Each attempt keeps the actual submitted prompt and resolution after live UI edits", async () => {
    const prompt = { output: structuredClone(graph) };
    const state = { shots: [{ id: "shot-a", prompt: "original", seconds: 5 }], resolution: { width: 1376, height: 768, fps: 24 } };
    const first = await generationRecord(prompt, 1, "shot-a", state);
    const second = await generationRecord(prompt, 1, "shot-a", state);
    assert.equal(first.inputSha256, second.inputSha256);
    assert.notEqual(first.attemptId, second.attemptId);
    prompt.output[1].inputs.editor_state = "changed";
    state.shots[0].seconds = 40;
    state.resolution.width = 1920;
    assert.equal(first.inputs.state.shots[0].seconds, 5);
    assert.equal(first.inputs.state.resolution.width, 1376);
    assert.equal(first.inputs.prompt[1].inputs.editor_state, "{}");
    assert.notEqual((await generationRecord(prompt, 1, "shot-a", state)).inputSha256, first.inputSha256);
});

test("A delayed old attempt may be registered but cannot take over another shot or a newer preview", () => {
    const shot = { id: "shot-a", lastPromptId: "new-prompt" };
    assert.equal(canPromoteResult(shot, "old-prompt", "shot-a"), false);
    assert.equal(canPromoteResult(shot, "new-prompt", "shot-b"), false);
    assert.equal(canPromoteResult(shot, "new-prompt", "shot-a"), true);
});

test("An executed event can register the first saved video before the second pass finishes, and can recover after reopening", async () => {
    const run = await generationRecord({ output: graph }, 1, "shot-a", { shots: [{ id: "shot-a", seconds: 5 }] });
    const restored = JSON.parse(JSON.stringify(run));
    const partial = { outputs: { 5: history.outputs[5] } };
    assert.equal(historyVideos(partial, 1, restored)[0].stage, "before");
    assert.equal(historyVideos(history, 1, restored).length, 2);
    const duplicate = structuredClone(history);
    duplicate.outputs[5].videos.push(duplicate.outputs[5].videos[0]);
    assert.equal(historyVideos(duplicate, 1, restored).length, 2);
});

test("LAN HTTP browsers without secure-context WebCrypto can still submit and record a real SHA256", async () => {
    for (const text of ["", "abc", "角色与音频😀", "a".repeat(55), "a".repeat(56), "a".repeat(64), "a".repeat(10000)]) {
        const bytes = new TextEncoder().encode(text);
        assert.equal(sha256Bytes(bytes), createHash("sha256").update(bytes).digest("hex"));
    }
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    try {
        Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
        const record = await generationRecord({ output: graph }, 1, "shot-a", { shots: [] });
        assert.match(record.inputSha256, /^[a-f0-9]{64}$/);
        assert.ok(record.attemptId);
    } finally { Object.defineProperty(globalThis, "crypto", descriptor); }
});


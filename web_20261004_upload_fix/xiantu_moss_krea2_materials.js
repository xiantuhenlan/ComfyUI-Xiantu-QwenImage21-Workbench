import { app } from "../../scripts/app.js";

// Only workflows with this explicit node property share their material prompt.
function bindMossKrea2Materials(result) {
    const nodes = result?.workflow?.nodes || [];
    for (const node of nodes) {
        const binding = node.properties?.xiantuMossKrea2Materials;
        if (binding?.version !== 1 || node.type !== "XiantuMossImageAssetWorkbench") continue;
        const controller = result.output?.[String(node.id)];
        if (controller?.class_type !== "XiantuMossImageAssetWorkbench") continue;
        const state = JSON.parse(String(controller.inputs.workbench_state || "{}"));
        const shots = (state.shots || []).filter((shot) => shot && typeof shot === "object");
        const shot = shots.find((item) => String(item.id) === String(state.activeShotId || "")) || shots[0];
        if (!shot) throw new Error("MOSS + Krea2 工作台没有分镜，请先添加分镜。");
        const tasks = shot.images;
        const task = Array.isArray(tasks) && tasks.length
            ? tasks.find((item) => item && String(item.id) === String(shot.activeImageId || "")) || tasks[0]
            : shot;
        const positive = String(task.effective_positive || task.active_image_task?.prompt || task.positive || task.prompt || "").trim();
        const negative = String(task.effective_negative || task.negative || task.negative_prompt || "").trim();
        for (const [ids, text] of [[binding.positiveTextNodes || [], positive], [binding.negativeTextNodes || [], negative]]) for (const id of ids) {
            const encoder = result.output[String(id)];
            if (!encoder) continue; // The optional branch can be disabled.
            if (encoder.class_type !== "CLIPTextEncode") throw new Error("MOSS + Krea2 提示词绑定的节点类型不匹配。");
            encoder.inputs.text = text;
            const serialized = nodes.find((item) => String(item.id) === String(id));
            if (serialized) {
                serialized.widgets_values = [text];
                if (serialized.widgets_values_named) serialized.widgets_values_named.text = text;
            }
        }
        const sharedSeeds = (binding.sharedSeedNodes || []).map(String);
        const first = result.output[sharedSeeds[0]]?.inputs;
        const seed = first?.seed ?? first?.noise_seed;
        if (typeof seed === "number") for (const id of sharedSeeds) {
            const record = result.output[id];
            if (!record?.inputs) continue;
            const key = Object.hasOwn(record.inputs, "seed") ? "seed" : "noise_seed";
            if (!Object.hasOwn(record.inputs, key)) continue;
            record.inputs[key] = seed;
            const serialized = nodes.find((item) => String(item.id) === id);
            if (serialized?.widgets_values) serialized.widgets_values[key === "seed" ? 0 : 1] = seed;
            if (serialized?.widgets_values_named) serialized.widgets_values_named[key] = seed;
        }
    }
    return result;
}

app.registerExtension({
    name: "Xiantu.MossKrea2Materials",
    setup() {
        const graphToPrompt = app.graphToPrompt;
        app.graphToPrompt = async function (...args) {
            return bindMossKrea2Materials(await graphToPrompt.apply(this, args));
        };
    },
});

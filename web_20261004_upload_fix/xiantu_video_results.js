const VIDEO_FILE = /\.(?:mp4|webm|mov|mkv|avi|m4v)$/i;
const SAVER = /^(?:SaveVideo|VHS_VideoCombine|XiantuVSRDecodeStreamSave|VideoCombine)$/;

export function videoStage(record) {
    if (["before", "after", "merged"].includes(record?.stage)) return record.stage;
    const path = `/${record?.subfolder || ""}/${record?.filename || ""}/`.replaceAll("\\", "/");
    if (record?.merged || path.includes("/合并成品/") || path.includes("/合并成片/")) return "merged";
    if (path.includes("/放大前/") || /^H3_Director_Final/i.test(String(record?.filename || ""))) return "before";
    return "after";
}

export function belongsToDirector(nodes, id, directorId, seen = new Set()) {
    id = String(id);
    if (id === String(directorId)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return Object.values(nodes?.[id]?.inputs || {}).some(value => Array.isArray(value)
        && value.length === 2 && belongsToDirector(nodes, value[0], directorId, seen));
}

export function outputBindings(nodes, directorId, workflowNodes = []) {
    const stageFromPrefix = (value, seen = new Set()) => {
        if (!Array.isArray(value) || value.length !== 2) return null;
        const id = String(value[0]);
        if (id === String(directorId)) return Number(value[1]) === 2 ? "before" : Number(value[1]) === 3 ? "after" : null;
        if (seen.has(id)) return null;
        seen.add(id);
        for (const input of Object.values(nodes?.[id]?.inputs || {})) {
            const stage = stageFromPrefix(input, seen);
            if (stage) return stage;
        }
        return null;
    };
    const explicit = new Map(workflowNodes.map(item => [String(item.id), item.properties?.xiantuDirectorOutputStage]));
    return Object.entries(nodes || {}).filter(([id, item]) => SAVER.test(String(item?.class_type || ""))
        && item.inputs?.save_output !== false && belongsToDirector(nodes, id, directorId)).map(([id, item]) => {
        const marked = explicit.get(id);
        const prefix = item.inputs?.filename_prefix;
        return { nodeId: id, classType: item.class_type,
            stage: ["before", "after"].includes(marked) ? marked : stageFromPrefix(prefix),
            filenamePrefix: typeof prefix === "string" ? prefix : null };
    });
}

function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
    return JSON.stringify(value);
}

export function sha256Bytes(bytes) {
    const constants = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
        0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
        0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
        0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
        0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
    padded.set(bytes); padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(padded.length - 4, bytes.length * 8);
    const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const w = new Uint32Array(64);
    const rotate = (x, n) => (x >>> n) | (x << (32 - n));
    for (let offset = 0; offset < padded.length; offset += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
        for (let i = 16; i < 64; i++) {
            const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        let [a,b,c,d,e,f,g,z] = h;
        for (let i = 0; i < 64; i++) {
            const t1 = z + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) + ((e & f) ^ (~e & g)) + constants[i] + w[i];
            const t2 = (rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c));
            z=g; g=f; f=e; e=(d+t1)|0; d=c; c=b; b=a; a=(t1+t2)|0;
        }
        [a,b,c,d,e,f,g,z].forEach((value, i) => { h[i] = (h[i] + value) >>> 0; });
    }
    return h.map(value => value.toString(16).padStart(8, "0")).join("");
}

export async function generationRecord(prompt, directorId, shotId, state) {
    const inputs = structuredClone({ prompt: prompt.output, state });
    const bytes = new TextEncoder().encode(canonical(inputs));
    const hash = globalThis.crypto?.subtle ? await globalThis.crypto.subtle.digest("SHA-256", bytes) : null;
    const inputSha256 = hash ? Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, "0")).join("") : sha256Bytes(bytes);
    const attemptId = globalThis.crypto?.randomUUID?.() || `xve_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    return { attemptId, shotId: String(shotId), directorId: String(directorId),
        createdAt: Date.now(), inputSha256,
        inputs, outputs: outputBindings(inputs.prompt, directorId, prompt.workflow?.nodes || []), delivered: false };
}

export function historyVideos(history, directorId, run = null) {
    const nodes = history?.prompt?.[2] || run?.inputs?.prompt;
    if (nodes?.[String(directorId)]?.class_type !== "XiantuVideoEditorWorkbench") return [];
    const bindings = run?.outputs || outputBindings(nodes, directorId);
    const byId = new Map(bindings.map(item => [String(item.nodeId), item]));
    const unique = new Map();
    const visit = (value, nodeId, stage) => {
        if (Array.isArray(value)) { value.forEach(item => visit(item, nodeId, stage)); return; }
        if (!value || typeof value !== "object") return;
        const filename = String(value.filename || value.name || "");
        if (VIDEO_FILE.test(filename)) {
            const m = value.metadata && typeof value.metadata === "object" ? value.metadata : {};
            const record = { filename, subfolder: String(value.subfolder || ""), type: String(value.type || "output"),
                format: String(value.format || ""), sourceNodeId: String(nodeId),
                frameRate: Number(m.fps ?? value.frame_rate ?? 0), frameCount: Number(m.frame_count ?? 0),
                duration: Number(m.duration ?? 0), width: Number(m.width ?? 0), height: Number(m.height ?? 0) };
            if (stage) record.stage = stage;
            unique.set(`${record.type}/${record.subfolder}/${filename}`, record);
        }
        Object.values(value).forEach(item => visit(item, nodeId, stage));
    };
    for (const [nodeId, output] of Object.entries(history?.outputs || {})) {
        if (!belongsToDirector(nodes, nodeId, directorId)) continue;
        if (byId.size && !byId.has(nodeId)) continue;
        visit(output, nodeId, byId.get(nodeId)?.stage);
    }
    return [...unique.values()];
}

export function canPromoteResult(shot, promptId, activeShotId) {
    return String(shot?.lastPromptId || "") === String(promptId || "")
        && String(shot?.id) === String(activeShotId);
}

// Merge only explicit selections from the visible stage, in storyboard order.
export function selectedMergeVideos(records, stage, shots = []) {
    if (!["before", "after"].includes(stage)) return [];
    const order = new Map(shots.map((shot, index) => [String(shot.id), index]));
    return records.filter(record => record.selected && record.filename && videoStage(record) === stage)
        .map((record, index) => ({ record, index }))
        .sort((a, b) => (order.get(String(a.record.shotId)) ?? Number.MAX_SAFE_INTEGER)
            - (order.get(String(b.record.shotId)) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index)
        .map(item => item.record);
}

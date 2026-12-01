// build-vectors.mjs — Pocket Book semantic-search vectors (Section 3B).
// Node, requires @huggingface/transformers (NOT a repo dependency — install
// it in a TEMP dir; see worker/README-free note below and scripts/README).
//   mkdir -p scripts/vec-work && cd scripts/vec-work && npm init -y && npm install @huggingface/transformers
//   cp ../build-vectors.mjs . && node build-vectors.mjs --limit 8   # smoke test
//   node build-vectors.mjs                                          # full run (2,736 entries)
//   rm -rf scripts/vec-work   # delete the temp install afterwards; never commit node_modules
// Generates normalised 384-dim Xenova/all-MiniLM-L6-v2 embeddings for every
// entry (title + short answer + explanation + references), int8-quantised
// (~1.05MB raw, ~1.4MB base64) into data/vectors.json:
//   {model, dim:384, quant:"int8", scale:1/127, zero_point:0, ids:[...], vectors:"<base64>"}
// If the model download or embedding run genuinely fails, this script exits
// non-zero and writes NO vectors.json — never fake vectors with hash/TF-IDF.
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith("--")) continue;
  const [k, v] = a.replace(/^--/, "").split("=");
  args[k] = v !== undefined ? v : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true);
}
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const BATCH = Number(args.batch || 32);

// Find the repo root (data/index.json) by walking up from this script, so the
// script also works when copied into a temp install dir.
let dir = path.dirname(fileURLToPath(import.meta.url));
let ROOT = null;
for (let i = 0; i < 6; i++) {
  if (existsSync(path.join(dir, "data", "index.json"))) { ROOT = dir; break; }
  dir = path.dirname(dir);
}
if (!ROOT) { console.error("FATAL: could not locate data/index.json above " + fileURLToPath(import.meta.url)); process.exit(1); }
const OUT = path.join(ROOT, "data", "vectors.json");
const TMP = OUT + ".tmp";

const data = JSON.parse(readFileSync(path.join(ROOT, "data", "index.json"), "utf8"));
const cards = data.cards.slice(0, LIMIT);
console.log(`entries to embed: ${cards.length} (of ${data.cards.length})  batch=${BATCH}`);

let transformers;
try {
  transformers = await import("@huggingface/transformers");
} catch (e) {
  console.error("FATAL: could not import @huggingface/transformers — is it installed? " + e.message);
  process.exit(2);
}
const { pipeline, env } = transformers;
env.allowLocalModels = false;
console.log("loading model Xenova/all-MiniLM-L6-v2 (quantised) …");
const t0 = Date.now();
const extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
  quantized: true,
  progress_callback: (p) => { if (p.status === "progress") console.log(`  model ${p.file}: ${Math.round(p.progress || 0)}%`); },
});
console.log(`model loaded in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const ids = [];
const bytes = new Int8Array(cards.length * 384);
let done = 0;
for (let i = 0; i < cards.length; i += BATCH) {
  const chunk = cards.slice(i, i + BATCH);
  const texts = chunk.map((c) => [c.q, c.a, c.x, c.ci].filter(Boolean).join("\n"));
  const out = await extractor(texts, { pooling: "mean", normalize: true });
  // out.data is Float32Array [batch, 384], already L2-normalised.
  const arr = out.data;
  for (let j = 0; j < chunk.length; j++) {
    ids.push(chunk[j].id);
    for (let d = 0; d < 384; d++) {
      const v = arr[j * 384 + d];
      bytes[(done + j) * 384 + d] = Math.max(-127, Math.min(127, Math.round(v * 127)));
    }
  }
  done += chunk.length;
  console.log(`embedded ${done}/${cards.length} (${(((Date.now() - t0) / 1000)).toFixed(0)}s elapsed)`);
}

const payload = {
  model: "Xenova/all-MiniLM-L6-v2",
  dim: 384,
  quant: "int8",
  scale: 1 / 127,
  zero_point: 0,
  ids,
  vectors: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"),
};
writeFileSync(TMP, JSON.stringify(payload));
renameSync(TMP, OUT);
console.log(`wrote ${OUT} — ${Buffer.byteLength(JSON.stringify(payload))} bytes, coverage ${ids.length}/${data.cards.length}`);

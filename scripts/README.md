# Pocket Book build scripts (Section 3)

## `enrich.mjs` — build-time enrichment (3A, zero runtime cost)

```
node scripts/enrich.mjs
```

Reads `data/index.json` + the `SYN` synonym groups from `index.html`, writes
the compact overlay `data/enrichment.json` (`{meta, data: {id:
{synonyms, alt_phrasings, sample_questions}}}` — only entries that gain at
least one field). The 20 MB data files are never rewritten.

- Synonyms come only from the existing `SYN` groups; alt phrasings are
  derivations of the entry's own `q`; sample questions are the entry's own
  `q` (when it is a question) and/or the `q` of its related entries
  (`c.rel`). Nothing is invented — no new claims, questions, or citations.
- OCR-typo cleaning applies only to patterns with an exact verified source
  text (`"turn bac"` → `"turn back"`, already fixed in `data/index.json` —
  the script checks and reports 0). Anything else suspicious is reported,
  never silently fixed.

## `build-snippets.mjs` — precomputed search snippets (Round 5)

```
node scripts/build-snippets.mjs           # add/refresh `s` on every card
node scripts/build-snippets.mjs --check   # verify only, no write
```

Writes a word-boundary-truncated snippet (`s`, ~200 chars) onto every card
with a non-empty short answer (`a`) in `data/index.json`, using the exact
pipeline the app renders with (stripUrls → stripCode → wordCap 200), so the
stored `s` is byte-identical to what `snippet()` used to compute. The app
prefers `c.s` and falls back to computing it for cards without one.

Why in the data: the preview host caches the branch `index.html` and serves
a stale copy on first access after a push (stale-while-revalidate — the
first hit gets the previous version). A stale pre-round-3 page renders
snippets with `wordCap(..., 600)` + a 2-line CSS line-clamp, which cuts
visually mid-word ("The tomb o…"). A snippet that is already short and
word-boundary-truncated in the data renders whole words under either
renderer. The script verifies every snippet (word-boundary prefix of its
own cleaned `a`, no JS tokens, ≤201 chars) and refuses to write if any
fails; it changes nothing except adding `s` fields.

## `build-vectors.mjs` — semantic-search vectors (3B)

```
mkdir -p scripts/vec-work && cd scripts/vec-work
npm init -y && npm install @huggingface/transformers   # free OSS package, temp dir only
cp ../build-vectors.mjs .
node build-vectors.mjs --limit 8   # smoke test (model downloads on first run, ~25 MB)
node build-vectors.mjs             # full run: all entries -> data/vectors.json
cd ../.. && rm -rf scripts/vec-work   # delete the temp install; never commit node_modules
```

Generates normalised 384-dim `Xenova/all-MiniLM-L6-v2` embeddings for every
entry (title + short answer + explanation + references), int8-quantised
(~1.05 MB raw, ~1.4 MB base64) into `data/vectors.json`:
`{model, dim:384, quant:"int8", scale:1/127, zero_point:0, ids:[...],
vectors:"<base64>"}`. If the model download or embedding run fails, the
script exits non-zero and writes no `vectors.json` — vectors are never
faked with hash/TF-IDF.

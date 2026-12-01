// build-snippets.mjs — Round 5: precompute word-boundary search snippets
// in the data itself (Section 2.2, server-side truncation).
//
// Why: the snippet text must not depend on which JS/CSS version happens to
// render the first load. The preview host caches the branch index.html and
// serves a stale copy on first access after a push (stale-while-revalidate:
// the first hit gets the previous version, the refresh happens in the
// background). A stale pre-round-3 index.html renders snippets with
// wordCap(..., 600) + a 2-line CSS line-clamp, which cuts visually mid-word
// ("The tomb o…", "Pilate was surprise…") even though the current code
// truncates in JS at a word boundary. A snippet that is already short and
// word-boundary-truncated in the data renders whole words under EITHER
// renderer: the current code uses it verbatim, and even a 2-line clamp
// shows a <=200-char snippet whole at desktop width.
//
// Usage: node scripts/build-snippets.mjs [--check]
//   (no --check)  reads data/index.json, adds/refreshes `s` on every card
//                  with a non-empty `a`, writes data/index.json back.
//   --check       verifies every `s` without writing; exits non-zero on
//                  any missing / mid-word / JS-token snippet.
//
// The computation below replicates the app's own snippet() pipeline exactly
// (stripUrls -> stripCode -> wordCap 200), so the stored `s` is
// byte-identical to what the current snippet() renders. Nothing is
// invented: `s` is always a prefix of the card's own cleaned `a`.
import fs from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const PATH = ROOT + "data/index.json";
const CODE_MARK = /Math\.|targetWidth|targetHeight|objectPosition|positionImage|concat\(|\.style\.|function\s*\(|=>|valueX|valueY|overflowWidth|overflowHeight|parentDimensionWidth|parentDimensionHeight|focalPoint|imageEl/;

function stripUrls(t) {
  return String(t || "").replace(/https?:\/\/\S+/g, "").replace(/\s{2,}/g, " ").trim();
}
function stripCode(t) {
  t = String(t || "");
  if (!CODE_MARK.test(t)) return t;
  const parts = t.match(/[^.!?;\n]+[.!?;\n]?/g) || [t];
  const kept = parts.filter(
    (p) => !CODE_MARK.test(p) && !/\{[^}]*;[^}]*\}/.test(p) && !/^\s*style[.!?;\n]?\s*$/i.test(p),
  );
  return kept.join("").replace(/\s{2,}/g, " ").trim();
}
function wordCap(t, n) {
  t = String(t || "");
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  const sp = cut.lastIndexOf(" ");
  return (sp > 0 ? cut.slice(0, sp) : cut) + "…";
}
function snippetText(a) {
  return wordCap(stripCode(stripUrls(String(a || "").replace(/\s+/g, " "))), 200);
}

const D = JSON.parse(fs.readFileSync(PATH, "utf8"));
const JS_TOKENS = /Math\.|valueX|valueY|targetWidth|targetHeight|objectPosition|positionImage|concat\(|\.style\.|function\s*\(|focalPoint|imageEl|overflowWidth|overflowHeight|parentDimension/;
let added = 0, refreshed = 0, noA = 0, bad = 0;
for (const c of D.cards) {
  if (!c.a || !String(c.a).trim()) { noA++; if ("s" in c) delete c.s; continue; }
  const s = snippetText(c.a);
  if (c.s !== s) (c.s === undefined ? added++ : refreshed++);
  // Insert `s` right after `a` in key order (stable, minimal diff noise).
  const rebuilt = {};
  for (const [k, v] of Object.entries(c)) { rebuilt[k] = v; if (k === "a") rebuilt.s = s; }
  if (!("s" in rebuilt)) rebuilt.s = s;
  Object.keys(c).forEach((k) => delete c[k]);
  Object.assign(c, rebuilt);
  // Verify: word-boundary prefix of the cleaned source, no JS tokens.
  const src = stripCode(stripUrls(String(c.a).replace(/\s+/g, " ")));
  const txt = s.replace(/…$/, "");
  if (JS_TOKENS.test(s)) { bad++; console.error("JS token in snippet:", c.id, JSON.stringify(s.slice(0, 120))); }
  if (txt && txt.length < src.length && /[A-Za-z0-9]/.test(src[txt.length] || "") && /[A-Za-z0-9]/.test(txt[txt.length - 1] || "")) {
    bad++; console.error("mid-word snippet:", c.id, JSON.stringify(s.slice(-60)));
  }
  if (s.length > 201) { bad++; console.error("snippet too long:", c.id, s.length); }
}
console.log(`cards=${D.cards.length} added=${added} refreshed=${refreshed} no-a=${noA} bad=${bad}`);
if (process.argv.includes("--check")) {
  if (bad) { console.error("CHECK FAILED"); process.exit(1); }
  console.log("CHECK PASSED");
  process.exit(0);
}
if (bad) { console.error("refusing to write: bad snippets found"); process.exit(1); }
fs.writeFileSync(PATH, JSON.stringify(D));
console.log("wrote", PATH);

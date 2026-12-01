// enrich.mjs — Pocket Book build-time enrichment (Section 3A).
// Node, no dependencies. Run:  node scripts/enrich.mjs
// Reads data/index.json + the SYN synonym groups from index.html, writes
// data/enrichment.json — a compact OVERLAY (id -> {synonyms, alt_phrasings,
// sample_questions}). The 20MB data files are NEVER rewritten.
//
// Rules (standing):
// - Nothing is invented. synonyms come only from the existing SYN groups in
//   index.html; alt_phrasings are substrings/rewordings of the entry's OWN q
//   (parentheticals stripped, whitespace normalised); sample_questions are
//   the entry's own q (when it is a question) and/or the q of its related
//   entries (c.rel). No new religious claims, questions, or citations.
// - OCR-typo cleaning applies ONLY to patterns with an exact verified source
//   text. The only verified pattern, "turn bac" -> "turn back", is checked
//   and reported; it was already fixed in data/index.json (0 hits expected).
//   Anything else suspicious is REPORTED, never silently fixed. In
//   particular "seperate" (1 hit, q45_10) has no verified source text, so it
//   is left as printed and listed in the report below.
// - Whitespace normalisation (collapse runs, trim, drop space before
//   punctuation) applies to DERIVED strings only.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = path.join(ROOT, "data", "index.json");
const HTML = path.join(ROOT, "index.html");
const OUT = path.join(ROOT, "data", "enrichment.json");

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[āáà]/g, "a").replace(/[īí]/g, "i").replace(/[ūú]/g, "u")
    .replace(/[ḥ]/g, "h").replace(/[ṣ]/g, "s").replace(/[ḍ]/g, "d")
    .replace(/[ṭ]/g, "t").replace(/[ẓ]/g, "z").replace(/ʿ|ʾ/g, "");

const cleanWs = (s) =>
  String(s || "").replace(/\s+/g, " ").replace(/\s+([,.?;:!%)])/g, "$1").trim();

// --- Verified OCR-typo patterns ONLY (pattern, replacement, source note).
// A pattern is fixed in derived strings only if it is found AND verified.
// "turn bac" was already fixed in data/index.json; the check below must
// report 0. Do NOT add a pattern here without an exact verified source text.
const VERIFIED_FIXES = [
  { re: /\bturn bac(?!k)\b/gi, to: "turn back", note: "fixed in data/index.json (Sections 1-2)" },
];
const fixVerified = (s) => {
  let out = String(s || ""), n = 0;
  for (const f of VERIFIED_FIXES) { out = out.replace(f.re, () => { n++; return f.to; }); }
  return { text: out, fixed: n };
};

// --- SYN groups: parsed from index.html so the overlay can never drift
// from the client's own synonym expansion.
const html = readFileSync(HTML, "utf8");
const synSrc = html.match(/const SYN = (\[[\s\S]*?\]);/);
if (!synSrc) { console.error("FATAL: could not parse const SYN from index.html"); process.exit(1); }
const SYN = JSON.parse(synSrc[1]);
const SYNMAP = {};
for (const g of SYN) for (const w of g) SYNMAP[w] = g;

const data = JSON.parse(readFileSync(INDEX, "utf8"));
const BY = {};
for (const c of data.cards) BY[c.id] = c;

const INTERROGATIVES = /^(what|why|how|is|are|was|were|did|does|do|can|could|should|would|who|whom|when|where|which|has|have|had)\b/i;

const out = {};
const stats = {
  entries: data.cards.length, covered: 0,
  withSynonyms: 0, withAlt: 0, withSampleQ: 0,
  rawVerifiedHits: 0, derivedFixesApplied: 0,
  verifiedFixPatternsChecked: VERIFIED_FIXES.length,
  // Reported, NOT fixed (no verified source text):
  flaggedUnverified: [],
};
// Pre-scan the raw data for the verified patterns + suspicious leftovers.
for (const c of data.cards) {
  const hay = [c.q, c.a, c.x].join(" ");
  for (const f of VERIFIED_FIXES) stats.rawVerifiedHits += (hay.match(new RegExp(f.re.source, "gi")) || []).length;
  if (/\bseperat\w*/i.test(hay)) stats.flaggedUnverified.push({ id: c.id, pattern: "seperate/seperated", note: "no verified source text — left as printed" });
}

for (const c of data.cards) {
  const hayQ = norm(c.q + " " + (c.tags || "") + " " + (c.g || ""));
  const words = new Set(hayQ.split(/[^a-z0-9:]+/).filter(Boolean));
  const entry = {};

  // synonyms: terms from a SYN group where >=1 group term already occurs in
  // this entry's q/tags; only terms NOT already in the entry, max 8, so the
  // overlay stays small and adds only genuinely new match surface.
  const syn = [];
  for (const g of SYN) {
    if (!g.some((w) => words.has(norm(w)) || hayQ.includes(norm(w)))) continue;
    for (const w of g) {
      const nw = norm(w);
      if (nw.length < 2 || words.has(nw) || hayQ.includes(nw)) continue;
      if (!syn.includes(w)) syn.push(w);
    }
  }
  if (syn.length) entry.synonyms = syn.slice(0, 8);

  // alt_phrasings: derivations of the entry's OWN q only, no new words.
  // (a) q with parenthetical asides removed; (b) the part before an em/en
  // dash or colon, when that leaves a complete phrase (>= 4 words).
  const alts = [];
  const noParen = cleanWs(c.q.replace(/\([^)]*\)/g, " ").replace(/[“”"]/g, ""));
  if (noParen && noParen !== cleanWs(c.q) && noParen.split(/\s+/).length >= 3) alts.push(noParen);
  const head = cleanWs(c.q.split(/\s[—–-]\s|\s:\s/)[0].replace(/[“”"]/g, ""));
  if (head && head !== cleanWs(c.q) && head.split(/\s+/).length >= 4 && !alts.includes(head)) alts.push(head);
  const fixedAlts = [];
  for (const a of alts) { const { text, fixed } = fixVerified(a); stats.derivedFixesApplied += fixed; fixedAlts.push(cleanWs(text)); }
  if (fixedAlts.length) entry.alt_phrasings = [...new Set(fixedAlts)].slice(0, 2);

  // sample_questions: the entry's own q if it is a question, plus the q of
  // related entries (c.rel) that are questions (max 2). Nothing invented.
  const sq = [];
  const ownQ = cleanWs(fixVerified(c.q).text);
  if (ownQ.endsWith("?") || INTERROGATIVES.test(ownQ)) sq.push(ownQ);
  for (const rid of c.rel || []) {
    if (sq.length >= 3) break;
    const r = BY[rid];
    if (!r) continue;
    const rq = cleanWs(fixVerified(r.q).text);
    if ((rq.endsWith("?") || INTERROGATIVES.test(rq)) && !sq.includes(rq)) sq.push(rq);
  }
  if (sq.length) entry.sample_questions = sq.slice(0, 3);

  if (entry.synonyms || entry.alt_phrasings || entry.sample_questions) {
    out[c.id] = entry;
    stats.covered++;
    if (entry.synonyms) stats.withSynonyms++;
    if (entry.alt_phrasings) stats.withAlt++;
    if (entry.sample_questions) stats.withSampleQ++;
  }
}

writeFileSync(OUT, JSON.stringify({ meta: { version: 1, generated: "scripts/enrich.mjs", entries: data.cards.length, covered: stats.covered }, data: out }));
const bytes = Buffer.byteLength(JSON.stringify({ meta: {}, data: out }));
console.log(JSON.stringify({ ...stats, outFile: "data/enrichment.json", outBytes: bytes, flaggedUnverifiedCount: stats.flaggedUnverified.length }, null, 2));
console.log("FLAGGED (not fixed, no verified source):", JSON.stringify(stats.flaggedUnverified));
console.log("VERIFIED-FIX CHECK: 'turn bac' occurrences in raw data:", stats.rawVerifiedHits, stats.rawVerifiedHits === 0 ? "(already fixed in data/index.json — nothing reintroduced)" : "(FOUND — see count)");

// ai-proxy.js — Pocket Book AI Summary proxy (Section 3C).
// Cloudflare Worker, free tier. Deploys with `wrangler deploy` (see README.md).
// The API key lives ONLY as a Cloudflare env secret (GEMINI_API_KEY,
// GROQ_API_KEY, or Workers AI via env.AI) — never in this file, never in
// the frontend. The frontend sends only the user's question + the top 3-5
// Pocket Book entries it already retrieved; the model answers ONLY from
// those entries (strict RAG) and cites them. No key, no checkout, no paid
// API is used by this scaffold on its own.
//
// CORS: only https://minar-apps.github.io may call this Worker.
const ALLOWED_ORIGIN = "https://minar-apps.github.io";
const SYSTEM_PROMPT = "Answer the user's question using ONLY the provided Ahmadiyya Pocket Book entries. Cite every claim with the entry title/ID and exact Quran/Hadith/book references from the context. If the provided entries do not contain the answer, state that clearly and do not guess.";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}
function contextBlock(entries) {
  return entries
    .map((e, i) => `[${i + 1}] id=${e.id} title=${e.title}\nReferences: ${e.refs || "(none listed)"}\n${e.explanation || ""}`)
    .join("\n\n");
}

async function callGemini(key, question, entries) {
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + encodeURIComponent(key),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ parts: [{ text: "Question: " + question + "\n\nPocket Book entries:\n" + contextBlock(entries) }] }],
      }),
    },
  );
  if (!r.ok) throw new Error("Gemini HTTP " + r.status);
  const j = await r.json();
  return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
}

async function callGroq(key, question, entries) {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: "Question: " + question + "\n\nPocket Book entries:\n" + contextBlock(entries) },
      ],
      temperature: 0,
    }),
  });
  if (!r.ok) throw new Error("Groq HTTP " + r.status);
  const j = await r.json();
  return j.choices?.[0]?.message?.content || "";
}

async function callWorkersAI(ai, question, entries) {
  const out = await ai.run("@cf/meta/llama-3-8b-instruct", {
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "Question: " + question + "\n\nPocket Book entries:\n" + contextBlock(entries) },
    ],
  });
  return out.response || "";
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return json({ error: "POST only" }, 405, origin);
    if (origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403, origin);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON" }, 400, origin);
    }
    const question = String(body.question || "").trim().slice(0, 500);
    const entries = Array.isArray(body.entries) ? body.entries.slice(0, 5) : [];
    if (!question || !entries.length) {
      return json({ error: "Send {question, entries:[{id,title,refs,explanation}]}" }, 400, origin);
    }
    for (const e of entries) {
      if (!e.id || !e.title) return json({ error: "Each entry needs id and title" }, 400, origin);
      e.refs = String(e.refs || "").slice(0, 2000);
      e.explanation = String(e.explanation || "").slice(0, 6000);
    }
    try {
      let answer = "";
      if (env.AI) answer = await callWorkersAI(env.AI, question, entries);
      else if (env.GEMINI_API_KEY) answer = await callGemini(env.GEMINI_API_KEY, question, entries);
      else if (env.GROQ_API_KEY) answer = await callGroq(env.GROQ_API_KEY, question, entries);
      else return json({ error: "No AI provider configured on the Worker" }, 500, origin);
      if (!answer.trim()) answer = "The provided entries do not contain the answer.";
      return json(
        { answer: answer.trim(), citations: entries.map((e) => ({ id: e.id, title: e.title })) },
        200,
        origin,
      );
    } catch (err) {
      return json({ error: "AI provider error: " + (err.message || "unknown") }, 502, origin);
    }
  },
};

# Pocket Book AI Summary — Cloudflare Worker (Section 3C)

Optional, free-tier scaffold. The app works 100% standalone without it:
`AI_WORKER_URL` in `index.html` is `""` by default and the AI Summary UI is
hidden completely until a Worker URL is pasted there.

## What it does

The frontend sends a search question + the top 3–5 Pocket Book entries it
already retrieved (title, references, explanation) to this Worker. The
Worker asks the LLM to answer **only from those entries** (strict RAG),
citing each entry's title/ID and its exact Quran/Hadith/book references.
If the entries don't contain the answer, the model must say so, not guess.

## Deploy (free tier, no purchase)

1. Install Wrangler (free CLI) and log in — no paid plan needed:
   `npm install -g wrangler` then `wrangler login`
2. Copy the example config and edit the names (no real values in the repo):
   `cp wrangler.toml.example wrangler.toml`
3. Deploy: `wrangler deploy`
4. Set **one** provider secret — pick one, never more than needed:
   - Gemini (free tier): `wrangler secret put GEMINI_API_KEY`
   - Groq (free tier): `wrangler secret put GROQ_API_KEY`
   - Or Workers AI (free daily Neurons): add an `ai` binding in
     `wrangler.toml` (`[ai] binding = "AI"`) instead of a key.
   Never put a key in `wrangler.toml`, `ai-proxy.js`, or any frontend file.
5. Copy the deployed Worker URL (e.g.
   `https://pocket-book-ai.<your-subdomain>.workers.dev`) into
   `AI_WORKER_URL` at the top of `index.html`'s script, and redeploy the
   site. The "AI Summary" card then appears at the top of `#/s/...`
   results.

## Security notes

- CORS is restricted to `https://minar-apps.github.io` only.
- Only `POST {question, entries:[{id,title,refs,explanation}]}` is
  accepted; questions are capped at 500 chars, 5 entries max.
- The Worker never sees any API key from the browser — the key stays a
  Cloudflare env secret. The frontend never holds a key at all.
- If no provider is configured, the Worker returns HTTP 500 and the app
  shows the Pocket Book entries with an error note — keyword search and
  Smart Search keep working.

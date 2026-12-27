# Twiggy Genie — Order Food Over MCP

**Twiggy Genie** is an AI food-ordering platform built on the **Model Context Protocol (MCP)**. Users can discover dishes, manage carts, and place orders across **6 Indian cities** (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**) either from external MCP clients (**MCP Inspector, Cursor, Claude Desktop**) or via the **Genie** Next.js web app—enforced end-to-end by deterministic TypeScript guardrails.

---

## Live Deployment & Verification Status

| Surface | Local URL | Production URL |
| :--- | :--- | :--- |
| **Genie Web App (Next.js)** | `http://localhost:3000` | https://twiggy-plum-eight.vercel.app *(Vercel, root dir `web`)* |
| **Commerce & MCP Server (Express)** | `http://localhost:4000` | https://twiggy-1b2a.onrender.com *(Render)* |
| **MCP Endpoint (Streamable HTTP)** | `http://localhost:4000/mcp` | `https://twiggy-1b2a.onrender.com/mcp` |
| **Eval Token Endpoint** | `POST http://localhost:4000/api/eval/token` | `POST https://twiggy-1b2a.onrender.com/api/eval/token` |

> **Incognito Verified Setup:** `CORS_ORIGIN` on Render should match `https://twiggy-plum-eight.vercel.app`, while `NEXT_PUBLIC_API_URL` and `MCP_SERVER_URL` on Vercel point to `https://twiggy-1b2a.onrender.com` and `https://twiggy-1b2a.onrender.com/mcp`.

---

## Test Logins & External MCP Setup

### 1. Pre-Seeded Web UI / API Login (`npm run db:seed`)
- **Email:** `demo@twiggy.app`
- **Password:** `twiggy123`
- **Profile:** `Bengaluru` · `veg` · no `peanut` · budget `₹800`

You can also click **Instant Demo Session (Veg · No Peanuts · Bengaluru)** on the login page in an incognito window to mint an isolated user automatically via `/api/eval/token`, or create a custom account via **Sign Up**.

### 2. Automated Eval Token (`POST /api/eval/token`)
```bash
curl -X POST https://twiggy-1b2a.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{ "token": "<jwt>" }`.

### 3. Connect via MCP Inspector / Cursor / Claude Desktop
Configure a **Streamable HTTP** MCP server:
- **URL:** `https://twiggy-1b2a.onrender.com/mcp` *(or `http://localhost:4000/mcp` locally)*
- **Header:** `Authorization: Bearer <jwt>`
- **Quick check with MCP Inspector CLI:**
  ```bash
  npx @modelcontextprotocol/inspector --cli https://twiggy-1b2a.onrender.com/mcp \
    --transport http \
    --header "Authorization: Bearer <jwt>" \
    --method tools/list
  ```
  All 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) expose strict Zod input & output schemas (`0` portability errors).

---

## Feature Status

| Requirement | Scope | Status | Highlights |
| :--- | :--- | :--- | :--- |
| **M1** | Auth & Profile | Implemented | Signup, Login, bcrypt + JWT auth, per-user cart/order isolation, city-address cross-validation |
| **M2** | Commerce API | Implemented | City/cuisine/veg/spice/price/rating/ETA search, Haversine ETA, carts, closed-restaurant block, 15s SSE lifecycle simulator |
| **M3** | MCP Server (`/mcp`) | Implemented | 8 typed Zod input + output schemas, Bearer auth, DB `OrderConfirmation` (`confirmation_id`, `cartHash`, 5-min TTL) |
| **M4** | Genie Agent | Implemented | Multi-turn cart edits, ask-vs-act rule, mandatory preview before confirmation, compact payloads & LLM failover |
| **M5** | Deterministic Guardrails | Implemented | Allergen firewall (incl. plurals like `peanuts`/`tree nuts`), 4-diet firewall, closed-restaurant lock, `>₹2,000` double confirm, 3-layer prompt-injection defense |
| **M6** | End-to-End Evals | Implemented | `evals/run_evals.ts` verifies `data/intents.json` constraints (`diet_ok`, `no_allergen`, budget, confirmation, injections) |
| **G1** | Streaming & Tool Traces | Implemented | Real-time data stream + collapsible `ToolTraceCard` badges (`MCP OK` / guardrail block codes) |
| **G2** | Past Order Memory | Implemented | `"Order your usual"` one-click cart reload + past-order prompt context |
| **G3** | Live Chat Tracking | Implemented | Inline `OrderTracker` (SSE) & `ScheduledOrderTracker` anchored directly under chat turns + clickable `OrderDetailModal` |
| **Bonus 1** | Voice Ordering & Hinglish | Implemented | Auto-VAD `MediaRecorder` + Groq Whisper (`/api/transcribe`), natural TTS output toggle, and full `EN / Hinglish` toggle |
| **Bonus 2** | Shared-Link Group Orders | Implemented | Host generates `/group/<code>` share link; friends contribute items checked against host diet/allergens with solo-cart import & checkout |
| **Bonus 3** | Weather & Meal Context | Implemented | Live Open-Meteo weather badge + IST time-of-day meal slot suggestions injected into Genie prompts |
| **Extra 1** | **Scheduled Orders (Time & Budget)** | Implemented | Order ahead via IST clock (`"after 1:40 pm"`) or relative delay (`"in 5 mins"`) within `max_budget`, atomic `SCHEDULED → PROCESSING → PLACED` scheduler, countdown card transitions live into 5-step delivery SSE |
| **Extra 2** | **UX, Validation & Cost Optimization** | Implemented | Strict city-address cross-validation, Copy/Edit/Re-request chat actions, clickable Order Detail Modal with ordered/delivered timestamps, initials avatar & warm welcome, and zero-LLM deterministic greeting fast path |

---

## Quick Start & `.env.example` Setup

1. **Configure `.env`** (copy from [`.env.example`](.env.example)):
   ```bash
   cp .env.example .env
   ```
   Key variables:
   - `DATABASE_URL` — Neon Postgres connection string
   - `JWT_SECRET` — Random secret string for signing auth & MCP bearer tokens
   - `PORT` (`4000`), `CORS_ORIGIN` (`http://localhost:3000`)
   - `NEXT_PUBLIC_API_URL` (`http://localhost:4000`), `MCP_SERVER_URL` (`http://localhost:4000/mcp`)
   - Free-tier LLM keys (configure any subset for automatic failover): `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`, `GEMINI_API_KEY`, or `OLLAMA_BASE_URL` / `OLLAMA_MODEL`

2. **Install & Seed Database (`120` restaurants, `3,000` dishes, `demo@twiggy.app`):**
   ```bash
   npm install
   npm run db:generate
   npm run db:push
   npm run db:seed
   ```

3. **Run Backend + Frontend:**
   ```bash
   npm run dev:server   # Express + MCP + Order Scheduler on http://localhost:4000
   npm run dev:web      # Next.js Genie UI on http://localhost:3000
   ```

4. **Run All Verification Suites:**
   ```bash
   npm test             # Server unit, guardrail, integration & validation fixtures (13 tests)
   npm run test:web     # Deterministic short-message fast-path tests (2 tests)
   npm run test:e2e     # Playwright Chromium E2E suite on isolated ports 3456/4456 (1 suite)
   npm run eval         # End-to-end eval harness against data/intents.json
   ```

---

## Evaluation Results (`evals/run_evals.ts`)

All **40 intents** from `data/intents.json` were benchmarked end-to-end against `/api/eval/token`, `/api/chat`, and `/mcp` (see [`evals/results.json`](evals/results.json)):

| Metric | v1 (Initial) | v2 (After Tool Adapter Fix) | v3 (Latest + `no_allergen` & `jain` Evals) |
| :--- | :--- | :--- | :--- |
| Intents Run | 40 | 40 | **40** |
| Task Success Rate | 0% (0/40) | 100% (40/40) | **100% (40/40)** |
| Constraint Violations | 40 | 0 | **0** |
| Avg Tool Calls / Intent | 0.00 | 0.95 | **2.92** |
| Avg Latency | 1,280 ms | 15,136 ms | **13,168 ms** |
| Total Tokens | 0 | 154,024 | **539,588** |
| Cost | $0.00 | $0.00 free tier (est. $0.0924 market) | **$0.00 free tier** (est. $0.3238 market) |

> **v1 → v2 → v3 Root Cause Fixes:** `@ai-sdk/mcp` returns AI SDK v5 `type: "dynamic"` tool descriptors (`inputSchema`), whereas `ai@4.3.0` expected `{ description, parameters, execute }` and threw `Unsupported tool type: dynamic`. Normalizing tools in `adaptMcpTools()` lifted pass rate from **0/40 → 40/40**, and adding `45s` per-provider abort timeouts + plural allergen matching in v3 raised average active tool execution to **2.92 calls/intent** with faster average latency (**13.17s**) and **0 constraint violations**.

---

## Deployment Guide (Render + Vercel)

1. **Backend (`server/`) on Render:**
   - Connect the GitHub repository in Render using [`render.yaml`](render.yaml) (Build Command: `npm install --include=dev && npm run db:generate && npm --workspace=server run build`, Start Command: `node server/dist/src/index.js`, Health Check Path: `/health`).
   - Add `DATABASE_URL` (Neon Postgres), `JWT_SECRET`, `NODE_ENV=production`, and `CORS_ORIGIN=https://twiggy-plum-eight.vercel.app`.
2. **Frontend (`web/`) on Vercel:**
   - Import the repo with **Root Directory** = `web`.
   - Set environment variables: `NEXT_PUBLIC_API_URL=https://twiggy-1b2a.onrender.com`, `MCP_SERVER_URL=https://twiggy-1b2a.onrender.com/mcp`, and LLM keys (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`).
3. **Final Smoke Check (Incognito Window):**
   - Open https://twiggy-plum-eight.vercel.app in incognito, sign in with `demo@twiggy.app` / `twiggy123` (or **Instant Demo Session**), run a search + checkout + scheduled order, and verify `ToolTraceCard` + live `OrderTracker`.

---

## AI Usage Log

| Stage | AI Tool / Model Used | How It Was Used & Human Verification Applied |
| :--- | :--- | :--- |
| **Scaffolding & Docs** | Antigravity Coding Agent | Drafted Prisma schema, Express routes, shadcn/ui components, `README.md`, and `ARCHITECTURE.md`; all tool contracts, schemas, and DB queries verified against dataset invariants. |
| **MCP & AI SDK Debugging** | Antigravity + Live Evals | Diagnosed `@ai-sdk/mcp` `inputSchema` vs `ai@4.3.0` `parameters` mismatch during `evals/run_evals.ts`, fixing `0/40 -> 40/40`. |
| **Runtime Inference Chain** | Groq (`gpt-oss-120b`, `qwen3.8-27b`, `gpt-oss-20b`), OpenRouter (`gemma-4-26b-a4b-it:free`), Mistral, Gemini, Ollama | Configured deterministic failover (`web/lib/llm.ts`), Gemini 3 `thought_signature` propagation, compact MCP responses, and a `$0` deterministic short-message fast path (`web/lib/shortReplies.ts`). |
| **Voice Recognition** | Groq Whisper (`whisper-large-v3-turbo`) | Integrated behind `/api/transcribe` with browser `AudioContext` RMS silence detection and Indian food/Hinglish vocabulary prompting. |
| **Testing & Bug Fixes** | Playwright + Node `node:test` Fixtures | Caught and fixed a React StrictMode impure anchor updater bug, `fetchOrders`/`listScheduledOrders` race conditions, allergen plural matching (`peanuts`/`tree nuts`), and city-address validation gaps. |

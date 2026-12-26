# Twiggy Genie — Order Food Over MCP

**Twiggy Genie** is an AI food-ordering ecosystem built on the **Model Context Protocol (MCP)**. Users can order food across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**) either from external MCP clients (MCP Inspector, Cursor, Claude Desktop) or through the **Genie** Next.js web app—backed by deterministic TypeScript guardrails.

---

## Key Features

- **Twiggy Commerce API (`/api/*`):** Express + TypeScript + Prisma + Neon Postgres seeded with 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`). Includes Haversine distance-based delivery ETA, user profiles (`veg`, `jain`, `eggetarian`, `nonveg`, `allergens[]`, `budget`), cart isolation, and an SSE live order simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **Remote Streamable HTTP MCP Server (`/mcp`):** Authenticated per user via `Authorization: Bearer <token>`, exposing 8 strictly typed Zod tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
- **Deterministic Guardrails (`server/src/services/guardrails.ts`):**
  - Allergen firewall (`GUARDRAIL_ALLERGEN_BLOCK`)
  - 4-value diet firewall (`GUARDRAIL_DIET_BLOCK`)
  - Closed-restaurant hard block (`GUARDRAIL_RESTAURANT_CLOSED`)
  - Single-use DB-backed `confirmation_id` bound to `(userId, cartHash)` with 5-minute TTL
  - High-value (>₹2,000) double-confirmation gate (`HIGH_VALUE_RECONFIRM_REQUIRED`)
  - 3-layer prompt-injection defense (catalog sanitizer, immutable DB delivery address, untrusted-data system prompt)
- **Genie Web App (`/web`):** Next.js App Router + Tailwind CSS + Vercel AI SDK (`@ai-sdk/mcp`) with streaming chat, collapsible Tool-Call Trace Cards, live cart & profile editor, "Order your usual", live SSE order tracker, Web Speech API voice ordering, Hinglish support, and IST time-of-day meal awareness.

---

## Evaluation Results (`evals/run_evals.ts`)

All **40 intents** from `data/intents.json` were executed end-to-end against `/api/eval/token`, `/api/chat`, and `/mcp`:

| Metric | v1 (Initial) | v2 (After Commit 11 Fix) |
| :--- | :--- | :--- |
| Intents Run | 40 | **40** |
| Task Success Rate | 0% (0/40) | **100% (40/40)** |
| Constraint Violations | 40 | **0** |
| Avg Tool Calls / Intent | 0.00 | **0.95** |
| Avg Latency | 1,280 ms | **15,136 ms** |
| Total Tokens | 0 | **154,024** |
| Cost | $0.00 | **$0.00 actual on free tier** (est. $0.0924 market) |

> **v1 → v2 Root Cause Fix (Commit 11):** `@ai-sdk/mcp` returns AI SDK v5 `type: "dynamic"` tool descriptors (`inputSchema`), which caused `ai` v4.3.0 to throw `Unsupported tool type: dynamic`. Updating `adaptMcpTools()` in `web/app/api/chat/route.ts` to normalize each MCP tool to `{ description, parameters, execute }` lifted the pass rate from **0/40 → 40/40** with **0 constraint violations**.

---

## Quick Start (Local Development)

1. **Configure `.env`** (copy from `.env.example`):
   ```bash
   cp .env.example .env
   ```
   Set `DATABASE_URL` (Neon Postgres), `JWT_SECRET`, and at least one free-tier LLM key (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`) or local Ollama.

2. **Install & Seed Database:**
   ```bash
   npm install
   npm run db:generate
   npm run db:push
   npm run db:seed
   ```

3. **Run Backend + Frontend:**
   ```bash
   npm run dev:server   # Express + MCP server on http://localhost:4000
   npm run dev:web      # Next.js Genie UI on http://localhost:3000
   ```

4. **Run Tests & Evals:**
   ```bash
   npm test             # Unit + integration tests (7/7 passing)
   npm run eval         # Runs data/intents.json against /api/chat and /mcp
   ```

---

## Eval Token & External MCP Client Setup

### Mint an Isolated Eval Token
```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{ "token": "<jwt>" }`.

### Connect via MCP Inspector / Cursor / Claude Desktop
Configure a **Streamable HTTP** MCP server:
- **URL:** `http://localhost:4000/mcp` (or your deployed Render URL + `/mcp`)
- **Header:** `Authorization: Bearer <jwt>`

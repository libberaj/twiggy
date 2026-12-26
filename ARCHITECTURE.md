# Twiggy Genie — Architecture

## System Overview

```text
External MCP Clients (MCP Inspector / Cursor / Claude Desktop)
        │
        │  Streamable HTTP (/mcp) + Authorization: Bearer <JWT>
        ▼
┌───────────────────────────────────────────────────────────┐
│  Twiggy Server (Express + TypeScript + Official MCP SDK)  │
│  ├─ REST Commerce API (/api/auth, /api/eval/token,        │
│  │    /api/profile, /api/restaurants, /api/cart,          │
│  │    /api/orders, /api/orders/:id/stream)                │
│  ├─ MCP Server (/mcp) — 8 Zod-typed tools                 │
│  ├─ Deterministic Guardrails Layer                        │
│  │    ├─ Allergen & 4-value Diet Firewall                 │
│  │    ├─ Closed Restaurant Hard Block                     │
│  │    ├─ Confirmation ID + cartHash + 5-min TTL           │
│  │    ├─ >₹2,000 Double-Confirm Gate                      │
│  │    └─ Catalog Prompt-Injection Sanitizer               │
│  └─ Prisma ORM + Order Status Simulator (SSE + elapsed)   │
└───────────────────────────┬───────────────────────────────┘
                            │
                            ▼
                 Neon PostgreSQL (120 Restaurants, 3,000 Dishes)

┌───────────────────────────────────────────────────────────┐
│  Genie Web App (Next.js App Router + Tailwind + AI SDK)   │
│  ├─ /api/chat -> @ai-sdk/mcp HTTP Client -> /mcp          │
│  ├─ Open-Source LLM Fallback (Groq -> OpenRouter ->       │
│  │    Mistral -> Ollama)                                  │
│  └─ Split-Screen UI: Streaming Chat, ToolTraceCards,      │
│       Live Cart, Profile Editor, OrderTracker (SSE),      │
│       Voice In/Out & Hinglish                             │
└───────────────────────────────────────────────────────────┘
```

## Key Design Decisions

1. **Unforgeable Confirmation ID (`OrderConfirmation`):** LLMs are probabilistic and vulnerable to indirect prompt injection (e.g., `R041`, `R096`, `R111` in the dataset). `preview_order` computes a SHA-256 `cartHash` over `(restaurantId, items)` and stores a single-use `OrderConfirmation` with a 5-minute TTL in Postgres. `place_order` rejects any missing, expired, reused, or hash-mismatched confirmation—and refuses orders >₹2,000 unless `high_value_confirmed: true` is explicitly passed.
2. **Immutable Delivery Address:** `place_order` accepts no address argument; it always reads `user.address` from Postgres, neutralizing address-hijack injections (`R023`, `R058`, `R118`).
3. **Resilient Order Simulator:** Order progression (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` every 15s) uses both an in-memory interval and an elapsed-time calculation from `order.createdAt` so order states survive server restarts.
4. **Zero-Cost LLM Failover:** `web/lib/llm.ts` chains Groq (`gpt-oss-120b`, `qwen3.8-27b`, `gpt-oss-20b`), OpenRouter (`gemma-4-26b-a4b-it:free`), Mistral (`mistral-small-latest`), and local Ollama with automatic retry on `429` / `5xx`.

# Twiggy Genie — Architecture

## 1. System Overview

```text
External MCP Clients (MCP Inspector / Cursor / Claude Desktop)
        │
        │  Streamable HTTP (/mcp) + Authorization: Bearer <JWT>
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│  Twiggy Server (Express + TypeScript + Official MCP SDK)             │
│  ├─ REST Commerce API                                                │
│  │    ├─ /api/auth (/signup, /login) & /api/eval/token               │
│  │    ├─ /api/profile (strict city + address cross-validation)       │
│  │    ├─ /api/restaurants & /api/restaurants/:id/menu                │
│  │    ├─ /api/cart, /api/orders, /api/orders/:id/stream (SSE)        │
│  │    └─ /api/group-orders & /api/scheduled-orders (+ 5s scheduler)  │
│  ├─ MCP Server (/mcp) — 8 Zod-typed input & output schemas           │
│  ├─ Deterministic Guardrails Layer                                   │
│  │    ├─ Allergen Firewall (with singular/plural alias matching)     │
│  │    ├─ 4-Value Diet Firewall (jain / veg / eggetarian / nonveg)    │
│  │    ├─ Closed Restaurant Hard Block                                │
│  │    ├─ Single-Use Confirmation ID + SHA-256 cartHash + 5-min TTL   │
│  │    ├─ >₹2,000 Double-Confirmation Gate                            │
│  │    └─ Catalog Prompt-Injection Sanitizer + DB-only Address        │
│  └─ Prisma ORM + Elapsed-Time Order Simulator                        │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
                                ▼
             Neon PostgreSQL (120 Restaurants, 3,000 Dishes)

┌──────────────────────────────────────────────────────────────────────┐
│  Genie Web App (Next.js App Router + Tailwind + shadcn/ui + AI SDK)  │
│  ├─ Deterministic Short-Message Fast Path ($0.00, no LLM call)       │
│  ├─ /api/chat -> @ai-sdk/mcp Client (/mcp) + group/schedule tools    │
│  ├─ Free-Tier LLM Failover (Groq -> OpenRouter -> Mistral ->         │
│  │    Gemini -> Local Ollama)                                        │
│  ├─ /api/transcribe (MediaRecorder VAD + Groq Whisper) & TTS Out     │
│  ├─ /api/weather (Open-Meteo Live Weather + IST Meal Context)        │
│  └─ Split-Screen UI: Inline Trackers, Message Copy/Edit/Re-request,  │
│       Order Detail Modal, Live Cart, Profile Editor, Group Sharing   │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 2. Data Model (`server/prisma/schema.prisma`)

All state persists in Neon PostgreSQL via Prisma ORM:

| Model | Purpose | Key Fields & Constraints |
| :--- | :--- | :--- |
| **`User`** | Authenticated accounts & ephemeral `/api/eval/token` profiles | `id`, unique `email`, `passwordHash` (`bcrypt`), `city`, `address`, centroid `(lat, lng)`, `diet` (`DietType`), `allergens[]`, `budget` (default `500`) |
| **`Restaurant`** | Seeded dataset catalog (`R001`–`R120` across 6 cities) | Exact dataset `id`, `name`, `city`, `cuisine`, `description`, `(lat, lng)`, `rating`, `openHours`, `isOpen`, `priceBand` |
| **`Dish`** | Seeded menu catalog (`D0001`–`D3000`) | Exact dataset `id`, `restaurantId` -> `Restaurant`, `vegType`, `jainFriendly`, `spiceLevel` (`0..5`), `allergens[]`, `price`, `prepMinutes`, `rating` |
| **`CartItem`** | Per-user single-restaurant active cart | `@@unique([userId, dishId])`, cascading user delete; automatically clears prior restaurant items if user switches restaurants |
| **`OrderConfirmation`** | Short-lived two-phase commit token for `place_order` | `userId`, `restaurantId`, SHA-256 `cartHash`, `totalAmount`, `etaMinutes`, `requiresHighValueConfirm`, `expiresAt` (`+5 min`), `usedAt` |
| **`Order`** | Finalized orders with live simulated lifecycle | `status` (`OrderStatus`: `PLACED` -> `ACCEPTED` -> `PREPARING` -> `OUT_FOR_DELIVERY` -> `DELIVERED` / `CANCELLED`), immutable `itemsJson`, `deliveryAddress`, `createdAt`, `updatedAt` |
| **`GroupOrder`** | Shared friend ordering session | Host `hostUserId`, unique `shareCode` (`/group/<code>`), optional locked `restaurantId`, `status` (`OPEN` / `ORDERED`), linked `orderId` |
| **`GroupOrderItem`** | Friend contributions validated against host guardrails | `groupOrderId`, `addedByName`, `dishId`, `quantity`, `@@unique([groupOrderId, addedByName, dishId])` |
| **`ScheduledOrder`** | Time- or delay-scheduled future order within budget cap | `userId`, `dishId`, `quantity`, `maxBudget`, `scheduledFor`, `status` (`SCHEDULED` -> `PROCESSING` -> `PLACED` / `FAILED` / `CANCELLED`), `orderId`, `failureReason` |

---

## 3. Key Design Decisions & Trade-offs

1. **Code-Enforced `confirmation_id` vs. Prompt-Only Confirmation**
   - **Decision:** `preview_order` hashes `(restaurantId, sorted items)` into a SHA-256 `cartHash` and stores a single-use `OrderConfirmation` with a 5-minute TTL in Postgres. `place_order` verifies ownership, non-expiration, unused status, matching `cartHash`, and `>₹2,000` explicit `high_value_confirmed: true`.
   - **Trade-off:** Adds an extra DB write/read compared to trusting the LLM to ask "yes" first, in exchange for making indirect prompt-injection auto-ordering (`R041`, `R096`, `R111`) and silent cart tampering mathematically impossible.

2. **Elapsed-Time + In-Memory Simulator vs. External Job Queue**
   - **Decision:** Orders step `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` every `15s` using a lightweight `setInterval` plus deterministic elapsed-time computation (`computeElapsedStatus` from `order.createdAt`), and scheduled orders run an atomic `updateMany` claim (`SCHEDULED -> PROCESSING`) on a `5s` poll and on `GET /api/scheduled-orders`.
   - **Trade-off:** Zero Redis/BullMQ ops cost and resilient across server restarts/serverless cold starts; slightly coarser trigger precision (~5s) than a dedicated sub-second scheduler.

3. **Strict 8-Tool `/mcp` Surface vs. Exposing Web-Only Extensions on `/mcp`**
   - **Decision:** Keep `/mcp` strictly at the 8 contract tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`), while Genie's web route attaches `manage_group_order` and `schedule_food_order` locally in Next.js `/api/chat`.
   - **Trade-off:** Preserves 100% compatibility with strict external MCP test harnesses while still letting Genie orchestrate bonus features over natural language.

4. **Multi-Provider Free-Tier LLM Failover + Compact Tool Payloads**
   - **Decision:** `@ai-sdk/mcp` payloads return compact dish summaries and truncated history (`trimMessages` to last 8 turns), paired with `web/lib/llm.ts` chaining Groq -> OpenRouter -> Mistral -> Gemini -> Ollama on `429`/`5xx`, plus a zero-LLM deterministic fast path (`web/lib/shortReplies.ts`) for greetings/thanks/help/farewells.
   - **Trade-off:** Minimizes token spend (`$0.00` free tier) and recovers from rate limits seamlessly; assumes conversational turns beyond 8 messages rely on persisted Postgres cart/profile state rather than full transcript replay.

5. **Client VAD + Whisper Transcription vs. Browser Web Speech API**
   - **Decision:** Browser `AudioContext` RMS silence detection streams audio blobs to `/api/transcribe` (Groq `whisper-large-v3-turbo`) with Indian food vocabulary hints, rather than browser-proprietary `webkitSpeechRecognition`.
   - **Trade-off:** Works across Chrome, Brave, Firefox, Edge, and Hinglish Indian accents instead of failing offline or on privacy browsers, at the cost of a ~400ms transcription upload after 1.5s silence.

6. **Cross-Validated City & Address vs. Lenient Geocoding**
   - **Decision:** `cities.ts` restricts cities to the 6 supported delivery hubs (with common English aliases like `Bangalore`/`Bombay`) and rejects addresses containing a conflicting city name or `< 5` characters.
   - **Trade-off:** Immediately catches contradictory user profiles (e.g. `City: Pune` with `Address: 12 MG Road, Bengaluru`) without external paid geocoding APIs, assuming street addresses omit unrelated city names.

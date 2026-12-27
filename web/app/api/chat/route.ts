import { experimental_createMCPClient } from "@ai-sdk/mcp";
import {
  convertToCoreMessages,
  formatDataStreamPart,
  generateText,
  streamText,
  tool,
  type CoreMessage,
  type Message,
  type ToolSet,
} from "ai";
import { z } from "zod";
import { getLlmCandidates, withLlmFallback } from "@/lib/llm";
import { buildGenieSystemPrompt, getIstMealContext } from "@/lib/prompt";
import { matchDeterministicShortReply } from "@/lib/shortReplies";
import { getCityWeather } from "@/lib/weather";

function adaptMcpTools(rawTools: Record<string, unknown>): ToolSet {
  const adapted: Record<string, unknown> = {};
  for (const [name, toolDef] of Object.entries(rawTools)) {
    const t = toolDef as Record<string, unknown>;
    adapted[name] = {
      description: t.description,
      parameters: t.parameters ?? t.inputSchema,
      execute: t.execute,
    };
  }
  return adapted as ToolSet;
}

function getMcpUrl(): string {
  if (process.env.MCP_SERVER_URL) return process.env.MCP_SERVER_URL;
  const base = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  return `${base.replace(/\/$/, "")}/mcp`;
}

function createGroupOrderTool(token: string): ToolSet {
  const apiBase = getMcpUrl().replace(/\/mcp\/?$/, "");
  return {
    manage_group_order: tool({
      description:
        "Create a shared group order link, list open group orders, or add the user's current solo cart items into a group order.",
      parameters: z.object({
        action: z.enum(["list", "create", "add_cart"]),
        shareCode: z.string().optional().describe("Existing shareCode for add_cart (auto-uses latest open group or creates one if omitted)"),
      }),
      execute: async ({ action, shareCode }) => {
        const headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        };
        if (action === "list") {
          const r = await fetch(`${apiBase}/api/group-orders`, { headers });
          return r.json();
        }
        if (action === "create") {
          const r = await fetch(`${apiBase}/api/group-orders`, { method: "POST", headers });
          return r.json();
        }
        let target = shareCode;
        if (!target) {
          const openRes = await fetch(`${apiBase}/api/group-orders`, { headers });
          const openData = (await openRes.json()) as {
            groupOrders?: Array<{ groupOrder: { shareCode: string } }>;
          };
          target = openData.groupOrders?.[0]?.groupOrder.shareCode;
          if (!target) {
            const created = (await (
              await fetch(`${apiBase}/api/group-orders`, { method: "POST", headers })
            ).json()) as { groupOrder: { shareCode: string } };
            target = created.groupOrder.shareCode;
          }
        }
        const addRes = await fetch(`${apiBase}/api/group-orders/${target}/add-cart`, {
          method: "POST",
          headers,
          body: "{}",
        });
        const data = await addRes.json();
        return addRes.ok ? data : { isError: true, ...data };
      },
    }),
    schedule_food_order: tool({
      description:
        "Schedule an automatic food order at a future IST time (e.g. '13:40' for 1:40 PM) or after a delay (e.g. delay_minutes: 5), enforcing guardrails and max_budget. Also supports listing or cancelling scheduled orders.",
      parameters: z.object({
        action: z.enum(["schedule", "list", "cancel"]),
        dish_id: z.string().optional().describe("Exact dish ID to schedule (e.g. D0001)"),
        quantity: z.number().int().min(1).max(50).optional().default(1),
        time_ist: z.string().optional().describe("24h IST time HH:mm (e.g. '13:40' for 1:40 PM)"),
        delay_minutes: z.number().positive().optional().describe("Minutes from now (e.g. 5)"),
        max_budget: z.number().int().positive().optional().describe("Maximum allowed total in INR"),
        high_value_confirmed: z.boolean().optional(),
        scheduled_order_id: z.string().optional().describe("ID when action='cancel'"),
      }),
      execute: async (args) => {
        const headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        };
        if (args.action === "list") {
          const r = await fetch(`${apiBase}/api/scheduled-orders`, { headers });
          return r.json();
        }
        if (args.action === "cancel") {
          if (!args.scheduled_order_id) return { isError: true, error: "scheduled_order_id is required" };
          const r = await fetch(`${apiBase}/api/scheduled-orders/${args.scheduled_order_id}/cancel`, {
            method: "POST",
            headers,
          });
          const data = await r.json();
          return r.ok ? data : { isError: true, ...data };
        }
        const r = await fetch(`${apiBase}/api/scheduled-orders`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            dish_id: args.dish_id,
            quantity: args.quantity,
            time_ist: args.time_ist,
            delay_minutes: args.delay_minutes,
            max_budget: args.max_budget,
            high_value_confirmed: args.high_value_confirmed,
          }),
        });
        const data = await r.json();
        return r.ok ? data : { isError: true, ...data };
      },
    }),
  };
}

async function fetchPastOrdersSummary(token: string): Promise<string | undefined> {
  try {
    const apiBase = getMcpUrl().replace(/\/mcp\/?$/, "");
    const res = await fetch(`${apiBase}/api/orders`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      orders?: Array<{
        restaurantName?: string;
        restaurantId: string;
        itemsJson?: Array<{ dishId: string; name: string; quantity: number }>;
      }>;
    };
    const recent = (data.orders ?? []).slice(0, 2);
    if (recent.length === 0) return undefined;
    return recent
      .map((o) => {
        const items = (o.itemsJson ?? [])
          .map((i) => `${i.quantity}x ${i.name} [${i.dishId}]`)
          .join(", ");
        return `${o.restaurantName || o.restaurantId}: ${items}`;
      })
      .join(" | ");
  } catch {
    return undefined;
  }
}

// Cap multi-turn history to keep free-tier TPM low; tool state lives in Postgres anyway.
function trimMessages(messages: CoreMessage[]): CoreMessage[] {
  return messages.length > 8 ? messages.slice(-8) : messages;
}

async function streamWithFallback(params: {
  system: string;
  messages: CoreMessage[];
  tools: ToolSet;
  onFinishAll: () => Promise<void>;
}): Promise<Response> {
  const candidates = getLlmCandidates();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let lastErrorText = "All LLM providers failed";

  for (let idx = 0; idx < candidates.length; idx++) {
    const candidate = candidates[idx];
    let streamError: unknown = null;
    const result = streamText({
      model: candidate.model,
      system: params.system,
      messages: params.messages,
      tools: params.tools,
      maxSteps: 8,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(45_000),
      onError: ({ error }) => {
        streamError = error;
      },
    });

    const dataStream = result.toDataStream({
      getErrorMessage: (err) => (err instanceof Error ? err.message : String(err)),
    });
    const reader = dataStream.getReader();
    const buffered: Uint8Array[] = [];
    let failedBeforeContent = false;

    while (true) {
      let readRes: ReadableStreamReadResult<Uint8Array>;
      try {
        readRes = await reader.read();
      } catch (err) {
        failedBeforeContent = true;
        lastErrorText = err instanceof Error ? err.message : String(err);
        break;
      }
      if (readRes.done) break;
      const text = decoder.decode(readRes.value, { stream: true });
      const lines = text.split("\n").filter(Boolean);
      const errLine = lines.find((l) => l.startsWith("3:"));
      if (errLine || streamError) {
        failedBeforeContent = true;
        lastErrorText = errLine ? errLine.slice(2) : String(streamError);
        await reader.cancel().catch(() => {});
        break;
      }
      buffered.push(readRes.value);
      if (lines.some((l) => l.startsWith("0:") || l.startsWith("9:"))) {
        break;
      }
    }

    if (failedBeforeContent) {
      console.warn(`[Genie] Failing over from ${candidate.id}: ${lastErrorText}`);
      continue;
    }

    const outputStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const chunk of buffered) controller.enqueue(chunk);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const text = decoder.decode(value, { stream: true });
            const lines = text.split("\n").filter(Boolean);
            const errLine = lines.find((l) => l.startsWith("3:"));
            if (errLine && idx + 1 < candidates.length) {
              // Mid-stream 429 on multi-step tool call: recover cleanly with next fallback model.
              console.warn(`[Genie] Mid-stream failover from ${candidate.id}: ${errLine.slice(2)}`);
              await reader.cancel().catch(() => {});
              const { result: recovered } = await withLlmFallback(
                (c) =>
                  generateText({
                    model: c.model,
                    system: params.system,
                    messages: params.messages,
                    tools: params.tools,
                    maxSteps: 6,
                    maxRetries: 1,
                  }),
                idx + 1,
              );
              controller.enqueue(encoder.encode(formatDataStreamPart("text", recovered.text)));
              controller.enqueue(
                encoder.encode(
                  formatDataStreamPart("finish_message", {
                    finishReason: "stop",
                    usage: recovered.usage,
                  }),
                ),
              );
              controller.close();
              return;
            }
            controller.enqueue(value);
          }
          controller.close();
        } catch (err) {
          controller.enqueue(
            encoder.encode(
              formatDataStreamPart("error", err instanceof Error ? err.message : String(err)),
            ),
          );
          controller.close();
        } finally {
          await params.onFinishAll();
        }
      },
      async cancel() {
        await reader.cancel().catch(() => {});
        await params.onFinishAll();
      },
    });

    return new Response(outputStream, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Vercel-AI-Data-Stream": "v1",
      },
    });
  }

  await params.onFinishAll();
  return Response.json({ error: lastErrorText }, { status: 429 });
}

export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization");
  const body = (await req.json()) as {
    messages?: Array<Message | CoreMessage>;
    token?: string;
    stream?: boolean;
    hinglish?: boolean;
    city?: string;
    userName?: string;
  };

  const token =
    authHeader?.replace(/^Bearer\s+/i, "").trim() || body.token?.trim();

  if (!token) {
    return Response.json({ error: "Missing Bearer token" }, { status: 401 });
  }

  const rawMessages = body.messages ?? [];
  const hasUiMessages = rawMessages.some(
    (m) => "id" in m || "parts" in m || "toolInvocations" in m,
  );
  const converted: CoreMessage[] = hasUiMessages
    ? convertToCoreMessages(rawMessages as Omit<Message, "id">[])
    : (rawMessages as CoreMessage[]);
  const messages = trimMessages(converted);
  const shouldStream = body.stream !== false;

  const lastMessage = messages[messages.length - 1];
  const lastUserText =
    lastMessage?.role === "user"
      ? typeof lastMessage.content === "string"
        ? lastMessage.content
        : lastMessage.content
            .filter((p): p is { type: "text"; text: string } => p.type === "text")
            .map((p) => p.text)
            .join(" ")
      : "";

  const fastReply = matchDeterministicShortReply(lastUserText, {
    hinglish: body.hinglish === true,
    mealSlot: getIstMealContext().mealSlot,
    userName: body.userName,
  });

  if (fastReply) {
    if (!shouldStream) {
      return Response.json({
        text: fastReply,
        toolCalls: [],
        toolResults: [],
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        provider: "deterministic-fast-path",
      });
    }
    const streamPayload =
      formatDataStreamPart("text", fastReply) +
      formatDataStreamPart("finish_message", {
        finishReason: "stop",
        usage: { promptTokens: 0, completionTokens: 0 },
      });
    return new Response(streamPayload, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Vercel-AI-Data-Stream": "v1",
        "X-Genie-Fast-Path": "deterministic",
      },
    });
  }

  const mcpClient = await experimental_createMCPClient({
    transport: {
      type: "http",
      url: getMcpUrl(),
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  try {
    const [rawTools, pastOrdersSummary, weather] = await Promise.all([
      mcpClient.tools(),
      fetchPastOrdersSummary(token),
      getCityWeather(body.city || "Bengaluru"),
    ]);
    const tools: ToolSet = {
      ...adaptMcpTools(rawTools),
      ...createGroupOrderTool(token),
    };
    const system = buildGenieSystemPrompt({
      ...getIstMealContext(),
      weatherSummary: weather ? `${weather.city} (${weather.label}) — ${weather.hint}` : undefined,
      pastOrdersSummary,
      hinglish: body.hinglish === true,
    });

    if (!shouldStream) {
      const { result, candidate } = await withLlmFallback((c) =>
        generateText({
          model: c.model,
          system,
          messages,
          tools,
          maxSteps: 8,
          maxRetries: 1,
          abortSignal: AbortSignal.timeout(45_000),
        }),
      );
      await mcpClient.close();
      const toolCalls = result.steps.flatMap((s) =>
        (s.toolCalls ?? []).map((tc) => ({
          toolName: tc.toolName,
          args: tc.args,
        })),
      );
      const toolResults = result.steps.flatMap((s) =>
        ((s.toolResults ?? []) as Array<{ toolName: string; result: unknown }>).map((tr) => ({
          toolName: tr.toolName,
          result: tr.result,
        })),
      );
      return Response.json({
        text: result.text,
        toolCalls,
        toolResults,
        usage: result.usage,
        provider: candidate.id,
      });
    }

    return await streamWithFallback({
      system,
      messages,
      tools,
      onFinishAll: () => mcpClient.close().catch(() => {}),
    });
  } catch (err) {
    await mcpClient.close().catch(() => {});
    const message = err instanceof Error ? err.message : "Agent error";
    return Response.json({ error: message }, { status: 500 });
  }
}

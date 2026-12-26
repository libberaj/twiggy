import { experimental_createMCPClient } from "@ai-sdk/mcp";
import {
  convertToCoreMessages,
  generateText,
  streamText,
  type CoreMessage,
  type Message,
  type ToolSet,
} from "ai";
import { getLlmCandidates, withLlmFallback } from "@/lib/llm";
import { buildGenieSystemPrompt, getIstMealContext } from "@/lib/prompt";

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

async function streamWithFallback(params: {
  system: string;
  messages: CoreMessage[];
  tools: ToolSet;
  onFinishAll: () => Promise<void>;
}): Promise<Response> {
  const candidates = getLlmCandidates();
  const decoder = new TextDecoder();
  let lastErrorText = "All LLM providers failed";

  for (const candidate of candidates) {
    let streamError: unknown = null;
    const result = streamText({
      model: candidate.model,
      system: params.system,
      messages: params.messages,
      tools: params.tools,
      maxSteps: 8,
      maxRetries: 0,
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

    // Peek until we get either real content/tool output or an initial provider error (e.g. 429 TPM).
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      const lines = text.split("\n").filter(Boolean);
      const errLine = lines.find((l) => l.startsWith("3:"));
      if (errLine || streamError) {
        failedBeforeContent = true;
        lastErrorText = errLine ? errLine.slice(2) : String(streamError);
        await reader.cancel().catch(() => {});
        break;
      }
      buffered.push(value);
      if (lines.some((l) => l.startsWith("0:") || l.startsWith("9:"))) {
        break;
      }
    }

    if (failedBeforeContent) {
      console.warn(`[Genie] Failing over from ${candidate.id}: ${lastErrorText}`);
      continue;
    }

    // Stream succeeded in starting — forward buffered chunks + remaining stream.
    const outputStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const chunk of buffered) controller.enqueue(chunk);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            controller.enqueue(value);
          }
          controller.close();
        } catch (err) {
          controller.error(err);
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
  const messages: CoreMessage[] = hasUiMessages
    ? convertToCoreMessages(rawMessages as Omit<Message, "id">[])
    : (rawMessages as CoreMessage[]);
  const shouldStream = body.stream !== false;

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
    const tools = adaptMcpTools(await mcpClient.tools());
    const system = buildGenieSystemPrompt(getIstMealContext());

    if (!shouldStream) {
      const { result, candidate } = await withLlmFallback((c) =>
        generateText({
          model: c.model,
          system,
          messages,
          tools,
          maxSteps: 8,
          maxRetries: 0,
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

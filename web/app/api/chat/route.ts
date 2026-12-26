import { experimental_createMCPClient } from "@ai-sdk/mcp";
import {
  convertToCoreMessages,
  generateText,
  streamText,
  type CoreMessage,
  type Message,
  type ToolSet,
} from "ai";
import { withLlmFallback } from "@/lib/llm";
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

export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization");
  const body = (await req.json()) as {
    messages?: CoreMessage[];
    token?: string;
    stream?: boolean;
  };

  const token =
    authHeader?.replace(/^Bearer\s+/i, "").trim() || body.token?.trim();

  if (!token) {
    return Response.json({ error: "Missing Bearer token" }, { status: 401 });
  }

  const rawMessages = (body.messages ?? []) as Array<Message | CoreMessage>;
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

    const { result } = await withLlmFallback(async (c) =>
      streamText({
        model: c.model,
        system,
        messages,
        tools,
        maxSteps: 8,
        onError: ({ error }) => {
          console.error(`[Genie ${c.id}] stream error:`, error);
        },
        onFinish: async () => {
          await mcpClient.close().catch(() => {});
        },
      }),
    );

    return result.toDataStreamResponse({
      getErrorMessage: (err) => (err instanceof Error ? err.message : "Stream error"),
    });
  } catch (err) {
    await mcpClient.close().catch(() => {});
    const message = err instanceof Error ? err.message : "Agent error";
    return Response.json({ error: message }, { status: 500 });
  }
}

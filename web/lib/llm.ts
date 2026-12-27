import fs from "node:fs";
import path from "node:path";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV1 } from "ai";

let envLoaded = false;

export function ensureEnvLoaded() {
  if (envLoaded) return;
  envLoaded = true;
  for (const candidate of [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../.env"),
  ]) {
    if (fs.existsSync(candidate)) {
      try {
        process.loadEnvFile?.(candidate);
      } catch {
        // Ignore if unsupported
      }
      break;
    }
  }
}

// Gemini 3.x OpenAI-compatible endpoint requires extra_content.google.thought_signature on tool_calls.
const thoughtSignatures = new Map<string, unknown>();

function saveSignaturesFromPayload(obj: unknown) {
  if (!obj || typeof obj !== "object") return;
  const choices = (obj as { choices?: Array<Record<string, unknown>> }).choices;
  if (!Array.isArray(choices)) return;
  for (const ch of choices) {
    const container = (ch.delta ?? ch.message) as { tool_calls?: Array<Record<string, unknown>> } | undefined;
    for (const tc of container?.tool_calls ?? []) {
      if (typeof tc.id === "string" && tc.extra_content) {
        if (thoughtSignatures.size > 500) {
          const oldest = thoughtSignatures.keys().next().value;
          if (oldest) thoughtSignatures.delete(oldest);
        }
        thoughtSignatures.set(tc.id, tc.extra_content);
      }
    }
  }
}

function createGeminiFetch(): typeof fetch {
  return async (input, init) => {
    let nextInit = init;
    if (typeof init?.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as { messages?: Array<Record<string, unknown>> };
        let mutated = false;
        for (const msg of parsed.messages ?? []) {
          if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
            for (const tc of msg.tool_calls as Array<Record<string, unknown>>) {
              if (!tc.extra_content && typeof tc.id === "string") {
                tc.extra_content = thoughtSignatures.get(tc.id) ?? {
                  google: { thought_signature: "skip_thought_signature_validator" },
                };
                mutated = true;
              }
            }
          }
        }
        if (mutated) {
          nextInit = { ...init, body: JSON.stringify(parsed) };
        }
      } catch {
        // Ignore non-JSON body
      }
    }

    const res = await fetch(input, nextInit);
    const ct = res.headers.get("content-type") ?? "";
    if (!res.body) return res;

    if (ct.includes("application/json")) {
      const clone = res.clone();
      clone
        .json()
        .then(saveSignaturesFromPayload)
        .catch(() => {});
      return res;
    }

    if (ct.includes("text/event-stream")) {
      const decoder = new TextDecoder();
      let buf = "";
      const tap = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
          buf += decoder.decode(chunk, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
            try {
              saveSignaturesFromPayload(JSON.parse(line.slice(6)));
            } catch {
              // Ignore partial frame
            }
          }
        },
      });
      return new Response(res.body.pipeThrough(tap), {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    }

    return res;
  };
}

export interface LlmCandidate {
  id: string;
  provider: string;
  model: LanguageModelV1;
}

export function getLlmCandidates(): LlmCandidate[] {
  ensureEnvLoaded();
  const candidates: LlmCandidate[] = [];

  if (process.env.GEMINI_API_KEY) {
    const gemini = createOpenAICompatible({
      name: "gemini",
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
      apiKey: process.env.GEMINI_API_KEY,
      fetch: createGeminiFetch(),
    });
    candidates.push(
      {
        id: "gemini:gemini-3.5-flash-lite",
        provider: "gemini",
        model: gemini("gemini-3.5-flash-lite"),
      },
      {
        id: "gemini:gemini-3.5-flash",
        provider: "gemini",
        model: gemini("gemini-3.5-flash"),
      },
      {
        id: "gemini:gemini-3-flash-preview",
        provider: "gemini",
        model: gemini("gemini-3-flash-preview"),
      },
    );
  }

  if (process.env.GROQ_API_KEY) {
    const groq = createOpenAICompatible({
      name: "groq",
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY,
    });
    candidates.push(
      { id: "groq:qwen/qwen3.8-27b", provider: "groq", model: groq("qwen/qwen3.8-27b") },
      { id: "groq:openai/gpt-oss-20b", provider: "groq", model: groq("openai/gpt-oss-20b") },
      { id: "groq:openai/gpt-oss-120b", provider: "groq", model: groq("openai/gpt-oss-120b") },
    );
  }

  if (process.env.OPENROUTER_API_KEY) {
    const openrouter = createOpenAICompatible({
      name: "openrouter",
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
    });
    candidates.push(
      { id: "openrouter:free", provider: "openrouter", model: openrouter("openrouter/free") },
      {
        id: "openrouter:google/gemma-4-26b-a4b-it:free",
        provider: "openrouter",
        model: openrouter("google/gemma-4-26b-a4b-it:free"),
      },
    );
  }

  if (process.env.MISTRAL_API_KEY) {
    const mistral = createOpenAICompatible({
      name: "mistral",
      baseURL: "https://api.mistral.ai/v1",
      apiKey: process.env.MISTRAL_API_KEY,
    });
    candidates.push({
      id: "mistral:mistral-small-latest",
      provider: "mistral",
      model: mistral("mistral-small-latest"),
    });
  }

  if (candidates.length === 0 || process.env.OLLAMA_BASE_URL) {
    const ollama = createOpenAICompatible({
      name: "ollama",
      baseURL: process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1",
      apiKey: "ollama",
    });
    candidates.push({
      id: `ollama:${process.env.OLLAMA_MODEL || "qwen3:8b"}`,
      provider: "ollama",
      model: ollama(process.env.OLLAMA_MODEL || "qwen3:8b"),
    });
  }

  return candidates;
}

export function isRetryableLlmError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as Record<string, unknown>;
  const status = typeof record.statusCode === "number" ? record.statusCode : undefined;
  if (status && (status === 429 || status === 402 || status === 404 || status >= 500)) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("402") ||
    msg.includes("rate limit") ||
    msg.includes("tokens per minute") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("timeout") ||
    msg.includes("abort") ||
    msg.includes("headers") ||
    msg.includes("econnrefused")
  );
}

export async function withLlmFallback<T>(
  runner: (candidate: LlmCandidate) => Promise<T>,
  startIndex = 0,
): Promise<{ result: T; candidate: LlmCandidate }> {
  const candidates = getLlmCandidates().slice(startIndex);
  let lastError: unknown;

  for (const candidate of candidates) {
    try {
      const result = await runner(candidate);
      return { result, candidate };
    } catch (err) {
      lastError = err;
      if (!isRetryableLlmError(err) && candidates.indexOf(candidate) === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("All LLM providers failed");
}

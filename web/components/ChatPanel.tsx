"use client";

import type { ReactNode } from "react";
import type { Message } from "ai";
import { Loader2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from "lucide-react";
import { OrderTracker } from "@/components/OrderTracker";
import { ToolTraceCard, type ToolInvocationLike } from "@/components/ToolTraceCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { OrderView, UserProfile } from "@/lib/api";
import { getIstMealContext } from "@/lib/mealTime";
import { useVoiceRecorder } from "@/lib/useVoiceRecorder";

const QUICK_PROMPTS_EN = [
  "Order something spicy under ₹300 arriving in 30 mins",
  "Show me South Indian spots near me",
  "Suggest a light meal for right now",
];

const QUICK_PROMPTS_HINGLISH = [
  "bhai kuch spicy veg under 300 bhej do",
  "aaj lunch ke liye kuch light jain suggest karo",
  "mere paas best South Indian spots dikhao",
];

const INLINE_MD_RE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(INLINE_MD_RE);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-background/80 px-1 py-0.5 font-mono text-xs">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

export function ChatPanel({
  token,
  profile,
  activeOrders,
  messages,
  input,
  isLoading,
  error,
  weatherLabel,
  voiceOutput,
  hinglish,
  onToggleVoiceOutput,
  onToggleHinglish,
  onSignOut,
  onRefreshSidebar,
  onInputChange,
  onSubmit,
  onQuickPrompt,
}: {
  token: string;
  profile: UserProfile | null;
  activeOrders: OrderView[];
  messages: Message[];
  input: string;
  isLoading: boolean;
  error?: Error;
  weatherLabel?: string | null;
  voiceOutput: boolean;
  hinglish: boolean;
  onToggleVoiceOutput: () => void;
  onToggleHinglish: () => void;
  onSignOut: () => void;
  onRefreshSidebar: () => void;
  onInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onQuickPrompt: (prompt: string) => void;
}) {
  const { mealSlot } = getIstMealContext();
  const quickPrompts = hinglish ? QUICK_PROMPTS_HINGLISH : QUICK_PROMPTS_EN;
  const { voiceState, voiceError, level, toggle: toggleVoiceInput } = useVoiceRecorder({
    onTranscript: (text) => onQuickPrompt(text),
    hinglish,
    silenceMs: 1500,
  });
  const isListening = voiceState === "waiting_for_speech" || voiceState === "speaking";
  const isTranscribing = voiceState === "transcribing";

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-border px-5 py-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-primary" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold">Twiggy Genie</h1>
              <Badge variant="outline" className="capitalize">
                {mealSlot}
              </Badge>
              {weatherLabel && <Badge variant="outline">{weatherLabel}</Badge>}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {profile?.city ?? "Bengaluru"} · {profile?.diet ?? "veg"} ·{" "}
              {profile?.allergens.length ? `no ${profile.allergens.join(", ")}` : "no allergens"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={hinglish ? "default" : "outline"}
            size="sm"
            onClick={onToggleHinglish}
            title="Toggle Hinglish replies and voice recognition"
          >
            {hinglish ? "Hinglish: ON" : "EN / Hinglish"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onToggleVoiceOutput}
            title="Toggle voice replies"
          >
            {voiceOutput ? (
              <Volume2 className="h-4 w-4 text-primary" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {activeOrders.length > 0 && (
          <div className={activeOrders.length > 1 ? "max-h-56 space-y-2 overflow-y-auto pr-1" : "space-y-2"}>
            {activeOrders.map((order) => (
              <OrderTracker
                key={order.id}
                orderId={order.id}
                restaurantName={order.restaurantName || order.restaurantId}
                token={token}
                onOrderUpdated={onRefreshSidebar}
              />
            ))}
          </div>
        )}

        {messages.length === 0 && (
          <Card className="bg-card/60">
            <CardContent className="p-4 text-sm">
              <p className="mb-2.5 font-medium">
                {hinglish ? "Genie se poochho (Hinglish):" : "Try asking Genie:"}
              </p>
              <div className="flex flex-wrap gap-2">
                {quickPrompts.map((q) => (
                  <Button
                    key={q}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => onQuickPrompt(q)}
                  >
                    {q}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
          >
            <div
              className={`max-w-2xl whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${
                m.role === "user"
                  ? "bg-primary font-medium text-primary-foreground"
                  : "border border-border bg-card text-card-foreground"
              }`}
            >
              {m.toolInvocations?.map((inv) => (
                <ToolTraceCard key={inv.toolCallId} invocation={inv as ToolInvocationLike} />
              ))}
              {m.role === "assistant" ? renderInlineMarkdown(m.content) : m.content}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex items-start">
            <div className="rounded-2xl border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground">
              Genie is searching &amp; checking guardrails...
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            Error: {error.message}
          </div>
        )}
      </div>

      {(voiceState !== "idle" || voiceError) && (
        <div className="border-t border-border bg-card/70 px-4 py-1.5 text-xs flex items-center justify-between gap-3">
          {voiceError ? (
            <span className="text-red-300">{voiceError}</span>
          ) : (
            <span className="flex items-center gap-2 text-muted-foreground">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  voiceState === "speaking" ? "bg-emerald-400 animate-pulse" : "bg-primary animate-pulse"
                }`}
              />
              {voiceState === "waiting_for_speech" && "Listening — start speaking..."}
              {voiceState === "speaking" && "Hearing you — auto-sends after 1.5s pause..."}
              {voiceState === "transcribing" && "Transcribing via Whisper..."}
            </span>
          )}
          {isListening && (
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-background border border-border">
              <div
                className="h-full bg-primary transition-all duration-75"
                style={{ width: `${Math.round(level * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}

      <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-border bg-background p-4">
        <Input
          value={input}
          onChange={onInputChange}
          placeholder={
            hinglish
              ? "Hinglish mein bolo ya type karo (e.g. spicy veg under 300)..."
              : "Order food, edit cart, or ask Genie..."
          }
          className="flex-1"
        />
        <Button
          type="button"
          variant={isListening ? "destructive" : "outline"}
          size="icon"
          disabled={isTranscribing}
          onClick={toggleVoiceInput}
          title={isListening ? "Stop recording" : "Voice order (auto-detects silence)"}
        >
          {isTranscribing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isListening ? (
            <MicOff className="h-4 w-4" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
        </Button>
        <Button type="submit" disabled={isLoading || !input.trim()} size="icon">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}

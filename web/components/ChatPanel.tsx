"use client";

import type { ReactNode } from "react";
import { useRef, useState } from "react";
import type { Message } from "ai";
import { Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from "lucide-react";
import { OrderTracker } from "@/components/OrderTracker";
import { ToolTraceCard, type ToolInvocationLike } from "@/components/ToolTraceCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { OrderView, UserProfile } from "@/lib/api";
import { getIstMealContext } from "@/lib/mealTime";

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 arriving in 30 mins",
  "Show me South Indian spots near me",
  "Suggest a light meal for right now",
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
  activeOrder,
  messages,
  input,
  isLoading,
  error,
  voiceOutput,
  onToggleVoiceOutput,
  onSignOut,
  onRefreshSidebar,
  onInputChange,
  onSetInput,
  onSubmit,
  onQuickPrompt,
}: {
  token: string;
  profile: UserProfile | null;
  activeOrder?: OrderView;
  messages: Message[];
  input: string;
  isLoading: boolean;
  error?: Error;
  voiceOutput: boolean;
  onToggleVoiceOutput: () => void;
  onSignOut: () => void;
  onRefreshSidebar: () => void;
  onInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSetInput: (val: string) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onQuickPrompt: (prompt: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const { mealSlot } = getIstMealContext();

  function toggleVoiceInput() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => any;
      webkitSpeechRecognition?: new () => any;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      alert("Web Speech API is not supported in this browser.");
      return;
    }
    const rec = new SpeechRec();
    recognitionRef.current = rec;
    rec.lang = "en-US";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) onSetInput(transcript);
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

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
        {activeOrder && (
          <OrderTracker orderId={activeOrder.id} token={token} onOrderUpdated={onRefreshSidebar} />
        )}

        {messages.length === 0 && (
          <Card className="bg-card/60">
            <CardContent className="p-4 text-sm">
              <p className="mb-2.5 font-medium">Try asking Genie:</p>
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((q) => (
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

      <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-border bg-background p-4">
        <Input
          value={input}
          onChange={onInputChange}
          placeholder="Order food, edit cart, or ask Genie..."
          className="flex-1"
        />
        <Button
          type="button"
          variant={listening ? "destructive" : "outline"}
          size="icon"
          onClick={toggleVoiceInput}
          title={listening ? "Stop voice input" : "Voice order"}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </Button>
        <Button type="submit" disabled={isLoading || !input.trim()} size="icon">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}

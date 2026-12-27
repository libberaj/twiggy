"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Message } from "ai";
import {
  Check,
  Copy,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { OrderTracker, ScheduledOrderTracker } from "@/components/OrderTracker";
import { ToolTraceCard, type ToolInvocationLike } from "@/components/ToolTraceCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { OrderView, ScheduledOrderView, UserProfile } from "@/lib/api";
import { getIstMealContext } from "@/lib/mealTime";
import { useVoiceRecorder } from "@/lib/useVoiceRecorder";

export interface ChatOrderAnchor {
  kind: "order" | "scheduled";
  id: string;
  afterMessageCount: number;
}

const AVATAR_TONES = [
  "border-orange-500/40 bg-orange-500/20 text-orange-300",
  "border-emerald-500/40 bg-emerald-500/20 text-emerald-300",
  "border-sky-500/40 bg-sky-500/20 text-sky-300",
  "border-violet-500/40 bg-violet-500/20 text-violet-300",
  "border-amber-500/40 bg-amber-500/20 text-amber-300",
] as const;

function getInitialsAvatar(name?: string | null): { initials: string; toneClass: string } {
  const clean = (name ?? "").trim();
  if (!clean) return { initials: "TG", toneClass: AVATAR_TONES[0] };
  const parts = clean.split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = (hash + clean.charCodeAt(i)) % AVATAR_TONES.length;
  return { initials, toneClass: AVATAR_TONES[hash] };
}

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
  orders,
  scheduledOrders,
  chatAnchors,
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
  onEditMessage,
  onRerunFromMessage,
}: {
  token: string;
  profile: UserProfile | null;
  orders: OrderView[];
  scheduledOrders: ScheduledOrderView[];
  chatAnchors: ChatOrderAnchor[];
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
  onEditMessage: (index: number, newText: string) => void;
  onRerunFromMessage: (index: number) => void;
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
  const avatar = getInitialsAvatar(profile?.name);
  const firstName = profile?.name?.trim().split(/\s+/)[0] || "there";

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draftEdit, setDraftEdit] = useState("");
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, chatAnchors.length]);

  const orderById = new Map(orders.map((o) => [o.id, o]));
  const scheduledById = new Map(scheduledOrders.map((s) => [s.id, s]));

  function parseToolResultPayload(result: unknown): Record<string, unknown> | null {
    if (!result) return null;
    if (typeof result === "object" && !Array.isArray(result)) {
      const obj = result as Record<string, unknown>;
      if (Array.isArray(obj.content)) {
        const textPart = obj.content.find(
          (p): p is { text?: string } => typeof p === "object" && p !== null && "text" in p,
        );
        if (typeof textPart?.text === "string") {
          try {
            return JSON.parse(textPart.text) as Record<string, unknown>;
          } catch {
            return obj;
          }
        }
      }
      return obj;
    }
    return null;
  }

  function extractTrackersForMessage(m: Message): {
    orderTrackers: Array<{ id: string; restaurantName?: string }>;
    scheduledTrackers: ScheduledOrderView[];
  } {
    const orderTrackers: Array<{ id: string; restaurantName?: string }> = [];
    const scheduledTrackers: ScheduledOrderView[] = [];
    const seen = new Set<string>();
    for (const inv of m.toolInvocations ?? []) {
      if (inv.state !== "result") continue;
      const payload = parseToolResultPayload((inv as ToolInvocationLike).result);
      if (!payload) continue;
      const orderObj = payload.order as { id?: string; restaurantName?: string; restaurantId?: string } | undefined;
      if (orderObj?.id && !seen.has(`o:${orderObj.id}`)) {
        seen.add(`o:${orderObj.id}`);
        const live = orderById.get(orderObj.id);
        orderTrackers.push({
          id: orderObj.id,
          restaurantName: live?.restaurantName || orderObj.restaurantName || orderObj.restaurantId,
        });
      }
      const schedObj = payload.scheduledOrder as Partial<ScheduledOrderView> | undefined;
      if (schedObj?.id && schedObj.status !== "CANCELLED" && !seen.has(`s:${schedObj.id}`)) {
        seen.add(`s:${schedObj.id}`);
        const live = scheduledById.get(schedObj.id);
        if (live) {
          scheduledTrackers.push(live);
        } else if (schedObj.dishName && schedObj.scheduledFor && schedObj.status) {
          scheduledTrackers.push({
            id: schedObj.id,
            dishId: schedObj.dishId ?? "",
            dishName: schedObj.dishName,
            restaurantId: schedObj.restaurantId ?? "",
            restaurantName: schedObj.restaurantName ?? "Restaurant",
            quantity: schedObj.quantity ?? 1,
            maxBudget: schedObj.maxBudget ?? 500,
            totalAmount: schedObj.totalAmount ?? 0,
            scheduledFor: schedObj.scheduledFor,
            status: schedObj.status,
            orderId: schedObj.orderId ?? null,
            failureReason: schedObj.failureReason ?? null,
          });
        }
      }
    }
    return { orderTrackers, scheduledTrackers };
  }

  const claimedByMessage = new Set<string>();
  const messageTrackers = messages.map((m) => {
    const extracted = extractTrackersForMessage(m);
    for (const o of extracted.orderTrackers) claimedByMessage.add(`order:${o.id}`);
    for (const s of extracted.scheduledTrackers) {
      claimedByMessage.add(`scheduled:${s.id}`);
      if (s.orderId) claimedByMessage.add(`order:${s.orderId}`);
    }
    return extracted;
  });

  function renderAnchorsAt(slot: number, clampEnd = false) {
    const matched = chatAnchors.filter((a) => {
      if (claimedByMessage.has(`${a.kind}:${a.id}`)) return false;
      return clampEnd ? a.afterMessageCount >= slot : a.afterMessageCount === slot;
    });
    if (matched.length === 0) return null;
    return matched.map((anchor) => {
      if (anchor.kind === "scheduled") {
        const sched = scheduledById.get(anchor.id);
        if (!sched) return null;
        return (
          <ScheduledOrderTracker
            key={`sched-${anchor.id}`}
            scheduled={sched}
            token={token}
            onUpdated={onRefreshSidebar}
          />
        );
      }
      const ord = orderById.get(anchor.id);
      if (!ord) return null;
      return (
        <OrderTracker
          key={`ord-${anchor.id}`}
          orderId={ord.id}
          restaurantName={`${ord.restaurantName || ord.restaurantId}${ord.orderType === "SCHEDULED" ? " · Scheduled" : ""}`}
          token={token}
          onOrderUpdated={onRefreshSidebar}
        />
      );
    });
  }

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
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
          <div
            data-testid="user-avatar"
            title={profile ? `${profile.name} (${profile.email})` : "Profile"}
            className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold ${avatar.toneClass}`}
          >
            {avatar.initials}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {messages.length === 0 && (
          <Card className="bg-card/60" data-testid="welcome-card">
            <CardContent className="p-4 text-sm">
              <div className="mb-3 flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${avatar.toneClass}`}
                >
                  {avatar.initials}
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    {hinglish
                      ? `Namaste ${firstName}! Aaj kya khana hai?`
                      : `Welcome back, ${firstName}!`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {profile
                      ? `Ready for ${mealSlot.toLowerCase()} in ${profile.city} (${profile.diet}, budget ₹${profile.budget})${weatherLabel ? ` · ${weatherLabel}` : ""}.`
                      : "Ask Genie to discover safe dishes, track orders, or schedule meals."}
                  </p>
                </div>
              </div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">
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

        {renderAnchorsAt(0, messages.length === 0)}

        {messages.map((m, idx) => (
          <div key={m.id} className="space-y-3">
            <div className={`group flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
              {m.role === "user" && editingIndex === idx ? (
                <div className="w-full max-w-2xl space-y-2 rounded-2xl border border-primary/50 bg-card p-3">
                  <Input
                    value={draftEdit}
                    onChange={(e) => setDraftEdit(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        const next = draftEdit.trim();
                        if (next) {
                          setEditingIndex(null);
                          onEditMessage(idx, next);
                        }
                      } else if (e.key === "Escape") {
                        setEditingIndex(null);
                      }
                    }}
                    autoFocus
                    aria-label="Edit message input"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingIndex(null)}
                    >
                      <X className="mr-1 h-3.5 w-3.5" /> Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isLoading || !draftEdit.trim()}
                      onClick={() => {
                        const next = draftEdit.trim();
                        if (next) {
                          setEditingIndex(null);
                          onEditMessage(idx, next);
                        }
                      }}
                    >
                      Save &amp; Send
                    </Button>
                  </div>
                </div>
              ) : (
                <>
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
                  <div className="mt-1 flex items-center gap-1 opacity-70 transition-opacity hover:opacity-100">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[11px] text-muted-foreground"
                      onClick={() => handleCopy(m.id, m.content)}
                      aria-label="Copy message"
                    >
                      {copiedId === m.id ? (
                        <>
                          <Check className="mr-1 h-3 w-3 text-emerald-400" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="mr-1 h-3 w-3" /> Copy
                        </>
                      )}
                    </Button>
                    {m.role === "user" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isLoading}
                        className="h-6 px-2 text-[11px] text-muted-foreground"
                        onClick={() => {
                          setEditingIndex(idx);
                          setDraftEdit(m.content);
                        }}
                        aria-label="Edit message"
                      >
                        <Pencil className="mr-1 h-3 w-3" /> Edit
                      </Button>
                    )}
                    {(m.role === "user" || idx > 0) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isLoading}
                        className="h-6 px-2 text-[11px] text-muted-foreground"
                        onClick={() => onRerunFromMessage(idx)}
                        aria-label="Re-request"
                      >
                        <RotateCcw className="mr-1 h-3 w-3" /> Re-request
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
            {messageTrackers[idx]?.scheduledTrackers.map((sched) => (
              <ScheduledOrderTracker
                key={`msg-sched-${m.id}-${sched.id}`}
                scheduled={sched}
                token={token}
                onUpdated={onRefreshSidebar}
              />
            ))}
            {messageTrackers[idx]?.orderTrackers.map((ord) => (
              <OrderTracker
                key={`msg-ord-${m.id}-${ord.id}`}
                orderId={ord.id}
                restaurantName={ord.restaurantName}
                token={token}
                onOrderUpdated={onRefreshSidebar}
              />
            ))}
            {messages.length > 0 && renderAnchorsAt(idx + 1, idx === messages.length - 1)}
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
        <div ref={scrollEndRef} />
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

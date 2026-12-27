"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { AuthGate } from "@/components/AuthGate";
import { ChatPanel, type ChatOrderAnchor } from "@/components/ChatPanel";
import { RightPanel } from "@/components/RightPanel";
import {
  fetchCart,
  fetchOrders,
  fetchProfile,
  listGroupOrders,
  listScheduledOrders,
  updateCartItem,
  type CartView,
  type GroupOrderView,
  type OrderView,
  type ScheduledOrderView,
  type UserProfile,
} from "@/lib/api";

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [groupOrders, setGroupOrders] = useState<GroupOrderView[]>([]);
  const [scheduledOrders, setScheduledOrders] = useState<ScheduledOrderView[]>([]);
  const [weatherLabel, setWeatherLabel] = useState<string | null>(null);
  const [voiceOutput, setVoiceOutput] = useState(false);
  const [hinglish, setHinglish] = useState(false);
  const [chatAnchors, setChatAnchors] = useState<ChatOrderAnchor[]>([]);
  const voiceOutputRef = useRef(false);
  const lastSpokenIdRef = useRef<string | null>(null);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const seenScheduledIdsRef = useRef<Set<string>>(new Set());
  const initializedAnchorsRef = useRef(false);
  const messagesCountRef = useRef(0);

  useEffect(() => {
    voiceOutputRef.current = voiceOutput;
    if (!voiceOutput && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [voiceOutput]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function speakCleanReply(rawText: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const clean = rawText
      .replace(/[*_`#>]/g, "")
      .replace(/₹\s*(\d+)/g, "$1 rupees")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => /natural|online|google/i.test(v.name) && /^en/i.test(v.lang)) ??
      voices.find((v) => /^en/i.test(v.lang));
    if (preferred) utterance.voice = preferred;
    utterance.rate = 1.03;
    window.speechSynthesis.speak(utterance);
  }

  const refreshSidebar = useCallback(async () => {
    if (!token) return;
    try {
      // Run scheduled-order processing before fetching orders so triggered rows appear atomically.
      const s = await listScheduledOrders(token);
      const [p, c, o, g] = await Promise.all([
        fetchProfile(token),
        fetchCart(token),
        fetchOrders(token),
        listGroupOrders(token),
      ]);
      // Reconcile split-millisecond races where an external worker triggered a scheduled order between calls.
      const reconciledScheduled = s.scheduledOrders.map((sched) => {
        if (sched.orderId) return sched;
        const matched = o.orders.find((ord) => ord.scheduledOrderId === sched.id);
        return matched ? { ...sched, status: "PLACED" as const, orderId: matched.id } : sched;
      });

      setProfile(p.user);
      setCart(c);
      setOrders(o.orders);
      setGroupOrders(g.groupOrders);
      setScheduledOrders(reconciledScheduled);

      const nextAnchorsToAdd: ChatOrderAnchor[] = [];
      const movedScheduledIds = new Map<string, number>();

      if (!initializedAnchorsRef.current) {
        initializedAnchorsRef.current = true;
        for (const sched of reconciledScheduled) {
          seenScheduledIdsRef.current.add(sched.id);
          if (sched.status === "SCHEDULED" || sched.status === "PROCESSING") {
            if (sched.orderId) seenOrderIdsRef.current.add(sched.orderId);
            nextAnchorsToAdd.push({ kind: "scheduled", id: sched.id, afterMessageCount: 0 });
          }
        }
        for (const ord of o.orders) {
          const alreadySeen = seenOrderIdsRef.current.has(ord.id);
          seenOrderIdsRef.current.add(ord.id);
          if (!alreadySeen && ord.status !== "DELIVERED" && ord.status !== "CANCELLED") {
            nextAnchorsToAdd.push({ kind: "order", id: ord.id, afterMessageCount: 0 });
          }
        }
      } else {
        const slot = messagesCountRef.current;
        for (const sched of reconciledScheduled) {
          if (!seenScheduledIdsRef.current.has(sched.id)) {
            seenScheduledIdsRef.current.add(sched.id);
            if (sched.orderId) seenOrderIdsRef.current.add(sched.orderId);
            nextAnchorsToAdd.push({ kind: "scheduled", id: sched.id, afterMessageCount: slot });
          } else if (sched.orderId && !seenOrderIdsRef.current.has(sched.orderId)) {
            seenOrderIdsRef.current.add(sched.orderId);
            movedScheduledIds.set(sched.id, slot);
          }
        }
        for (const ord of o.orders) {
          if (!seenOrderIdsRef.current.has(ord.id)) {
            seenOrderIdsRef.current.add(ord.id);
            nextAnchorsToAdd.push({ kind: "order", id: ord.id, afterMessageCount: slot });
          }
        }
      }

      if (nextAnchorsToAdd.length > 0 || movedScheduledIds.size > 0) {
        setChatAnchors((prev) => {
          const seen = new Set(prev.map((a) => `${a.kind}:${a.id}`));
          const next = prev.map((a) =>
            a.kind === "scheduled" && movedScheduledIds.has(a.id)
              ? { ...a, afterMessageCount: movedScheduledIds.get(a.id)! }
              : a,
          );
          for (const item of nextAnchorsToAdd) {
            const key = `${item.kind}:${item.id}`;
            if (!seen.has(key)) {
              seen.add(key);
              next.push(item);
            }
          }
          return next;
        });
      }
    } catch {
      // Token may have expired
    }
  }, [token]);

  useEffect(() => {
    const saved = window.localStorage.getItem("twiggy_token");
    if (saved) setToken(saved);
  }, []);

  useEffect(() => {
    seenOrderIdsRef.current.clear();
    seenScheduledIdsRef.current.clear();
    initializedAnchorsRef.current = false;
    setChatAnchors([]);
    if (token) {
      window.localStorage.setItem("twiggy_token", token);
      refreshSidebar();
    }
  }, [token, refreshSidebar]);

  useEffect(() => {
    const hasPendingSchedule = scheduledOrders.some(
      (s) => s.status === "SCHEDULED" || s.status === "PROCESSING",
    );
    const hasActiveOrder = orders.some(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED",
    );
    if (!token || (!hasPendingSchedule && !hasActiveOrder)) {
      return;
    }
    const timer = setInterval(refreshSidebar, 5000);
    return () => clearInterval(timer);
  }, [token, scheduledOrders, orders, refreshSidebar]);

  useEffect(() => {
    const city = profile?.city || "Bengaluru";
    fetch(`/api/weather?city=${encodeURIComponent(city)}`)
      .then((r) => r.json())
      .then((d: { weather?: { label?: string } | null }) => setWeatherLabel(d.weather?.label ?? null))
      .catch(() => {});
  }, [profile?.city]);

  const chatHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : undefined),
    [token],
  );
  const chatBody = useMemo(
    () => ({ hinglish, city: profile?.city, userName: profile?.name }),
    [hinglish, profile?.city, profile?.name],
  );

  const {
    messages,
    setMessages,
    reload,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    error,
    append,
  } = useChat({
      api: "/api/chat",
      headers: chatHeaders,
      body: chatBody,
      onFinish: (message) => {
        refreshSidebar();
        if (voiceOutputRef.current && message.content && message.id !== lastSpokenIdRef.current) {
          lastSpokenIdRef.current = message.id;
          speakCleanReply(message.content);
        }
      },
    });
  messagesCountRef.current = messages.length;

  async function handleEditMessage(index: number, newText: string) {
    const trimmed = newText.trim();
    if (!trimmed || isLoading) return;
    setChatAnchors((prev) =>
      prev.map((a) => (a.afterMessageCount > index ? { ...a, afterMessageCount: index + 1 } : a)),
    );
    setMessages(messages.slice(0, index));
    await append({ role: "user", content: trimmed });
  }

  async function handleRerunFromMessage(index: number) {
    if (isLoading || index < 0 || index >= messages.length) return;
    setChatAnchors((prev) =>
      prev.map((a) => (a.afterMessageCount > index + 1 ? { ...a, afterMessageCount: index + 1 } : a)),
    );
    setMessages(messages.slice(0, index + 1));
    await reload();
  }

  async function handleOrderUsual(order: OrderView) {
    if (!token) return;
    for (const item of order.itemsJson) {
      await updateCartItem(token, item.dishId, item.quantity);
    }
    await refreshSidebar();
    append({ role: "user", content: "I loaded my usual order into the cart. Please preview it." });
  }

  if (!token) {
    return <AuthGate onAuthenticated={setToken} />;
  }

  return (
    <div className="grid h-screen grid-cols-1 lg:grid-cols-[1fr_360px]">
      <ChatPanel
        token={token}
        profile={profile}
        orders={orders}
        scheduledOrders={scheduledOrders}
        chatAnchors={chatAnchors}
        messages={messages}
        input={input}
        isLoading={isLoading}
        error={error}
        weatherLabel={weatherLabel}
        voiceOutput={voiceOutput}
        hinglish={hinglish}
        onToggleHinglish={() => setHinglish((v) => !v)}
        onToggleVoiceOutput={() => {
          setVoiceOutput((prev) => {
            const next = !prev;
            voiceOutputRef.current = next;
            if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
              window.speechSynthesis.cancel();
            }
            return next;
          });
        }}
        onSignOut={() => {
          window.localStorage.removeItem("twiggy_token");
          setToken(null);
        }}
        onRefreshSidebar={refreshSidebar}
        onInputChange={handleInputChange}
        onSubmit={handleSubmit}
        onQuickPrompt={(q) => append({ role: "user", content: q })}
        onEditMessage={handleEditMessage}
        onRerunFromMessage={handleRerunFromMessage}
      />
      <RightPanel
        token={token}
        profile={profile}
        cart={cart}
        orders={orders}
        groupOrders={groupOrders}
        scheduledOrders={scheduledOrders}
        onRefresh={refreshSidebar}
        onOrderUsual={handleOrderUsual}
      />
    </div>
  );
}

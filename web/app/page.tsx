"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { AuthGate } from "@/components/AuthGate";
import { ChatPanel } from "@/components/ChatPanel";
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
  const voiceOutputRef = useRef(false);
  const lastSpokenIdRef = useRef<string | null>(null);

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
      const [p, c, o, g, s] = await Promise.all([
        fetchProfile(token),
        fetchCart(token),
        fetchOrders(token),
        listGroupOrders(token),
        listScheduledOrders(token),
      ]);
      setProfile(p.user);
      setCart(c);
      setOrders(o.orders);
      setGroupOrders(g.groupOrders);
      setScheduledOrders(s.scheduledOrders);
    } catch {
      // Token may have expired
    }
  }, [token]);

  useEffect(() => {
    const saved = window.localStorage.getItem("twiggy_token");
    if (saved) setToken(saved);
  }, []);

  useEffect(() => {
    if (token) {
      window.localStorage.setItem("twiggy_token", token);
      refreshSidebar();
    }
  }, [token, refreshSidebar]);

  useEffect(() => {
    if (!token || !scheduledOrders.some((s) => s.status === "SCHEDULED")) return;
    const timer = setInterval(refreshSidebar, 5000);
    return () => clearInterval(timer);
  }, [token, scheduledOrders, refreshSidebar]);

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
  const chatBody = useMemo(() => ({ hinglish, city: profile?.city }), [hinglish, profile?.city]);

  const { messages, input, handleInputChange, handleSubmit, isLoading, error, append } =
    useChat({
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

  const activeOrders = orders.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");

  return (
    <div className="grid h-screen grid-cols-1 lg:grid-cols-[1fr_360px]">
      <ChatPanel
        token={token}
        profile={profile}
        activeOrders={activeOrders}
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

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
  updateCartItem,
  type CartView,
  type OrderView,
  type UserProfile,
} from "@/lib/api";

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [voiceOutput, setVoiceOutput] = useState(false);
  const lastSpokenIdRef = useRef<string | null>(null);

  const refreshSidebar = useCallback(async () => {
    if (!token) return;
    try {
      const [p, c, o] = await Promise.all([
        fetchProfile(token),
        fetchCart(token),
        fetchOrders(token),
      ]);
      setProfile(p.user);
      setCart(c);
      setOrders(o.orders);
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

  const chatHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : undefined),
    [token],
  );

  const { messages, input, setInput, handleInputChange, handleSubmit, isLoading, error, append } =
    useChat({
      api: "/api/chat",
      headers: chatHeaders,
      onFinish: (message) => {
        refreshSidebar();
        if (voiceOutput && message.content && message.id !== lastSpokenIdRef.current) {
          lastSpokenIdRef.current = message.id;
          if (typeof window !== "undefined" && "speechSynthesis" in window) {
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(new SpeechSynthesisUtterance(message.content));
          }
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

  const activeOrder = orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");

  return (
    <div className="grid h-screen grid-cols-1 lg:grid-cols-[1fr_360px]">
      <ChatPanel
        token={token}
        profile={profile}
        activeOrder={activeOrder}
        messages={messages}
        input={input}
        isLoading={isLoading}
        error={error}
        voiceOutput={voiceOutput}
        onToggleVoiceOutput={() => setVoiceOutput((v) => !v)}
        onSignOut={() => {
          window.localStorage.removeItem("twiggy_token");
          setToken(null);
        }}
        onRefreshSidebar={refreshSidebar}
        onInputChange={handleInputChange}
        onSetInput={setInput}
        onSubmit={handleSubmit}
        onQuickPrompt={(q) => append({ role: "user", content: q })}
      />
      <RightPanel
        token={token}
        profile={profile}
        cart={cart}
        orders={orders}
        onRefresh={refreshSidebar}
        onOrderUsual={handleOrderUsual}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from "lucide-react";
import { OrderTracker } from "@/components/OrderTracker";
import { RightPanel } from "@/components/RightPanel";
import { ToolTraceCard, type ToolInvocationLike } from "@/components/ToolTraceCard";
import {
  createDemoToken,
  fetchCart,
  fetchOrders,
  fetchProfile,
  loginUser,
  signupUser,
  updateCartItem,
  type CartView,
  type OrderView,
  type UserProfile,
} from "@/lib/api";

function getIstSlotLabel() {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const h = ist.getUTCHours();
  if (h >= 6 && h < 11) return "Breakfast";
  if (h >= 11 && h < 16) return "Lunch";
  if (h >= 16 && h < 19) return "Evening Snacks";
  if (h >= 19 && h < 23) return "Dinner";
  return "Late-Night";
}

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [voiceOutput, setVoiceOutput] = useState(false);
  const [listening, setListening] = useState(false);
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

  const { messages, input, setInput, handleInputChange, handleSubmit, isLoading, append } =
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

  async function handleDemoStart() {
    setAuthError(null);
    try {
      const res = await createDemoToken({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      });
      setToken(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to start demo session");
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    try {
      const res =
        authMode === "signup"
          ? await signupUser({ email, password, name: name || "Twiggy User", city: "Bengaluru", diet: "veg" })
          : await loginUser({ email, password });
      setToken(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    }
  }

  function toggleVoiceInput() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert("Web Speech API is not supported in this browser.");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) setInput(transcript);
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  async function handleOrderUsual(order: OrderView) {
    if (!token) return;
    for (const item of order.itemsJson) {
      await updateCartItem(token, item.dishId, item.quantity);
    }
    await refreshSidebar();
    append({ role: "user", content: "I loaded my usual order into the cart. Please preview it." });
  }

  const activeOrder = orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");

  if (!token) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-2xl">
          <div className="mb-4 flex items-center gap-2 text-orange-400">
            <Sparkles className="h-5 w-5" />
            <h1 className="text-xl font-bold text-zinc-100">Twiggy Genie</h1>
          </div>
          <p className="mb-5 text-sm text-zinc-400">
            Order food over MCP with deterministic diet, allergen, and confirmation guardrails.
          </p>

          <button
            type="button"
            onClick={handleDemoStart}
            className="mb-5 w-full rounded-xl bg-orange-500 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-orange-400"
          >
            Instant Demo Session (Veg · No Peanuts · Bengaluru)
          </button>

          <div className="mb-3 flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAuthMode("login")}
              className={`flex-1 rounded-lg py-1.5 font-medium ${
                authMode === "login" ? "bg-zinc-800 text-white" : "text-zinc-400"
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => setAuthMode("signup")}
              className={`flex-1 rounded-lg py-1.5 font-medium ${
                authMode === "signup" ? "bg-zinc-800 text-white" : "text-zinc-400"
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3 text-sm">
            {authMode === "signup" && (
              <input
                type="text"
                required
                placeholder="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
              />
            )}
            <input
              type="email"
              required
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
            {authError && <p className="text-xs text-red-400">{authError}</p>}
            <button
              type="submit"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
            >
              {authMode === "signup" ? "Create Account" : "Sign In"}
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <div className="grid h-screen grid-cols-1 lg:grid-cols-[1fr_360px]">
      {/* Left/Center Chat */}
      <div className="flex h-screen flex-col">
        <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-orange-400" />
            <div>
              <h1 className="text-sm font-bold text-zinc-100">Twiggy Genie</h1>
              <p className="text-[11px] text-zinc-400">
                {profile?.city ?? "Bengaluru"} · {profile?.diet ?? "veg"} · {getIstSlotLabel()} Time
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVoiceOutput((v) => !v)}
              title="Toggle voice replies"
              className="rounded-lg border border-zinc-800 p-2 text-zinc-300 hover:bg-zinc-800"
            >
              {voiceOutput ? <Volume2 className="h-4 w-4 text-orange-400" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                window.localStorage.removeItem("twiggy_token");
                setToken(null);
              }}
              className="rounded-lg border border-zinc-800 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200"
            >
              Sign out
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {activeOrder && (
            <OrderTracker orderId={activeOrder.id} token={token} onOrderUpdated={refreshSidebar} />
          )}

          {messages.length === 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-300">
              <p className="mb-2 font-medium text-zinc-100">
                Try asking Genie (English or Hinglish):
              </p>
              <div className="flex flex-wrap gap-2">
                {[
                  "Order something spicy under ₹300 arriving in 30 mins",
                  "bhai kuch spicy veg under 300 bhej do",
                  "Show me South Indian spots near me",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => append({ role: "user", content: q })}
                    className="rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs text-zinc-300 hover:border-orange-500/50 hover:text-orange-300"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-2xl rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-orange-500 text-zinc-950 font-medium"
                    : "border border-zinc-800 bg-zinc-900/90 text-zinc-100"
                }`}
              >
                {m.toolInvocations?.map((inv) => (
                  <ToolTraceCard key={inv.toolCallId} invocation={inv as ToolInvocationLike} />
                ))}
                {m.content}
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-zinc-800 bg-zinc-950 p-4"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            className={`rounded-xl border p-2.5 ${
              listening
                ? "border-red-500 bg-red-500/20 text-red-300"
                : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
            title="Voice order"
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            value={input}
            onChange={handleInputChange}
            placeholder="Order food, edit cart, or speak in Hinglish..."
            className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-orange-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-orange-400 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Right Sidebar */}
      <RightPanel
        key={profile?.id ?? "none"}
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

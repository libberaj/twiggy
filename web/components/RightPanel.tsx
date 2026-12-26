"use client";

import { useState } from "react";
import { RotateCcw, ShoppingBag, Trash2, User } from "lucide-react";
import {
  clearUserCart,
  patchProfile,
  updateCartItem,
  type CartView,
  type DietType,
  type OrderView,
  type UserProfile,
} from "@/lib/api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

export function RightPanel({
  token,
  profile,
  cart,
  orders,
  onRefresh,
  onOrderUsual,
}: {
  token: string;
  profile: UserProfile | null;
  cart: CartView | null;
  orders: OrderView[];
  onRefresh: () => void;
  onOrderUsual: (order: OrderView) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [diet, setDiet] = useState<DietType>(profile?.diet ?? "veg");
  const [city, setCity] = useState(profile?.city ?? "Bengaluru");
  const [address, setAddress] = useState(profile?.address ?? "");
  const [allergensText, setAllergensText] = useState((profile?.allergens ?? []).join(", "));
  const [budget, setBudget] = useState(String(profile?.budget ?? 500));
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const allergens = allergensText
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      await patchProfile(token, {
        diet,
        city,
        address: address || undefined,
        allergens,
        budget: Number(budget) || 500,
      });
      setSavedMsg("Profile saved");
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleQty(dishId: string, qty: number) {
    await updateCartItem(token, dishId, Math.max(0, qty));
    onRefresh();
  }

  async function handleClear() {
    await clearUserCart(token);
    onRefresh();
  }

  const latestOrder = orders[0];

  return (
    <aside className="flex h-full flex-col gap-4 overflow-y-auto border-l border-zinc-800 bg-zinc-950/60 p-4">
      {/* Live Cart */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <ShoppingBag className="h-4 w-4 text-orange-400" />
            Live Cart
          </h2>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>

        {!cart || cart.items.length === 0 ? (
          <p className="text-xs text-zinc-500">Your cart is empty. Ask Genie to find food!</p>
        ) : (
          <div className="space-y-2 text-xs">
            {cart.restaurant && (
              <div className="text-zinc-400">
                From <span className="font-medium text-zinc-200">{cart.restaurant.name}</span> · ETA{" "}
                {cart.etaMinutes}m
              </div>
            )}
            <div className="divide-y divide-zinc-800">
              {cart.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between py-1.5">
                  <div>
                    <div className="font-medium text-zinc-200">{item.name}</div>
                    <div className="text-zinc-500">₹{item.price} each</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleQty(item.dishId, item.quantity - 1)}
                      className="h-6 w-6 rounded border border-zinc-700 hover:bg-zinc-800"
                    >
                      -
                    </button>
                    <span className="w-4 text-center">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => handleQty(item.dishId, item.quantity + 1)}
                      className="h-6 w-6 rounded border border-zinc-700 hover:bg-zinc-800"
                    >
                      +
                    </button>
                    <span className="w-12 text-right font-medium text-zinc-200">
                      ₹{item.lineTotal}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-zinc-800 pt-2 font-semibold text-zinc-100">
              <span>Subtotal</span>
              <span>₹{cart.subtotal}</span>
            </div>
            {cart.exceedsHighValue && (
              <div className="rounded bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300">
                High-value order (&gt;₹2,000): requires double confirmation.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Profile Editor */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
        <h2 className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <User className="h-4 w-4 text-orange-400" />
          Dietary & Delivery Profile
        </h2>
        <form onSubmit={handleSaveProfile} className="space-y-2.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-zinc-400">Diet</span>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-zinc-400">City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-zinc-400">Allergens (comma-separated)</span>
            <input
              type="text"
              value={allergensText}
              onChange={(e) => setAllergensText(e.target.value)}
              placeholder="peanut, shellfish, soy"
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-zinc-400">Budget (₹)</span>
              <input
                type="number"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
              />
            </label>
            <label className="block">
              <span className="text-zinc-400">Address</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
              />
            </label>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-orange-500 px-3 py-1.5 font-medium text-zinc-950 hover:bg-orange-400 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
            {savedMsg && <span className="text-emerald-400">{savedMsg}</span>}
          </div>
        </form>
      </section>

      {/* Past Orders + Order Your Usual */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-100">Past Orders</h2>
          {latestOrder && (
            <button
              type="button"
              onClick={() => onOrderUsual(latestOrder)}
              className="flex items-center gap-1 rounded-lg border border-orange-500/40 bg-orange-500/10 px-2 py-1 text-[11px] font-medium text-orange-300 hover:bg-orange-500/20"
            >
              <RotateCcw className="h-3 w-3" /> Order your usual
            </button>
          )}
        </div>
        {orders.length === 0 ? (
          <p className="text-xs text-zinc-500">No orders placed yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {orders.slice(0, 5).map((order) => (
              <div
                key={order.id}
                className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2"
              >
                <div className="flex items-center justify-between font-medium text-zinc-200">
                  <span>{order.restaurantName || order.restaurantId}</span>
                  <span>₹{order.totalAmount}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>{order.status}</span>
                  <span>{order.itemsJson.map((i) => `${i.quantity}x ${i.name}`).join(", ")}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </aside>
  );
}

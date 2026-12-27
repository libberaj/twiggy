"use client";

import { useEffect, useState } from "react";
import { Clock, Copy, ExternalLink, RotateCcw, ShoppingBag, Trash2, User, Users } from "lucide-react";
import { OrderDetailModal, type OrderDetailSelection } from "@/components/OrderDetailModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  CITIES,
  DIETS,
  addCartToGroupOrder,
  cancelScheduledOrderApi,
  checkoutGroupOrder,
  clearUserCart,
  createGroupOrder,
  fetchGroupOrder,
  patchProfile,
  updateCartItem,
  type CartView,
  type DietType,
  type GroupOrderView,
  type OrderView,
  type ScheduledOrderView,
  type UserProfile,
} from "@/lib/api";

export function RightPanel({
  token,
  profile,
  cart,
  orders,
  groupOrders,
  scheduledOrders,
  onRefresh,
  onOrderUsual,
}: {
  token: string;
  profile: UserProfile | null;
  cart: CartView | null;
  orders: OrderView[];
  groupOrders: GroupOrderView[];
  scheduledOrders: ScheduledOrderView[];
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
  const [profileError, setProfileError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<OrderDetailSelection | null>(null);
  const [groupOrder, setGroupOrder] = useState<GroupOrderView | null>(groupOrders[0] ?? null);
  const [groupError, setGroupError] = useState<string | null>(null);

  useEffect(() => {
    setGroupOrder(groupOrders[0] ?? null);
  }, [groupOrders]);

  async function handleCreateGroup() {
    setGroupError(null);
    const created = await createGroupOrder(token);
    setGroupOrder(await fetchGroupOrder(created.groupOrder.shareCode));
    onRefresh();
  }

  async function handleRefreshGroup() {
    if (!groupOrder) return;
    setGroupOrder(await fetchGroupOrder(groupOrder.groupOrder.shareCode));
  }

  async function handleAddCartToGroup() {
    setGroupError(null);
    try {
      let targetCode = groupOrder?.groupOrder.shareCode;
      if (!targetCode) {
        const created = await createGroupOrder(token);
        targetCode = created.groupOrder.shareCode;
      }
      setGroupOrder(await addCartToGroupOrder(token, targetCode));
      onRefresh();
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : "Failed to add cart to group");
    }
  }

  async function handleCheckoutGroup(highValue = false) {
    if (!groupOrder) return;
    setGroupError(null);
    try {
      await checkoutGroupOrder(token, groupOrder.groupOrder.shareCode, highValue);
      setGroupOrder(null);
      onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Checkout failed";
      if (msg.includes("exceeds ₹2,000") && !highValue && window.confirm(`${msg} Place anyway?`)) {
        await handleCheckoutGroup(true);
      } else {
        setGroupError(msg);
      }
    }
  }

  useEffect(() => {
    if (!profile) return;
    setDiet(profile.diet);
    setCity(profile.city);
    setAddress(profile.address);
    setAllergensText(profile.allergens.join(", "));
    setBudget(String(profile.budget));
  }, [profile]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setProfileError(null);
    try {
      const parsedBudget = Number(budget);
      if (!Number.isInteger(parsedBudget) || parsedBudget < 50 || parsedBudget > 100000) {
        setProfileError("Budget must be a whole number between ₹50 and ₹1,00,000");
        return;
      }
      const trimmedAddress = address.trim();
      if (trimmedAddress.length < 5) {
        setProfileError("Delivery address must be at least 5 characters");
        return;
      }
      const allergens = allergensText
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      await patchProfile(token, {
        diet,
        city,
        address: trimmedAddress,
        allergens,
        budget: parsedBudget,
      });
      setSavedMsg("Saved");
      onRefresh();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Failed to save profile");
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
    <aside className="flex h-full flex-col gap-4 overflow-y-auto border-l border-border bg-background/80 p-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-primary" /> Live Cart
          </CardTitle>
          {cart && cart.items.length > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={handleClear}>
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!cart || cart.items.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Your cart is empty. Ask Genie to find food!
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {cart.restaurant && (
                <div className="text-muted-foreground">
                  From <span className="font-medium text-foreground">{cart.restaurant.name}</span> · ETA{" "}
                  {cart.etaMinutes}m
                </div>
              )}
              <div className="divide-y divide-border">
                {cart.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between py-1.5">
                    <div>
                      <div className="font-medium text-foreground">{item.name}</div>
                      <div className="text-muted-foreground">₹{item.price} each</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        onClick={() => handleQty(item.dishId, item.quantity - 1)}
                      >
                        -
                      </Button>
                      <span className="w-4 text-center">{item.quantity}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        onClick={() => handleQty(item.dishId, item.quantity + 1)}
                      >
                        +
                      </Button>
                      <span className="w-12 text-right font-medium text-foreground">
                        ₹{item.lineTotal}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2 font-semibold">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              {cart.exceedsHighValue && (
                <Badge variant="warning" className="w-full justify-center py-1">
                  High-value (&gt;₹2,000): requires double confirmation
                </Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" /> Group Order Link
          </CardTitle>
          {groupOrder && (
            <Button type="button" variant="ghost" size="sm" onClick={handleRefreshGroup}>
              <RotateCcw className="h-3 w-3" /> Sync
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {!groupOrder ? (
            <div className="space-y-2">
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={handleCreateGroup}>
                Create Shared Group Link
              </Button>
              {cart && cart.items.length > 0 && (
                <Button type="button" variant="secondary" size="sm" className="w-full" onClick={handleAddCartToGroup}>
                  Create Group from Current Cart
                </Button>
              )}
              {groupError && <p className="text-red-400">{groupError}</p>}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <Input
                  readOnly
                  value={`${typeof window !== "undefined" ? window.location.origin : ""}/group/${groupOrder.groupOrder.shareCode}`}
                  className="h-7 text-[11px]"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  title="Copy share link"
                  onClick={() =>
                    navigator.clipboard?.writeText(
                      `${window.location.origin}/group/${groupOrder.groupOrder.shareCode}`,
                    )
                  }
                >
                  <Copy className="h-3 w-3" />
                </Button>
                <Button type="button" variant="outline" size="icon-xs" asChild title="Open group page">
                  <a href={`/group/${groupOrder.groupOrder.shareCode}`} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </Button>
              </div>
              <div className="text-muted-foreground">
                {groupOrder.items.length === 0
                  ? "Share link with friends to add items."
                  : `${groupOrder.items.length} item(s) · ₹${groupOrder.subtotal}${groupOrder.restaurant ? ` · ${groupOrder.restaurant.name}` : ""}`}
              </div>
              {cart && cart.items.length > 0 && (
                <Button type="button" variant="secondary" size="sm" className="w-full" onClick={handleAddCartToGroup}>
                  Add Current Cart to Group
                </Button>
              )}
              {groupOrder.items.length > 0 && (
                <Button type="button" size="sm" className="w-full" onClick={() => handleCheckoutGroup()}>
                  Place Group Order (₹{groupOrder.subtotal})
                </Button>
              )}
              {groupError && <p className="text-red-400">{groupError}</p>}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2">
            <User className="h-4 w-4 text-primary" /> Dietary & Delivery Profile
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-muted-foreground">Diet</span>
                <Select value={diet} onChange={(e) => setDiet(e.target.value as DietType)}>
                  {DIETS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block space-y-1">
                <span className="text-muted-foreground">City</span>
                <Select value={city} onChange={(e) => setCity(e.target.value)}>
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-muted-foreground">Allergens (comma-separated)</span>
              <Input
                type="text"
                value={allergensText}
                onChange={(e) => setAllergensText(e.target.value)}
                placeholder="peanut, shellfish, soy"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-muted-foreground">Budget (₹)</span>
                <Input
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-muted-foreground">Address</span>
                <Input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </label>
            </div>
            <div className="flex items-center justify-between pt-1">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save Profile"}
              </Button>
              {savedMsg && <span className="text-emerald-400">{savedMsg}</span>}
            </div>
            {profileError && (
              <p className="text-xs text-red-400" data-testid="profile-error">
                {profileError}
              </p>
            )}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle>Past Orders</CardTitle>
          {latestOrder && (
            <Button type="button" variant="outline" size="sm" onClick={() => onOrderUsual(latestOrder)}>
              <RotateCcw className="h-3 w-3" /> Order your usual
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="text-xs text-muted-foreground">No orders placed yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {orders.slice(0, 5).map((order) => (
                <button
                  key={order.id}
                  type="button"
                  data-testid={`past-order-${order.id}`}
                  onClick={() => setSelectedDetail({ kind: "order", order })}
                  className="w-full rounded-lg border border-border bg-background/70 p-2 text-left transition hover:border-primary/50"
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>{order.restaurantName || order.restaurantId}</span>
                    <span>₹{order.totalAmount}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <Badge variant="outline" className="text-[10px]">
                        {order.orderType || "INDIVIDUAL"}
                      </Badge>
                      <Badge variant="secondary">{order.status}</Badge>
                    </div>
                    <span className="truncate">
                      {order.itemsJson.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {scheduledOrders.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" /> Scheduled Orders
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {scheduledOrders.slice(0, 5).map((s) => {
              const linkedOrder = s.orderId ? orders.find((o) => o.id === s.orderId) ?? null : null;
              return (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  data-testid={`scheduled-order-${s.id}`}
                  onClick={() => setSelectedDetail({ kind: "scheduled", scheduled: s, linkedOrder })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedDetail({ kind: "scheduled", scheduled: s, linkedOrder });
                    }
                  }}
                  className="cursor-pointer rounded-lg border border-border bg-background/70 p-2 space-y-1 transition hover:border-primary/50"
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>
                      {s.quantity}x {s.dishName}
                    </span>
                    <span>₹{s.totalAmount}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {s.restaurantName} ·{" "}
                      {new Date(s.scheduledFor).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={s.status === "FAILED" ? "destructive" : "secondary"}>
                        {s.status}
                      </Badge>
                      {s.status === "SCHEDULED" && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await cancelScheduledOrderApi(token, s.id);
                            onRefresh();
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                  {s.failureReason && <div className="text-[11px] text-red-400">{s.failureReason}</div>}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
      <OrderDetailModal
        selection={selectedDetail}
        token={token}
        onClose={() => setSelectedDetail(null)}
        onRefresh={onRefresh}
        onOrderUsual={onOrderUsual}
      />
    </aside>
  );
}

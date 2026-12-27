"use client";

import { use, useCallback, useEffect, useState } from "react";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { fetchGroupOrder, setGroupOrderItem, type GroupOrderView } from "@/lib/api";

export default function GroupOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const [friendName, setFriendName] = useState("Alex");
  const [selectedRest, setSelectedRest] = useState<string>("");
  const [data, setData] = useState<GroupOrderView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const view = await fetchGroupOrder(code, selectedRest || undefined);
      setData(view);
      if (!selectedRest && view.restaurants.length > 0 && !view.groupOrder.restaurantId) {
        setSelectedRest(view.restaurants[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load group order");
    }
  }, [code, selectedRest]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function handleSetQty(dishId: string, quantity: number) {
    if (!friendName.trim()) {
      setError("Enter your name before adding items.");
      return;
    }
    setError(null);
    try {
      setData(
        await setGroupOrderItem(code, {
          addedByName: friendName.trim(),
          dish_id: dishId,
          quantity: Math.max(0, quantity),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update item");
    }
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-3xl p-6 text-sm">
        {error ? <p className="text-red-400">{error}</p> : <p className="text-muted-foreground">Loading group order...</p>}
      </main>
    );
  }

  const locked = data.groupOrder.status !== "OPEN";

  return (
    <main className="mx-auto max-w-4xl space-y-4 p-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5 text-primary" />
              {data.groupOrder.host.name}&apos;s Group Order ({data.groupOrder.host.city})
            </CardTitle>
            <Badge variant={locked ? "secondary" : "success"}>{data.groupOrder.status}</Badge>
          </div>
          <CardDescription>
            Host rules: {data.groupOrder.host.diet}
            {data.groupOrder.host.allergens.length > 0
              ? ` · no ${data.groupOrder.host.allergens.join(", ")}`
              : ""}
            {data.restaurant ? ` · Locked to ${data.restaurant.name}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Your Name</span>
            <Input value={friendName} onChange={(e) => setFriendName(e.target.value)} placeholder="Your name" />
          </label>
          {!data.groupOrder.restaurantId && data.restaurants.length > 0 && (
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Choose Open Restaurant</span>
              <Select value={selectedRest} onChange={(e) => setSelectedRest(e.target.value)}>
                {data.restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.cuisine} · {r.rating}★ · {r.etaMinutes}m)
                  </option>
                ))}
              </Select>
            </label>
          )}
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle>{data.menu?.restaurant.name || "Menu"}</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border text-xs">
            {(data.menu?.dishes ?? []).map((dish) => {
              const myQty =
                data.items.find((i) => i.dishId === dish.id && i.addedByName === friendName.trim())
                  ?.quantity ?? 0;
              return (
                <div key={dish.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="font-medium text-foreground">
                      {dish.name} <span className="text-muted-foreground">· ₹{dish.price}</span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {dish.vegType} · spice {dish.spiceLevel}/5 · {dish.etaMinutes}m
                      {!dish.safeForUser && dish.blockedReason ? ` · Blocked (${dish.blockedReason})` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {myQty > 0 && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-xs"
                          disabled={locked}
                          onClick={() => handleSetQty(dish.id, myQty - 1)}
                        >
                          -
                        </Button>
                        <span className="w-4 text-center">{myQty}</span>
                      </>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={locked || !dish.safeForUser}
                      onClick={() => handleSetQty(dish.id, myQty + 1)}
                    >
                      Add
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Shared Cart (₹{data.subtotal})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.items.length === 0 ? (
              <p className="text-muted-foreground">No items added yet.</p>
            ) : (
              data.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between border-b border-border pb-1.5">
                  <div>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-muted-foreground">
                      {item.addedByName} · {item.quantity}x
                    </div>
                  </div>
                  <span className="font-medium">₹{item.lineTotal}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

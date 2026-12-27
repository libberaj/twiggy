"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cancelOrderApi, getOrderStreamUrl } from "@/lib/api";

const STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export function OrderTracker({
  orderId,
  restaurantName,
  token,
  onOrderUpdated,
}: {
  orderId: string;
  restaurantName?: string;
  token: string;
  onOrderUpdated?: () => void;
}) {
  const [status, setStatus] = useState<string>("PLACED");
  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const es = new EventSource(getOrderStreamUrl(orderId, token));

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { status: string; etaMinutes?: number };
        setStatus(data.status);
        if (data.etaMinutes !== undefined) setEtaMinutes(data.etaMinutes);
        onOrderUpdated?.();
        if (data.status === "DELIVERED" || data.status === "CANCELLED") es.close();
      } catch {
        // Ignore malformed SSE chunk
      }
    };

    es.onerror = () => es.close();
    return () => es.close();
  }, [orderId, token, onOrderUpdated]);

  async function handleCancel() {
    setError(null);
    try {
      await cancelOrderApi(token, orderId);
      setStatus("CANCELLED");
      onOrderUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cancel failed");
    }
  }

  const activeIdx = STEPS.indexOf(status as (typeof STEPS)[number]);
  const canCancel = status === "PLACED" || status === "ACCEPTED";

  return (
    <Card className="border-primary/30 text-xs">
      <CardContent className="p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="font-semibold text-primary">
            Live Order #{orderId.slice(-6)}
            {restaurantName ? ` · ${restaurantName}` : ""}
          </div>
          <div className="flex items-center gap-2">
            {etaMinutes !== null && status !== "DELIVERED" && status !== "CANCELLED" && (
              <span className="flex items-center gap-1 text-muted-foreground">
                <Clock className="h-3.5 w-3.5" /> {etaMinutes} min
              </span>
            )}
            {canCancel && (
              <Button type="button" variant="destructive" size="sm" onClick={handleCancel}>
                Cancel
              </Button>
            )}
          </div>
        </div>

        {status === "CANCELLED" ? (
          <div className="flex items-center gap-1.5 text-red-400">
            <XCircle className="h-4 w-4" /> Order Cancelled
          </div>
        ) : (
          <div className="grid grid-cols-5 gap-1">
            {STEPS.map((step, idx) => {
              const done = activeIdx >= idx;
              return (
                <div key={step} className="flex flex-col items-center text-center">
                  <div
                    className={`mb-1 flex h-5 w-5 items-center justify-center rounded-full border ${
                      done
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                        : "border-border bg-muted text-muted-foreground"
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                  </div>
                  <span
                    className={`text-[9px] leading-tight ${
                      done ? "font-medium text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {step.replace(/_/g, " ")}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {error && <div className="mt-1.5 text-[11px] text-red-400">{error}</div>}
      </CardContent>
    </Card>
  );
}

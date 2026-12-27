"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, Clock, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  cancelOrderApi,
  cancelScheduledOrderApi,
  getOrderStreamUrl,
  type ScheduledOrderView,
} from "@/lib/api";

const STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

function StepPipeline({ activeIdx }: { activeIdx: number }) {
  return (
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
  );
}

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
  const onOrderUpdatedRef = useRef(onOrderUpdated);
  onOrderUpdatedRef.current = onOrderUpdated;

  useEffect(() => {
    const es = new EventSource(getOrderStreamUrl(orderId, token));

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { status: string; etaMinutes?: number };
        setStatus(data.status);
        if (data.etaMinutes !== undefined) setEtaMinutes(data.etaMinutes);
        onOrderUpdatedRef.current?.();
        if (data.status === "DELIVERED" || data.status === "CANCELLED") es.close();
      } catch {
        // Ignore malformed SSE chunk
      }
    };

    es.onerror = () => es.close();
    return () => es.close();
  }, [orderId, token]);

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
    <Card className="w-full max-w-2xl border-primary/30 text-xs" data-testid={`order-tracker-${orderId}`}>
      <CardContent className="p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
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
          <StepPipeline activeIdx={activeIdx} />
        )}
        {error && <div className="mt-1.5 text-[11px] text-red-400">{error}</div>}
      </CardContent>
    </Card>
  );
}

export function ScheduledOrderTracker({
  scheduled,
  token,
  onUpdated,
}: {
  scheduled: ScheduledOrderView;
  token: string;
  onUpdated?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  if (scheduled.orderId) {
    return (
      <OrderTracker
        orderId={scheduled.orderId}
        restaurantName={`${scheduled.restaurantName} · Scheduled`}
        token={token}
        onOrderUpdated={onUpdated}
      />
    );
  }

  const timeLabel = new Date(scheduled.scheduledFor).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  async function handleCancel() {
    setBusy(true);
    try {
      await cancelScheduledOrderApi(token, scheduled.id);
      onUpdated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      className="w-full max-w-2xl border-primary/30 text-xs"
      data-testid={`scheduled-tracker-${scheduled.id}`}
    >
      <CardContent className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-primary">
            <CalendarClock className="h-3.5 w-3.5" />
            <span>
              Scheduled: {scheduled.quantity}x {scheduled.dishName} · {scheduled.restaurantName}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={scheduled.status === "FAILED" ? "destructive" : "secondary"}>
              {scheduled.status === "SCHEDULED" ? `Triggers ${timeLabel}` : scheduled.status}
            </Badge>
            {scheduled.status === "SCHEDULED" && (
              <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={handleCancel}>
                Cancel
              </Button>
            )}
          </div>
        </div>

        {scheduled.status === "CANCELLED" ? (
          <div className="flex items-center gap-1.5 text-red-400">
            <XCircle className="h-4 w-4" /> Scheduled Order Cancelled
          </div>
        ) : scheduled.status === "FAILED" ? (
          <div className="flex items-center gap-1.5 text-red-400">
            <XCircle className="h-4 w-4" /> {scheduled.failureReason || "Scheduled order failed guardrails"}
          </div>
        ) : (
          <StepPipeline activeIdx={-1} />
        )}
      </CardContent>
    </Card>
  );
}

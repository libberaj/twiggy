"use client";

import { useEffect } from "react";
import { CalendarClock, Clock, MapPin, Users, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  cancelOrderApi,
  cancelScheduledOrderApi,
  type OrderView,
  type ScheduledOrderView,
} from "@/lib/api";

export type OrderDetailSelection =
  | { kind: "order"; order: OrderView }
  | { kind: "scheduled"; scheduled: ScheduledOrderView; linkedOrder?: OrderView | null };

function formatTimestamp(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function OrderDetailModal({
  selection,
  token,
  onClose,
  onRefresh,
  onOrderUsual,
}: {
  selection: OrderDetailSelection | null;
  token: string;
  onClose: () => void;
  onRefresh: () => void;
  onOrderUsual?: (order: OrderView) => void;
}) {
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, onClose]);

  if (!selection) return null;

  const isOrder = selection.kind === "order";
  const order = isOrder ? selection.order : selection.linkedOrder;
  const scheduled = isOrder ? null : selection.scheduled;

  const orderTypeLabel = scheduled
    ? "SCHEDULED"
    : order?.orderType || "INDIVIDUAL";

  const statusLabel = scheduled && !order ? scheduled.status : order?.status || "";
  const canCancelOrder = order && (order.status === "PLACED" || order.status === "ACCEPTED");
  const canCancelSchedule = scheduled && scheduled.status === "SCHEDULED";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Order details"
      data-testid="order-detail-modal"
      onClick={onClose}
    >
      <Card
        className="w-full max-w-lg border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">
                {order
                  ? order.restaurantName || order.restaurantId
                  : scheduled?.restaurantName || "Scheduled Order"}
              </CardTitle>
              <Badge variant="outline">{orderTypeLabel}</Badge>
              <Badge
                variant={
                  statusLabel === "DELIVERED" || statusLabel === "PLACED"
                    ? "secondary"
                    : statusLabel === "CANCELLED" || statusLabel === "FAILED"
                      ? "destructive"
                      : "default"
                }
              >
                {statusLabel}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {order
                ? `Order #${order.id.slice(-8)}`
                : scheduled
                  ? `Schedule #${scheduled.id.slice(-8)}`
                  : ""}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close order details"
          >
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>

        <CardContent className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-background/60 p-3 sm:grid-cols-2">
            <div>
              <div className="text-[11px] text-muted-foreground">Ordered Timestamp</div>
              <div className="font-medium text-foreground" data-testid="modal-ordered-at">
                {order
                  ? formatTimestamp(order.orderedAt || order.createdAt)
                  : "Pending trigger"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Delivered Timestamp</div>
              <div className="font-medium text-foreground" data-testid="modal-delivered-at">
                {order
                  ? order.status === "DELIVERED"
                    ? formatTimestamp(order.deliveredAt)
                    : order.status === "CANCELLED"
                      ? "Cancelled"
                      : `Est. ${order.etaMinutes} min`
                  : scheduled?.status === "FAILED"
                    ? "Failed"
                    : "Not triggered yet"}
              </div>
            </div>
            {(scheduled?.scheduledFor || order?.scheduledFor) && (
              <div className="sm:col-span-2 flex items-center gap-1.5 text-muted-foreground">
                <CalendarClock className="h-3.5 w-3.5 text-primary" />
                <span>
                  Scheduled for:{" "}
                  <strong className="text-foreground">
                    {formatTimestamp(scheduled?.scheduledFor || order?.scheduledFor)}
                  </strong>
                </span>
              </div>
            )}
            {order?.deliveryAddress && (
              <div className="sm:col-span-2 flex items-center gap-1.5 text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                <span>{order.deliveryAddress}</span>
              </div>
            )}
            {scheduled && !order && (
              <div className="sm:col-span-2 flex items-center gap-1.5 text-muted-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" />
                <span>Budget cap: ₹{scheduled.maxBudget}</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-foreground">
              {order?.groupItems?.length ? (
                <span className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-primary" /> Group Order Breakdown
                </span>
              ) : (
                "Order Items"
              )}
            </div>
            <div className="divide-y divide-border rounded-lg border border-border bg-background/40">
              {order?.groupItems?.length ? (
                order.groupItems.map((gi, idx) => (
                  <div key={`${gi.name}-${idx}`} className="flex items-center justify-between px-3 py-2">
                    <div>
                      <span className="font-medium text-foreground">
                        {gi.quantity}x {gi.name}
                      </span>
                      <span className="ml-2 text-[11px] text-muted-foreground">
                        added by {gi.addedByName}
                      </span>
                    </div>
                    <span className="font-medium">₹{gi.lineTotal}</span>
                  </div>
                ))
              ) : order ? (
                order.itemsJson.map((it, idx) => (
                  <div key={`${it.dishId}-${idx}`} className="flex items-center justify-between px-3 py-2">
                    <span>
                      {it.quantity}x {it.name}
                    </span>
                    <span className="font-medium">₹{it.lineTotal}</span>
                  </div>
                ))
              ) : scheduled ? (
                <div className="flex items-center justify-between px-3 py-2">
                  <span>
                    {scheduled.quantity}x {scheduled.dishName}
                  </span>
                  <span className="font-medium">₹{scheduled.totalAmount}</span>
                </div>
              ) : null}
            </div>
            <div className="flex items-center justify-between pt-1 text-sm font-semibold">
              <span>Total</span>
              <span>₹{order ? order.totalAmount : scheduled?.totalAmount ?? 0}</span>
            </div>
          </div>

          {scheduled?.failureReason && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-red-300">
              {scheduled.failureReason}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {canCancelOrder && order && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={async () => {
                  await cancelOrderApi(token, order.id);
                  onRefresh();
                  onClose();
                }}
              >
                Cancel Order
              </Button>
            )}
            {canCancelSchedule && scheduled && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={async () => {
                  await cancelScheduledOrderApi(token, scheduled.id);
                  onRefresh();
                  onClose();
                }}
              >
                Cancel Scheduled Order
              </Button>
            )}
            {order && onOrderUsual && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onOrderUsual(order);
                  onClose();
                }}
              >
                Reorder Items
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface ToolInvocationLike {
  toolCallId: string;
  toolName: string;
  args: unknown;
  state: string;
  result?: unknown;
}

const GUARDRAIL_CODES = [
  "GUARDRAIL_ALLERGEN_BLOCK",
  "GUARDRAIL_DIET_BLOCK",
  "GUARDRAIL_RESTAURANT_CLOSED",
  "HIGH_VALUE_RECONFIRM_REQUIRED",
  "GUARDRAIL_CONFIRMATION_INVALID",
];

function extractGuardrailBadge(result: unknown): { label: string; isBlock: boolean } | null {
  if (!result) return null;
  const raw = typeof result === "string" ? result : JSON.stringify(result);
  for (const code of GUARDRAIL_CODES) {
    if (raw.includes(code)) return { label: code, isBlock: true };
  }
  if (raw.includes('"isError":true')) return { label: "BLOCKED", isBlock: true };
  return { label: "MCP OK", isBlock: false };
}

export function ToolTraceCard({ invocation }: { invocation: ToolInvocationLike }) {
  const [open, setOpen] = useState(false);
  const badge = extractGuardrailBadge(invocation.result);

  return (
    <div className="my-1.5 rounded-lg border border-border bg-background/70 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-accent/50"
      >
        <span className="flex items-center gap-2 font-mono text-foreground">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Wrench className="h-3.5 w-3.5 text-primary" />
          {invocation.toolName}
        </span>
        {badge ? (
          <Badge variant={badge.isBlock ? "destructive" : "success"}>
            {badge.isBlock ? <ShieldAlert className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
            {badge.label}
          </Badge>
        ) : (
          <span className="text-[10px] text-muted-foreground">{invocation.state}</span>
        )}
      </button>
      {open && (
        <div className="space-y-2 border-t border-border px-3 py-2 font-mono text-[11px] text-muted-foreground">
          <div>
            <div className="text-foreground/70">args:</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(invocation.args, null, 2)}
            </pre>
          </div>
          {invocation.result !== undefined && (
            <div>
              <div className="text-foreground/70">result:</div>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all">
                {typeof invocation.result === "string"
                  ? invocation.result
                  : JSON.stringify(invocation.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

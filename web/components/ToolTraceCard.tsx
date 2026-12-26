"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";

export interface ToolInvocationLike {
  toolCallId: string;
  toolName: string;
  args: unknown;
  state: string;
  result?: unknown;
}

function extractGuardrailBadge(result: unknown): { label: string; isBlock: boolean } | null {
  if (!result) return null;
  const raw = typeof result === "string" ? result : JSON.stringify(result);
  const codes = [
    "GUARDRAIL_ALLERGEN_BLOCK",
    "GUARDRAIL_DIET_BLOCK",
    "GUARDRAIL_RESTAURANT_CLOSED",
    "HIGH_VALUE_RECONFIRM_REQUIRED",
    "GUARDRAIL_CONFIRMATION_INVALID",
  ];
  for (const code of codes) {
    if (raw.includes(code)) return { label: code, isBlock: true };
  }
  if (raw.includes('"isError":true')) return { label: "BLOCKED", isBlock: true };
  return { label: "MCP OK", isBlock: false };
}

export function ToolTraceCard({ invocation }: { invocation: ToolInvocationLike }) {
  const [open, setOpen] = useState(false);
  const badge = extractGuardrailBadge(invocation.result);

  return (
    <div className="my-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-zinc-800/50"
      >
        <span className="flex items-center gap-2 font-mono text-zinc-200">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Wrench className="h-3.5 w-3.5 text-orange-400" />
          {invocation.toolName}
        </span>
        {badge ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              badge.isBlock
                ? "bg-red-500/15 text-red-300 border border-red-500/30"
                : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
            }`}
          >
            {badge.isBlock ? (
              <ShieldAlert className="h-3 w-3" />
            ) : (
              <ShieldCheck className="h-3 w-3" />
            )}
            {badge.label}
          </span>
        ) : (
          <span className="text-[10px] text-zinc-400">{invocation.state}</span>
        )}
      </button>
      {open && (
        <div className="space-y-2 border-t border-zinc-800 px-3 py-2 font-mono text-[11px] text-zinc-300">
          <div>
            <div className="text-zinc-500">args:</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(invocation.args, null, 2)}
            </pre>
          </div>
          {invocation.result !== undefined && (
            <div>
              <div className="text-zinc-500">result:</div>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all text-zinc-400">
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

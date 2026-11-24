"use client";

import { HelpCircle, Loader2, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { brl } from "@/lib/core/money";
import type { Explanation, Metric } from "@/lib/core/reports";
import { postJson } from "./action-provider";
import { btn, cx } from "./ui";

export function KpiCard({
  metric,
  label,
  value,
  hint,
  tone = "neutral",
}: {
  metric: Metric;
  label: string;
  value: number;
  hint?: string;
  tone?: "neutral" | "pos" | "neg";
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Explanation | null>(null);
  const show = async () => {
    setOpen(true);
    setData(await postJson<Explanation>("/api/explain", { metric }));
  };
  return (
    <>
      <button onClick={show} className="group rounded-xl border border-line bg-surface p-4 text-left transition hover:border-brand/50 hover:shadow-sm">
        <div className="flex items-center justify-between text-xs text-muted">
          {label}
          <HelpCircle className="size-3.5 text-faint opacity-0 transition group-hover:opacity-100" />
        </div>
        <div className={cx("num mt-1 text-2xl font-semibold tracking-tight", tone === "neg" && "text-neg", tone === "pos" && "text-pos")}>{brl(value)}</div>
        {hint && <div className="mt-1 text-xs text-faint">{hint}</div>}
        <div className="mt-2 text-[11px] font-medium text-brand opacity-0 transition group-hover:opacity-100">Explique este número →</div>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[8vh]" onClick={() => setOpen(false)}>
          <div className="fade-in max-h-[84vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-line px-5 py-4">
              <div>
                <div className="text-xs text-muted">Explique este número</div>
                <h3 className="text-lg font-semibold">
                  {label}: <span className="num">{brl(value)}</span>
                </h3>
              </div>
              <button className={btn.ghost} onClick={() => setOpen(false)} aria-label="Fechar">
                <X className="size-4" />
              </button>
            </div>
            {!data ? (
              <div className="grid place-items-center py-16">
                <Loader2 className="size-5 animate-spin text-brand" />
              </div>
            ) : (
              <div className="space-y-4 px-5 py-4">
                <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-ink">{data.narrative}</p>
                <p className="text-xs text-muted">
                  <b>Como é calculado:</b> {data.formula}
                </p>
                <table className="w-full text-sm">
                  <tbody>
                    {data.rows.map((r, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="py-2 pr-3">
                          <div className="font-medium">{r.href ? <Link href={r.href} className="hover:text-brand hover:underline" onClick={() => setOpen(false)}>{r.label}</Link> : r.label}</div>
                          <div className="text-xs text-muted">{r.detail}</div>
                        </td>
                        <td className={cx("num py-2 text-right whitespace-nowrap", r.value < 0 && "text-neg")}>{brl(r.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {data.metric !== "caixa" && (
                    <tfoot>
                      <tr className="border-t-2 border-line font-semibold">
                        <td className="py-2">Total</td>
                        <td className="num py-2 text-right">{brl(data.value)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
                <button
                  className={btn.secondary}
                  onClick={() => {
                    setOpen(false);
                    window.dispatchEvent(new CustomEvent("copilot:ask", { detail: `Me explique o indicador "${label}" e o que devo fazer a respeito.` }));
                  }}
                >
                  <Sparkles className="size-4 text-brand" /> Perguntar ao Copiloto
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

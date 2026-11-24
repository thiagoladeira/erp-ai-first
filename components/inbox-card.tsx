"use client";

import { Bot, Check, Sparkles, X } from "lucide-react";
import { useState } from "react";
import type { InboxItem } from "@/lib/core/repo";
import { postJson, useActions } from "./action-provider";
import { Badge, btn } from "./ui";

type Proposal = { action: string; input: unknown; label?: string };

const AGENT_TONE: Record<string, "brand" | "warn" | "pos" | "neutral"> = {
  "Agente Financeiro": "brand",
  "Agente de Cobrança": "warn",
  "Agente de Documentos": "neutral",
  "Agente de Vendas": "pos",
};

function Evidence({ data }: { data: Record<string, unknown> }) {
  return (
    <div className="space-y-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
      {Object.entries(data).map(([k, v]) => {
        if (k === "titulo" || (Array.isArray(v) && v.length === 0)) return null;
        if (Array.isArray(v) && v.length && typeof v[0] === "object")
          return (
            <div key={k}>
              <div className="mb-1 font-medium text-muted capitalize">{k}</div>
              <table className="w-full">
                <tbody>
                  {(v as Record<string, string>[]).map((row, i) => (
                    <tr key={i} className="border-t border-line/70">
                      <td className="py-1 pr-2">{row.descricao}</td>
                      <td className="py-1 pr-2 whitespace-nowrap text-muted">venc. {row.vencimento}</td>
                      <td className="num py-1 pr-2 text-right whitespace-nowrap">{row.valor}</td>
                      <td className="py-1 text-right">
                        <Badge tone="brand">{row.confianca}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        if (Array.isArray(v))
          return (
            <div key={k}>
              <div className="mb-0.5 font-medium text-muted capitalize">{k}</div>
              <ul className="list-disc pl-4 text-ink">
                {v.map((x, i) => (
                  <li key={i}>{String(x)}</li>
                ))}
              </ul>
            </div>
          );
        if (v && typeof v === "object")
          return (
            <div key={k} className="flex flex-wrap gap-x-4 gap-y-0.5">
              {Object.entries(v as Record<string, string>).map(([kk, vv]) => (
                <span key={kk}>
                  <span className="text-muted">{kk}:</span> <span className="num">{vv}</span>
                </span>
              ))}
            </div>
          );
        return (
          <div key={k}>
            <span className="text-muted">{k.replace(/_/g, " ")}:</span> <span className="num">{String(v)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function InboxCard({ item, compact = false }: { item: InboxItem; compact?: boolean }) {
  const { openAction, refresh, toast } = useActions();
  const [busy, setBusy] = useState(false);
  const proposal = item.proposal_json ? (JSON.parse(item.proposal_json) as Proposal) : null;
  const alternatives = item.alternatives_json ? (JSON.parse(item.alternatives_json) as Proposal[]) : [];
  const evidence = item.evidence_json ? (JSON.parse(item.evidence_json) as Record<string, unknown>) : null;

  const reject = async () => {
    setBusy(true);
    const r = await postJson<{ ok: boolean; error?: string }>("/api/inbox/reject", { id: item.id });
    setBusy(false);
    if (r.ok) {
      toast("ok", "Pendência descartada");
      refresh();
    } else toast("error", r.error ?? "Erro");
  };

  return (
    <div className="fade-in rounded-xl border border-line bg-surface p-4">
      <div className="mb-1.5 flex items-center gap-2">
        <Badge tone={AGENT_TONE[item.agent] ?? "neutral"}>
          <Bot className="size-3" /> {item.agent}
        </Badge>
        <span className="text-[11px] text-faint">
          {new Date(item.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}
        </span>
      </div>
      <div className="text-sm font-semibold text-ink">{item.title}</div>
      {!compact && <p className="mt-1 text-sm text-muted">{item.detail}</p>}
      {!compact && evidence && (
        <div className="mt-3">
          <Evidence data={evidence} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {proposal && (
          <button className={btn.primary} disabled={busy} onClick={() => openAction(proposal.action, proposal.input, { inboxId: item.id })}>
            <Check className="size-4" /> {proposal.label ?? "Aprovar"}
          </button>
        )}
        {!compact &&
          alternatives.map((a, i) => (
            <button key={i} className={btn.secondary} disabled={busy} onClick={() => openAction(a.action, a.input, { inboxId: item.id })}>
              {a.label}
            </button>
          ))}
        <button className={btn.ghost} disabled={busy} onClick={reject}>
          <X className="size-4" /> Descartar
        </button>
        {!compact && (
          <button
            className={btn.ghost + " ml-auto"}
            onClick={() => window.dispatchEvent(new CustomEvent("copilot:ask", { detail: `Sobre a pendência "${item.title}": o que você recomenda?` }))}
          >
            <Sparkles className="size-4 text-brand" /> Perguntar
          </button>
        )}
      </div>
    </div>
  );
}

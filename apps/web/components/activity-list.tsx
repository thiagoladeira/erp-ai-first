"use client";

import { Bot, Undo2, User } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Activity } from "@/lib/core/repo";
import { postJson, useActions } from "./action-provider";
import { Badge, btn, cx } from "./ui";

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const day = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return day === today ? time : `${day.slice(0, 5)} ${time}`;
}

export function ActivityList({ items, compact = false }: { items: Activity[]; compact?: boolean }) {
  const { toast, refresh } = useActions();
  const [busy, setBusy] = useState<number | null>(null);
  const undo = async (id: number) => {
    setBusy(id);
    const r = await postJson<{ ok: boolean; error?: string; result?: { summary: string } }>("/api/activity/undo", { id });
    setBusy(null);
    if (r.ok) toast("ok", `Desfeito: ${r.result?.summary}`);
    else toast("error", r.error ?? "Não foi possível desfazer");
    refresh();
  };
  return (
    <ul className="divide-y divide-line">
      {items.map((a) => {
        const isAgent = a.actor.startsWith("Agente") || a.actor.startsWith("Copiloto");
        return (
          <li key={a.id} className={cx("flex items-start gap-3 px-4 py-3", a.undone_at && "opacity-50")}>
            <div className={cx("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", isAgent ? "bg-brand-soft text-brand" : "bg-surface-2 text-muted")}>
              {isAgent ? <Bot className="size-3.5" /> : <User className="size-3.5" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className={cx("text-sm text-ink", a.undone_at && "line-through")}>{a.summary}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-faint">
                <span>{a.actor}</span>·<span>{when(a.at)}</span>
                {!compact && (
                  <>
                    ·<span>via {a.channel}</span>
                  </>
                )}
                {a.undone_at && <Badge>desfeito</Badge>}
                {a.link && !a.undone_at && (
                  <Link href={a.link} className="text-brand hover:underline">
                    abrir
                  </Link>
                )}
              </div>
            </div>
            {!compact && a.undo_json && !a.undone_at && (
              <button className={btn.small} disabled={busy === a.id} onClick={() => undo(a.id)}>
                <Undo2 className="size-3.5" /> Desfazer
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

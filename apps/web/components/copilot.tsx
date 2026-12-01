"use client";

import { ArrowUp, Bot, Check, ChevronRight, FileText, Loader2, Paperclip, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatTurn, CopilotEvent, CopilotResponse } from "@/lib/agents/types";
import { useActions } from "./action-provider";
import { PreviewBody } from "./preview-card";
import { Badge, btn, cx, RISK_TEXT, RISK_TONE } from "./ui";

type Attachment = { id: string; name: string; kind: "ofx" | "xml" | "outro" };
type Item =
  | { kind: "user"; text: string; attachments?: Attachment[] }
  | { kind: "assistant"; events: CopilotEvent[] }
  | { kind: "system"; text: string; ok: boolean; link?: string };

type ProposalState = "pendente" | "executando" | "confirmado" | "recusado";

const PAGE_NAMES: Record<string, string> = {
  "/hoje": "Hoje (painel do dia)",
  "/inbox": "Inbox de exceções",
  "/vendas": "Vendas (pedidos)",
  "/financeiro": "Financeiro (contas a receber/pagar e extrato)",
  "/fiscal": "Fiscal (notas emitidas)",
  "/atividade": "Atividade dos agentes",
  "/cadastros": "Cadastros",
  "/relatorios": "Relatórios",
};

const SUGGESTIONS = [
  "Quanto tenho a receber esta semana?",
  "Quem está atrasado?",
  "Fatura o pedido 1042",
  "Importa o extrato do banco",
];

function toHistory(items: Item[], states: Record<string, ProposalState>): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const it of items) {
    if (it.kind === "user")
      out.push({
        role: "user",
        content: it.text + (it.attachments?.length ? `\n[Anexos: ${it.attachments.map((a) => a.name).join(", ")}]` : ""),
      });
    else if (it.kind === "system") out.push({ role: "user", content: `[Sistema] ${it.text}` });
    else {
      const parts = it.events.map((e) =>
        e.type === "text"
          ? e.text
          : e.type === "proposal"
            ? `[Cartão "${e.preview.title}" exibido; situação: ${states[e.id] ?? "pendente"}]`
            : e.type === "tool"
              ? `[Consultei: ${e.title} → ${e.summary}]`
              : "",
      );
      const content = parts.filter(Boolean).join("\n");
      if (content) out.push({ role: "assistant", content });
    }
  }
  return out;
}

export function Copilot() {
  const pathname = usePathname();
  const { runAction } = useActions();
  const [items, setItems] = useState<Item[]>([]);
  const [states, setStates] = useState<Record<string, ProposalState>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [mode, setMode] = useState<{ claude: boolean; model?: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  const statesRef = useRef(states);
  itemsRef.current = items;
  statesRef.current = states;

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then(setMode)
      .catch(() => setMode({ claude: false }));
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [items, busy]);

  const send = useCallback(
    async (message: string, attachments: Attachment[] = []) => {
      const msg = message.trim() || (attachments.length ? "Processe o arquivo anexado." : "");
      if (!msg) return;
      const userItem: Item = { kind: "user", text: msg, attachments };
      const next = [...itemsRef.current, userItem];
      setItems(next);
      setText("");
      setAtts([]);
      setBusy(true);
      try {
        const page = Object.entries(PAGE_NAMES).find(([p]) => pathname.startsWith(p))?.[1] ?? pathname;
        const r = await fetch("/api/copilot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: toHistory(next, statesRef.current), page, attachments }),
        });
        const data = (await r.json()) as CopilotResponse & { error?: string };
        if (data.error) throw new Error(data.error);
        setMode((m) => ({ claude: data.mode === "claude", model: data.model ?? m?.model }));
        setItems((cur) => [...cur, { kind: "assistant", events: data.events }]);
        if (data.events.some((e) => e.type === "tool" && e.ok)) window.dispatchEvent(new CustomEvent("erp:changed"));
      } catch (e) {
        setItems((cur) => [...cur, { kind: "assistant", events: [{ type: "error", text: `Erro: ${(e as Error).message}` }] }]);
      } finally {
        setBusy(false);
      }
    },
    [pathname],
  );

  useEffect(() => {
    const onAsk = (e: Event) => send((e as CustomEvent<string>).detail);
    window.addEventListener("copilot:ask", onAsk);
    return () => window.removeEventListener("copilot:ask", onAsk);
  }, [send]);

  const upload = async (files: FileList | File[]) => {
    setUploading(true);
    for (const f of Array.from(files).slice(0, 3)) {
      const form = new FormData();
      form.append("file", f);
      const r = await fetch("/api/attachments", { method: "POST", body: form });
      const a = (await r.json()) as Attachment & { error?: string };
      if (!a.error) setAtts((cur) => [...cur, a]);
    }
    setUploading(false);
  };

  const decide = async (e: Extract<CopilotEvent, { type: "proposal" }>, accept: boolean) => {
    if (!accept) {
      setStates((s) => ({ ...s, [e.id]: "recusado" }));
      setItems((cur) => [...cur, { kind: "system", ok: false, text: `Usuário recusou: ${e.preview.title}` }]);
      return;
    }
    setStates((s) => ({ ...s, [e.id]: "executando" }));
    const r = await runAction(e.action, e.input, { via: "copilot" });
    setStates((s) => ({ ...s, [e.id]: r ? "confirmado" : "pendente" }));
    if (r) setItems((cur) => [...cur, { kind: "system", ok: true, text: `Confirmado e executado: ${r.summary}`, link: r.link }]);
  };

  return (
    <aside
      className="relative flex h-full w-[400px] shrink-0 flex-col border-l border-line bg-surface"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
      }}
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="grid size-7 place-items-center rounded-lg bg-brand text-white">
            <Sparkles className="size-4" />
          </div>
          <div>
            <div className="text-sm font-semibold">Copiloto</div>
            <div className="text-[11px] text-faint">
              {mode === null ? "…" : mode.claude ? `Claude · ${mode.model}` : "Modo roteirizado (sem chave de API)"}
            </div>
          </div>
        </div>
        {items.length > 0 && (
          <button className={btn.ghost} onClick={() => (setItems([]), setStates({}))} title="Nova conversa">
            Limpar
          </button>
        )}
      </div>

      <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {items.length === 0 && (
          <div className="fade-in space-y-4">
            <div className="rounded-xl bg-surface-2 p-3 text-sm text-ink">
              Olá! Eu opero o ERP para você: consulto, preparo notas, cobranças, conciliações e lançamentos, e
              <b> sempre mostro um cartão para você confirmar</b> antes de mudar qualquer dado.
            </div>
            <div className="space-y-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} className="flex w-full items-center justify-between rounded-lg border border-line px-3 py-2 text-left text-sm hover:border-brand hover:bg-brand-soft">
                  {s} <ChevronRight className="size-4 text-faint" />
                </button>
              ))}
            </div>
            <p className="text-xs text-faint">Dica: arraste um extrato .ofx ou um XML de NF-e para cá.</p>
          </div>
        )}

        {items.map((it, i) =>
          it.kind === "user" ? (
            <div key={i} className="fade-in flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-3 py-2 text-sm text-white">
                {it.text}
                {it.attachments?.map((a) => (
                  <div key={a.id} className="mt-1 flex items-center gap-1 text-xs text-indigo-100">
                    <FileText className="size-3.5" /> {a.name}
                  </div>
                ))}
              </div>
            </div>
          ) : it.kind === "system" ? (
            <div key={i} className={cx("fade-in flex items-start gap-2 rounded-lg px-3 py-2 text-xs", it.ok ? "bg-pos-soft text-pos" : "bg-surface-2 text-muted")}>
              {it.ok ? <Check className="mt-0.5 size-3.5 shrink-0" /> : <X className="mt-0.5 size-3.5 shrink-0" />}
              <span className="flex-1">{it.text.replace(/^Confirmado e executado: /, "")}</span>
              {it.link && (
                <Link href={it.link} className="shrink-0 font-medium underline">
                  Abrir
                </Link>
              )}
            </div>
          ) : (
            <div key={i} className="fade-in space-y-2">
              {it.events.map((e, j) => {
                if (e.type === "text")
                  return (
                    <div key={j} className="flex gap-2">
                      <Bot className="mt-0.5 size-4 shrink-0 text-brand" />
                      <div className="text-sm whitespace-pre-wrap text-ink">{e.text}</div>
                    </div>
                  );
                if (e.type === "error")
                  return (
                    <div key={j} className="rounded-lg bg-neg-soft px-3 py-2 text-xs text-neg">
                      {e.text}
                    </div>
                  );
                if (e.type === "tool")
                  return (
                    <div key={j} className="ml-6 flex items-center gap-1.5 text-[11px] text-faint">
                      <Search className="size-3" />
                      <span>
                        {e.ok ? "Consultei" : "Tentei"}: {e.title}
                        {!e.ok && <span className="text-neg"> · {e.summary}</span>}
                      </span>
                      {e.ok && e.link && (
                        <Link href={e.link} className="text-brand hover:underline">
                          ver na tela
                        </Link>
                      )}
                    </div>
                  );
                const st = states[e.id] ?? "pendente";
                return (
                  <div key={j} className={cx("ml-6 overflow-hidden rounded-xl border bg-surface shadow-sm", st === "pendente" ? "border-brand/40" : "border-line opacity-90")}>
                    <div className="flex items-start justify-between gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
                      <div>
                        <div className="text-sm font-semibold">{e.preview.title}</div>
                        {e.preview.subtitle && <div className="text-xs text-muted">{e.preview.subtitle}</div>}
                      </div>
                      <Badge tone={RISK_TONE[e.risk]}>{RISK_TEXT[e.risk]}</Badge>
                    </div>
                    <div className="px-3 py-3">
                      <PreviewBody p={e.preview} />
                    </div>
                    <div className="flex items-center justify-end gap-2 border-t border-line px-3 py-2">
                      {st === "pendente" && (
                        <>
                          <button className={btn.small} onClick={() => decide(e, false)}>
                            Recusar
                          </button>
                          <button className={cx(btn.primary, "py-1 text-xs")} onClick={() => decide(e, true)}>
                            Confirmar
                          </button>
                        </>
                      )}
                      {st === "executando" && <Loader2 className="size-4 animate-spin text-brand" />}
                      {st === "confirmado" && <Badge tone="pos">✓ Executado</Badge>}
                      {st === "recusado" && <Badge>Recusado</Badge>}
                    </div>
                  </div>
                );
              })}
            </div>
          ),
        )}
        {busy && (
          <div className="typing flex gap-1 pl-6 text-2xl leading-none text-brand">
            <span>•</span>
            <span>•</span>
            <span>•</span>
          </div>
        )}
      </div>

      <div className="border-t border-line p-3">
        {atts.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {atts.map((a) => (
              <span key={a.id} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-xs">
                <FileText className="size-3.5" /> {a.name}
                <button onClick={() => setAtts((c) => c.filter((x) => x.id !== a.id))} aria-label="Remover">
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-line bg-surface px-2 py-1.5 focus-within:border-brand">
          <button className={btn.ghost} onClick={() => fileInput.current?.click()} title="Anexar extrato OFX ou XML de NF-e">
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".ofx,.xml,.txt"
            className="hidden"
            multiple
            onChange={(e) => e.target.files && upload(e.target.files)}
          />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!busy) send(text, atts);
              }
            }}
            rows={1}
            placeholder="Pergunte ou peça algo…"
            className="max-h-32 min-h-[32px] flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-faint"
          />
          <button className={cx(btn.primary, "size-8 rounded-lg p-0")} disabled={busy || (!text.trim() && !atts.length)} onClick={() => send(text, atts)} aria-label="Enviar">
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>

      {drag && (
        <div className="pointer-events-none absolute inset-2 grid place-items-center rounded-2xl border-2 border-dashed border-brand bg-brand-soft/90 text-sm font-medium text-brand">
          Solte o extrato (.ofx) ou o XML da NF-e
        </div>
      )}
    </aside>
  );
}

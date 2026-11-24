"use client";

import { CornerDownLeft, Search, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cx } from "./ui";

const COMMANDS = [
  { label: "Ir para Hoje", href: "/hoje", keys: "hoje painel inicio dashboard" },
  { label: "Ir para Inbox de exceções", href: "/inbox", keys: "inbox pendencias excecoes aprovar" },
  { label: "Pedidos de venda", href: "/vendas", keys: "vendas pedidos faturar" },
  { label: "Orçamentos", href: "/vendas?aba=orcamentos", keys: "orcamentos propostas aprovar vendas" },
  { label: "Contas a receber", href: "/financeiro?tipo=receber", keys: "receber clientes titulos cobranca" },
  { label: "Contas a pagar", href: "/financeiro?tipo=pagar", keys: "pagar fornecedores boletos despesas" },
  { label: "Extrato e conciliação", href: "/financeiro?tipo=extrato", keys: "extrato banco conciliacao ofx" },
  { label: "Notas fiscais", href: "/fiscal", keys: "fiscal notas nfe nfse xml" },
  { label: "Clientes e fornecedores", href: "/cadastros", keys: "cadastros clientes fornecedores produtos novo cliente editar preco" },
  { label: "DRE e projeção de caixa", href: "/relatorios", keys: "relatorios dre resultado fluxo caixa" },
  { label: "Atividade dos agentes", href: "/atividade", keys: "atividade historico auditoria desfazer" },
];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function CommandBar() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const show = useCallback(() => {
    setQ("");
    setSel(0);
    setOpen(true);
    setTimeout(() => input.current?.focus(), 0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  const results = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const nav = words.length
      ? COMMANDS.filter((c) => words.every((w) => norm(c.label + " " + c.keys).includes(w)))
      : COMMANDS;
    const ask = q.trim() ? [{ label: `Perguntar ao Copiloto: “${q.trim()}”`, ask: q.trim() }] : [];
    // Frase com cara de pergunta/pedido: o Copiloto vem primeiro.
    const looksLikeAsk = q.trim().split(/\s+/).length >= 3 || /\?$/.test(q.trim());
    return looksLikeAsk ? [...ask, ...nav] : [...nav, ...ask];
  }, [q]);

  const run = (r: (typeof results)[number]) => {
    setOpen(false);
    if ("ask" in r) window.dispatchEvent(new CustomEvent("copilot:ask", { detail: r.ask }));
    else router.push(r.href);
  };

  return (
    <>
      <button
        onClick={show}
        className="flex w-full max-w-md items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-faint hover:border-brand/50"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Pergunte ou busque…</span>
        <kbd className="rounded border border-line px-1.5 text-[10px] font-medium">Ctrl K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[14vh]" onClick={() => setOpen(false)}>
          <div className="fade-in w-full max-w-xl overflow-hidden rounded-2xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-faint" />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSel(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSel((s) => Math.min(s + 1, results.length - 1));
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSel((s) => Math.max(s - 1, 0));
                  }
                  if (e.key === "Enter" && results[sel]) run(results[sel]);
                }}
                placeholder="Ex.: contas a pagar da semana · fatura o pedido 1042"
                className="flex-1 bg-transparent py-3.5 text-sm outline-none"
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {results.map((r, i) => (
                <button
                  key={r.label}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => run(r)}
                  className={cx("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm", i === sel ? "bg-brand-soft text-brand" : "text-ink")}
                >
                  {"ask" in r ? <Sparkles className="size-4" /> : <CornerDownLeft className="size-4 text-faint" />}
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

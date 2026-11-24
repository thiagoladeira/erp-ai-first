import { Sparkles } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { ActionButton, AskButton } from "@/components/action-button";
import { OrderFormButton } from "@/components/order-form";
import { Badge, Card, cx, Empty, PageHeader, td, th } from "@/components/ui";
import { getDb } from "@/lib/db";
import { diffDays, fmtDate, today } from "@/lib/core/dates";
import { brl } from "@/lib/core/money";
import {
  docsForOrder,
  getOrder,
  getQuote,
  listOrders,
  listParties,
  listProducts,
  listQuotes,
  quoteSituation,
  type OrderItem,
  type QuoteSituation,
} from "@/lib/core/repo";

const STATUS_TONE = { aberto: "brand", faturado: "pos", cancelado: "neutral" } as const;
const QUOTE_TONE: Record<QuoteSituation, "brand" | "pos" | "neutral" | "warn"> = {
  aberto: "brand",
  vencido: "warn",
  aprovado: "pos",
  recusado: "neutral",
};

const TABS = [
  { key: "pedidos", label: "Pedidos" },
  { key: "orcamentos", label: "Orçamentos" },
] as const;

function Items({ items }: { items: OrderItem[] }) {
  return (
    <table className="mt-3 w-full text-sm">
      <tbody>
        {items.map((i) => (
          <tr key={i.id} className="border-t border-line">
            <td className="py-1.5">{i.name}</td>
            <td className="py-1.5 text-xs text-muted">{i.kind === "produto" ? "Produto · NF-e" : "Serviço · NFS-e"}</td>
            <td className="num py-1.5 text-right">
              {i.qty} {i.unit}
            </td>
            <td className="num py-1.5 text-right">{brl(i.unit_cents)}</td>
            <td className="num py-1.5 text-right font-medium">{brl(i.total_cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const safe = <T,>(fn: () => T): T | null => {
  try {
    return fn();
  } catch {
    return null;
  }
};

export default async function VendasPage({ searchParams }: PageProps<"/vendas">) {
  await connection();
  const sp = await searchParams;
  const db = getDb();
  const T = today();
  const aba = sp.aba === "orcamentos" || sp.orcamento ? "orcamentos" : "pedidos";
  const orders = listOrders(db);
  const quotes = listQuotes(db);
  const open = orders.filter((o) => o.status === "aberto");
  const openQuotes = quotes.filter((q) => q.status === "aberto");

  const customers = listParties(db, "cliente").map((p) => ({ id: p.id, name: p.name }));
  const products = listProducts(db).map((p) => ({ id: p.id, sku: p.sku, name: p.name, unit: p.unit, price_cents: p.price_cents, kind: p.kind }));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Vendas"
        subtitle={
          aba === "pedidos"
            ? `${open.length} pedidos em aberto somando ${brl(open.reduce((s, o) => s + o.total_cents, 0))}`
            : `${openQuotes.length} orçamentos em aberto somando ${brl(openQuotes.reduce((s, q) => s + q.total_cents, 0))}`
        }
        actions={
          <>
            <OrderFormButton mode={aba === "pedidos" ? "pedido" : "orcamento"} customers={customers} products={products} />
            <AskButton prompt={aba === "pedidos" ? "Quero criar um novo pedido de venda." : "Quero fazer um orçamento."}>
              <Sparkles className="size-4 text-brand" /> Com o Copiloto
            </AskButton>
          </>
        }
      />
      <div className="mb-4 flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "pedidos" ? "/vendas" : "/vendas?aba=orcamentos"}
            className={cx("-mb-px border-b-2 px-3 py-2 text-sm", aba === t.key ? "border-brand font-medium text-brand" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
            {t.key === "orcamentos" && openQuotes.length > 0 && <span className="ml-1.5 text-xs text-faint">{openQuotes.length}</span>}
          </Link>
        ))}
      </div>
      {aba === "pedidos" ? <Pedidos /> : <Orcamentos />}
    </div>
  );

  function Pedidos() {
    const focus = sp.pedido ? Number(sp.pedido) : null;
    const detail = focus ? safe(() => getOrder(db, focus)) : null;
    return (
      <>
        {detail && (
          <Card className="mb-5 p-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-sm font-semibold">
                  Pedido {detail.number} · {detail.party_name}
                </div>
                <div className="text-xs text-muted">
                  {fmtDate(detail.date)} · prazo {detail.payment_days} dias · {detail.status}
                  {detail.notes && ` · ${detail.notes}`}
                </div>
              </div>
              <Badge tone={STATUS_TONE[detail.status]}>{detail.status}</Badge>
            </div>
            <Items items={detail.items} />
            {docsForOrder(db, detail.id).map((d) => (
              <div key={d.id} className="mt-2 text-xs text-muted">
                {d.kind} {d.number} · {d.status} · protocolo {d.protocol}
              </div>
            ))}
          </Card>
        )}
        <Card className="overflow-hidden">
          <table className="w-full">
            <thead className="border-b border-line bg-surface-2/50">
              <tr>
                <th className={th}>Pedido</th>
                <th className={th}>Data</th>
                <th className={th}>Cliente</th>
                <th className={th + " text-right"}>Itens</th>
                <th className={th + " text-right"}>Total</th>
                <th className={th}>Situação</th>
                <th className={th + " text-right"}>Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((o) => (
                <tr key={o.id} className={cx("hover:bg-surface-2/40", focus === o.number && "bg-brand-soft/50")}>
                  <td className={td + " font-medium"}>
                    <a href={`/vendas?pedido=${o.number}`} className="hover:text-brand hover:underline">
                      {o.number}
                    </a>
                  </td>
                  <td className={td + " text-muted"}>{fmtDate(o.date)}</td>
                  <td className={td}>{o.party_name}</td>
                  <td className={td + " num text-right text-muted"}>{o.item_count}</td>
                  <td className={td + " num text-right"}>{brl(o.total_cents)}</td>
                  <td className={td}>
                    <Badge tone={STATUS_TONE[o.status]}>{o.status}</Badge>
                  </td>
                  <td className={td + " text-right"}>
                    <div className="flex justify-end gap-1.5">
                      {o.status === "aberto" && (
                        <>
                          <ActionButton action="emitir_nota" input={{ pedido: o.number }}>
                            Faturar
                          </ActionButton>
                          <ActionButton action="cancelar_pedido" input={{ pedido: o.number }} variant="ghost">
                            Cancelar
                          </ActionButton>
                        </>
                      )}
                      {o.status === "faturado" && (
                        <ActionButton action="cancelar_faturamento" input={{ pedido: o.number }} variant="ghost">
                          Cancelar notas
                        </ActionButton>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </>
    );
  }

  function Orcamentos() {
    const focus = sp.orcamento ? Number(sp.orcamento) : null;
    const detail = focus ? safe(() => getQuote(db, focus)) : null;
    return (
      <>
        {detail && (
          <Card className="mb-5 p-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-sm font-semibold">
                  Orçamento {detail.number} · {detail.party_name}
                </div>
                <div className="text-xs text-muted">
                  {fmtDate(detail.date)} · válido até {fmtDate(detail.valid_until)} · pagamento em {detail.payment_days} dias
                  {detail.notes && ` · ${detail.notes}`}
                </div>
              </div>
              <Badge tone={QUOTE_TONE[quoteSituation(detail, T)]}>{quoteSituation(detail, T)}</Badge>
            </div>
            <Items items={detail.items} />
            {detail.order_number && (
              <div className="mt-2 text-xs text-muted">
                Virou o{" "}
                <a className="text-brand hover:underline" href={`/vendas?pedido=${detail.order_number}`}>
                  pedido {detail.order_number}
                </a>
              </div>
            )}
            {detail.refusal_reason && <div className="mt-2 text-xs text-muted">Motivo da recusa: {detail.refusal_reason}</div>}
          </Card>
        )}
        <Card className="overflow-hidden">
          {quotes.length === 0 ? (
            <Empty>Nenhum orçamento ainda.</Empty>
          ) : (
            <table className="w-full">
              <thead className="border-b border-line bg-surface-2/50">
                <tr>
                  <th className={th}>Orçamento</th>
                  <th className={th}>Cliente e validade</th>
                  <th className={th + " text-right"}>Total</th>
                  <th className={th}>Situação</th>
                  <th className={th + " text-right"}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {quotes.map((q) => {
                  const sit = quoteSituation(q, T);
                  return (
                    <tr key={q.id} className={cx("hover:bg-surface-2/40", focus === q.number && "bg-brand-soft/50")}>
                      <td className={td + " font-medium"}>
                        <a href={`/vendas?aba=orcamentos&orcamento=${q.number}`} className="hover:text-brand hover:underline">
                          {q.number}
                        </a>
                      </td>
                      <td className={td}>
                        <div>{q.party_name}</div>
                        <div className={cx("text-[11px]", sit === "vencido" ? "text-warn" : "text-faint")}>
                          {sit === "vencido" ? `venceu há ${diffDays(T, q.valid_until)} dias` : `válido até ${fmtDate(q.valid_until)}`}
                        </div>
                      </td>
                      <td className={td + " num text-right whitespace-nowrap"}>{brl(q.total_cents)}</td>
                      <td className={td}>
                        <Badge tone={QUOTE_TONE[sit]}>{sit}</Badge>
                        {q.order_number && (
                          <a href={`/vendas?pedido=${q.order_number}`} className="mt-0.5 block text-[11px] text-brand hover:underline">
                            pedido {q.order_number}
                          </a>
                        )}
                      </td>
                      <td className={td + " text-right"}>
                        {q.status === "aberto" && (
                          <div className="flex justify-end gap-1 whitespace-nowrap">
                            <ActionButton action="aprovar_orcamento" input={{ orcamento: q.number }}>
                              Aprovar
                            </ActionButton>
                            <ActionButton action="enviar_orcamento" input={{ orcamento: q.number, canal: "whatsapp" }} variant="ghost">
                              {sit === "vencido" ? "Reenviar" : "Enviar"}
                            </ActionButton>
                            <ActionButton action="recusar_orcamento" input={{ orcamento: q.number }} variant="ghost">
                              Recusar
                            </ActionButton>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </>
    );
  }
}

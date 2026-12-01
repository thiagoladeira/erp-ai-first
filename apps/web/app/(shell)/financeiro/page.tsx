import { Download, FileUp, Landmark } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { ActionButton } from "@/components/action-button";
import { Badge, btn, Card, cx, Empty, PageHeader, td, th } from "@/components/ui";
import { getDb } from "@/lib/db";
import { diffDays, fmtDate, today } from "@/lib/core/dates";
import { brl } from "@/lib/core/money";
import { listBankTxns, listTitles, type Title } from "@/lib/core/repo";

const TABS = [
  { key: "receber", label: "Contas a receber" },
  { key: "pagar", label: "Contas a pagar" },
  { key: "extrato", label: "Extrato e conciliação" },
] as const;

const FILTERS = [
  { key: "aberto", label: "Em aberto" },
  { key: "vencido", label: "Vencidos" },
  { key: "pago", label: "Pagos" },
  { key: "todos", label: "Todos" },
] as const;

function statusBadge(t: Title, T: string) {
  if (t.status === "pago") return <Badge tone="pos">{t.type === "receber" ? "recebido" : "pago"} {t.paid_at ? fmtDate(t.paid_at).slice(0, 5) : ""}</Badge>;
  if (t.status === "cancelado") return <Badge>cancelado</Badge>;
  if (t.due_date < T) return <Badge tone="neg">{diffDays(T, t.due_date)}d em atraso</Badge>;
  if (t.due_date === T) return <Badge tone="warn">vence hoje</Badge>;
  return <Badge tone="brand">em aberto</Badge>;
}

export default async function FinanceiroPage({ searchParams }: PageProps<"/financeiro">) {
  await connection();
  const sp = await searchParams;
  const tipo = (["receber", "pagar", "extrato"].includes(String(sp.tipo)) ? sp.tipo : "receber") as (typeof TABS)[number]["key"];
  const sit = (FILTERS.some((f) => f.key === sp.situacao) ? sp.situacao : "aberto") as (typeof FILTERS)[number]["key"];
  const destaque = sp.destaque ? Number(sp.destaque) : null;
  const db = getDb();
  const T = today();

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Financeiro"
        actions={
          tipo === "pagar" ? (
            <>
              <a className={btn.ghost} href="/api/samples/xml">
                <Download className="size-4" /> XML de exemplo
              </a>
              <ActionButton action="importar_nfe_compra" input={{ exemplo: true }} variant="secondary">
                <FileUp className="size-4" /> Lançar NF-e de compra (XML)
              </ActionButton>
            </>
          ) : tipo === "extrato" ? (
            <>
              <a className={btn.ghost} href="/api/samples/ofx">
                <Download className="size-4" /> OFX de exemplo
              </a>
              <ActionButton action="importar_extrato" input={{ exemplo: true }} variant="primary">
                <Landmark className="size-4" /> Importar extrato do banco
              </ActionButton>
            </>
          ) : null
        }
      />
      <div className="mb-4 flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/financeiro?tipo=${t.key}`}
            className={cx("-mb-px border-b-2 px-3 py-2 text-sm", tipo === t.key ? "border-brand font-medium text-brand" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tipo === "extrato" ? (
        <Extrato />
      ) : (
        <>
          <div className="mb-3 flex gap-1.5">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={`/financeiro?tipo=${tipo}&situacao=${f.key}`}
                className={cx("rounded-full px-3 py-1 text-xs font-medium", sit === f.key ? "bg-ink text-white" : "bg-surface text-muted ring-1 ring-line hover:text-ink")}
              >
                {f.label}
              </Link>
            ))}
          </div>
          <Titles tipo={tipo} sit={sit} destaque={destaque} T={T} />
        </>
      )}
    </div>
  );

  function Titles({ tipo, sit, destaque, T }: { tipo: "receber" | "pagar"; sit: string; destaque: number | null; T: string }) {
    const ts = listTitles(db, {
      type: tipo,
      status: sit === "aberto" || sit === "pago" ? (sit as "aberto" | "pago") : undefined,
      overdueAt: sit === "vencido" ? T : undefined,
    }).filter((t) => sit !== "todos" || t.status !== "cancelado");
    const total = ts.reduce((s, t) => s + t.amount_cents, 0);
    return (
      <Card className="overflow-hidden">
        <table className="w-full">
          <thead className="border-b border-line bg-surface-2/50">
            <tr>
              <th className={th}>Vencimento</th>
              <th className={th}>{tipo === "receber" ? "Cliente" : "Fornecedor"}</th>
              <th className={th}>Descrição</th>
              <th className={th}>Categoria</th>
              <th className={th + " text-right"}>Valor</th>
              <th className={th}>Situação</th>
              <th className={th + " text-right"}>Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {ts.map((t) => (
              <tr key={t.id} className={cx("hover:bg-surface-2/40", destaque === t.id && "bg-brand-soft/60")}>
                <td className={td + " num whitespace-nowrap text-muted"}>{fmtDate(t.due_date)}</td>
                <td className={td}>{t.party_name}</td>
                <td className={td + " text-muted"}>
                  {t.description}
                  {t.document && <div className="text-[11px] text-faint">{t.document}</div>}
                </td>
                <td className={td + " text-xs text-muted"}>{t.category}</td>
                <td className={td + " num text-right whitespace-nowrap"}>{brl(t.amount_cents)}</td>
                <td className={td}>{statusBadge(t, T)}</td>
                <td className={td + " text-right"}>
                  <div className="flex justify-end gap-1.5">
                    {t.status === "aberto" && tipo === "receber" && t.due_date <= T && (
                      <ActionButton action="enviar_cobranca" input={{ titulo_id: t.id, canal: "whatsapp" }} variant="ghost">
                        Cobrar
                      </ActionButton>
                    )}
                    {t.status === "aberto" && (
                      <ActionButton action="baixar_titulo" input={{ titulo_id: t.id }}>{tipo === "receber" ? "Receber" : "Pagar"}</ActionButton>
                    )}
                    {t.status === "pago" && (
                      <ActionButton action="estornar_baixa" input={{ titulo_id: t.id }} variant="ghost">Estornar</ActionButton>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          {ts.length > 0 && (
            <tfoot className="border-t border-line bg-surface-2/40">
              <tr>
                <td className={td + " font-medium"} colSpan={4}>{ts.length} títulos</td>
                <td className={td + " num text-right font-semibold"}>{brl(total)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
        {!ts.length && <Empty>Nenhum título neste filtro.</Empty>}
      </Card>
    );
  }

  function Extrato() {
    const txns = listBankTxns(db);
    const titles = new Map(listTitles(db).map((x) => [x.id, x]));
    return (
      <Card className="overflow-hidden">
        {!txns.length ? (
          <Empty>
            Nenhum extrato importado ainda. Clique em <b>Importar extrato do banco</b> ou arraste um arquivo .ofx para o Copiloto.
          </Empty>
        ) : (
          <table className="w-full">
            <thead className="border-b border-line bg-surface-2/50">
              <tr>
                <th className={th}>Data</th>
                <th className={th}>Histórico</th>
                <th className={th + " text-right"}>Valor</th>
                <th className={th}>Situação</th>
                <th className={th}>Conciliado com</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {txns.map((t) => {
                const title = t.title_id ? titles.get(t.title_id) : null;
                return (
                  <tr key={t.id}>
                    <td className={td + " num text-muted"}>{fmtDate(t.date)}</td>
                    <td className={td + " font-mono text-xs"}>{t.description}</td>
                    <td className={cx(td, "num text-right whitespace-nowrap", t.amount_cents < 0 ? "text-neg" : "text-pos")}>{brl(t.amount_cents)}</td>
                    <td className={td}>
                      {t.status === "conciliado" ? <Badge tone="pos">conciliado</Badge> : t.status === "ignorado" ? <Badge>ignorado</Badge> : (
                        <Link href="/inbox"><Badge tone="warn">revisar na Inbox</Badge></Link>
                      )}
                    </td>
                    <td className={td + " text-xs text-muted"}>{title ? `${title.party_name} — ${title.description}` : t.entry_id ? "Lançado como despesa" : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    );
  }
}

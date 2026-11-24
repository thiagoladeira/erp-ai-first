import { FlaskConical } from "lucide-react";
import { connection } from "next/server";
import { ActionButton } from "@/components/action-button";
import { Badge, Card, Empty, PageHeader, td, th } from "@/components/ui";
import { getDb } from "@/lib/db";
import { fmtDate } from "@/lib/core/dates";
import { brl } from "@/lib/core/money";
import { listFiscalDocs } from "@/lib/core/repo";
import type { TaxResult } from "@/lib/core/tax";

export default async function FiscalPage() {
  await connection();
  const docs = listFiscalDocs(getDb());
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Notas fiscais emitidas" subtitle="NF-e (produtos) e NFS-e (serviços) geradas pelo faturamento dos pedidos." />
      <div className="mb-4 flex items-center gap-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
        <FlaskConical className="size-4" />
        Ambiente de demonstração: as notas são <b>simuladas</b> (numeração, chave e protocolo fictícios). Em produção, a emissão passa por um provedor homologado.
      </div>
      <Card className="overflow-hidden">
        <table className="w-full">
          <thead className="border-b border-line bg-surface-2/50">
            <tr>
              <th className={th}>Nota</th>
              <th className={th}>Emissão</th>
              <th className={th}>Pedido</th>
              <th className={th}>Destinatário</th>
              <th className={th + " text-right"}>Total</th>
              <th className={th + " text-right"}>CBS / IBS (teste)</th>
              <th className={th}>Situação</th>
              <th className={th}>Chave de acesso</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {docs.map((d) => {
              const taxes = JSON.parse(d.taxes_json) as TaxResult;
              const cbs = taxes.lines.find((l) => l.name.startsWith("CBS"))?.value ?? 0;
              const ibs = taxes.lines.find((l) => l.name.startsWith("IBS"))?.value ?? 0;
              return (
                <tr key={d.id} className="hover:bg-surface-2/40">
                  <td className={td + " font-medium whitespace-nowrap"}>
                    {d.kind} {d.number}
                  </td>
                  <td className={td + " num text-muted"}>{fmtDate(d.issued_at)}</td>
                  <td className={td + " text-muted"}>{d.order_number}</td>
                  <td className={td}>{d.party_name}</td>
                  <td className={td + " num text-right"}>{brl(d.total_cents)}</td>
                  <td className={td + " num text-right text-xs text-muted"}>
                    {brl(cbs)} / {brl(ibs)}
                  </td>
                  <td className={td}>
                    <Badge tone={d.status === "autorizada" ? "pos" : "neutral"}>{d.status}</Badge>
                  </td>
                  <td className={td + " font-mono text-[11px] text-faint"} title={d.access_key}>
                    {d.access_key.slice(0, 8)}…{d.access_key.slice(-6)}
                  </td>
                  <td className={td + " text-right"}>
                    {d.status === "autorizada" && d.order_number && (
                      <ActionButton action="cancelar_faturamento" input={{ pedido: d.order_number }} variant="ghost">
                        Cancelar
                      </ActionButton>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!docs.length && <Empty>Nenhuma nota emitida.</Empty>}
      </Card>
    </div>
  );
}

import { connection } from "next/server";
import { ForecastChart } from "@/components/forecast-chart";
import { Card, CardHeader, cx, PageHeader, td } from "@/components/ui";
import { getDb } from "@/lib/db";
import { fmtDate, today } from "@/lib/core/dates";
import { brl } from "@/lib/core/money";
import { trialBalance } from "@/lib/core/ledger";
import { cashForecast, dre } from "@/lib/core/reports";

export default async function RelatoriosPage() {
  await connection();
  const db = getDb();
  const T = today();
  const from = T.slice(0, 8) + "01";
  const r = dre(db, from, T);
  const tb = trialBalance(db);
  const debits = tb.filter((a) => a.nature === "D").reduce((s, a) => s + a.balance, 0);
  const credits = tb.filter((a) => a.nature === "C").reduce((s, a) => s + a.balance, 0);
  const neg = (v: number) => (v ? -v : 0);
  const rows: [string, number, boolean?][] = [
    ["Receita de produtos", r.receitaProdutos],
    ["Receita de serviços", r.receitaServicos],
    ["Receita bruta", r.receitaBruta, true],
    ["(−) Impostos sobre vendas (Simples)", neg(r.deducoes)],
    ["(−) Compras de mercadorias", neg(r.compras)],
    ["(−) Despesas operacionais", neg(r.despesas)],
    ["(−) Tarifas bancárias", neg(r.tarifas)],
    ["Resultado do período", r.resultado, true],
  ];
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Relatórios" subtitle="Todos os números saem do razão de partidas dobradas: o mesmo que o Copiloto consulta." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="DRE gerencial" subtitle={`${fmtDate(from)} a ${fmtDate(T)} (regime de competência)`} />
          <table className="w-full">
            <tbody className="divide-y divide-line">
              {rows.map(([label, v, strong]) => (
                <tr key={label} className={cx(strong && "bg-surface-2/50 font-semibold")}>
                  <td className={td}>{label}</td>
                  <td className={cx(td, "num text-right", v < 0 && "text-neg")}>{brl(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader
            title="Balancete"
            subtitle={debits === credits ? "Débitos = créditos ✓ (razão fechado)" : "ATENÇÃO: razão desbalanceado"}
          />
          <table className="w-full">
            <tbody className="divide-y divide-line">
              {tb.map((a) => (
                <tr key={a.account}>
                  <td className={td + " font-mono text-xs text-faint"}>{a.code}</td>
                  <td className={td}>{a.name}</td>
                  <td className={td + " num text-right"}>{brl(a.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <Card>
        <CardHeader title="Projeção de caixa: 45 dias" subtitle="Saldo atual + títulos em aberto por vencimento (vencidos contam como hoje)." />
        <div className="px-3 pt-2 pb-1">
          <ForecastChart days={cashForecast(db, T, 45)} />
        </div>
      </Card>
    </div>
  );
}

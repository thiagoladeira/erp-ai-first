import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { ActivityList } from "@/components/activity-list";
import { KpiCard } from "@/components/explain";
import { ForecastChart } from "@/components/forecast-chart";
import { InboxCard } from "@/components/inbox-card";
import { Card, CardHeader, Empty } from "@/components/ui";
import { getDb } from "@/lib/db";
import { fmtDate, fmtDateLong, today } from "@/lib/core/dates";
import { brl } from "@/lib/core/money";
import { listActivity, listInbox, listTitles } from "@/lib/core/repo";
import { cashForecast, summary } from "@/lib/core/reports";

export default async function HojePage() {
  await connection();
  const db = getDb();
  const T = today();
  const s = summary(db, T);
  const forecast = cashForecast(db, T, 21);
  const min = forecast.reduce((m, d) => (d.saldo < m.saldo ? d : m), forecast[0]);
  const inbox = listInbox(db);
  const activity = listActivity(db, 6);
  const semana = listTitles(db, { type: "receber", status: "aberto", from: T, to: s.receberSemana.to });
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date()));
  const greet = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{greet}! Este é o seu dia.</h1>
        <p className="mt-1 text-sm text-muted first-letter:uppercase">
          {fmtDateLong(T)} ·{" "}
          {inbox.length ? (
            <Link href="/inbox" className="font-medium text-brand hover:underline">
              {inbox.length} decis{inbox.length > 1 ? "ões" : "ão"} esperando você
            </Link>
          ) : (
            "nada pendente na Inbox"
          )}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard metric="caixa" label="Saldo em caixa" value={s.caixa} hint="Conta corrente" />
        <KpiCard metric="receber_hoje" label="A receber hoje" value={s.receberHoje.total} hint={`${s.receberHoje.count} títulos`} tone="pos" />
        <KpiCard metric="pagar_hoje" label="A pagar hoje" value={s.pagarHoje.total} hint={`${s.pagarHoje.count} títulos`} />
        <KpiCard metric="vencidos" label="Recebíveis vencidos" value={s.vencidos.total} hint={`${s.vencidos.count} clientes em atraso`} tone={s.vencidos.total ? "neg" : "neutral"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader
              title="Saldo projetado: próximos 21 dias"
              subtitle={`Pelos títulos em aberto, o menor saldo será ${brl(min.saldo)} em ${fmtDate(min.date)}.`}
            />
            <div className="px-3 pt-2 pb-1">
              <ForecastChart days={forecast} />
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Precisa de você"
              subtitle="Os agentes resolveram o resto. Estas decisões são suas."
              action={
                <Link href="/inbox" className="flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                  Ver inbox <ArrowRight className="size-3" />
                </Link>
              }
            />
            <div className="space-y-3 p-4">
              {inbox.length ? inbox.slice(0, 3).map((i) => <InboxCard key={i.id} item={i} compact />) : <Empty>Tudo em dia. 🎉</Empty>}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader
              title="O que os agentes fizeram"
              action={
                <Link href="/atividade" className="text-xs font-medium text-brand hover:underline">
                  Tudo
                </Link>
              }
            />
            <ActivityList items={activity} compact />
          </Card>
          <Card>
            <CardHeader title="A receber nesta semana" subtitle={`${brl(s.receberSemana.total)} em ${s.receberSemana.count} títulos`} />
            <ul className="divide-y divide-line">
              {semana.slice(0, 6).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate">{t.party_name}</div>
                    <div className="text-[11px] text-faint">{t.due_date === T ? "hoje" : fmtDate(t.due_date)}</div>
                  </div>
                  <div className="num whitespace-nowrap">{brl(t.amount_cents)}</div>
                </li>
              ))}
              {!semana.length && <Empty>Nada a receber nesta semana.</Empty>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

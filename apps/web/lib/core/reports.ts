import type { DB } from "../db";
import { addDays, diffDays, fmtDate, weekRange } from "./dates";
import { ACCOUNTS, balance, type Account } from "./ledger";
import { brl, type Cents } from "./money";
import { listInbox, listTitles, type Title } from "./repo";

const sum = (ts: Title[]) => ts.reduce((s, t) => s + t.amount_cents, 0);

export function summary(db: DB, today: string) {
  const week = weekRange(today);
  const receberHoje = listTitles(db, { type: "receber", status: "aberto", from: today, to: today });
  const pagarHoje = listTitles(db, { type: "pagar", status: "aberto", from: today, to: today });
  const vencidos = listTitles(db, { type: "receber", overdueAt: today });
  const pagarVencidos = listTitles(db, { type: "pagar", overdueAt: today });
  const receberSemana = listTitles(db, { type: "receber", status: "aberto", from: today, to: week.to });
  const pagarSemana = listTitles(db, { type: "pagar", status: "aberto", from: today, to: week.to });
  return {
    today,
    caixa: balance(db, "banco"),
    receberHoje: { total: sum(receberHoje), count: receberHoje.length },
    pagarHoje: { total: sum(pagarHoje), count: pagarHoje.length },
    vencidos: { total: sum(vencidos), count: vencidos.length },
    pagarVencidos: { total: sum(pagarVencidos), count: pagarVencidos.length },
    receberSemana: { total: sum(receberSemana), count: receberSemana.length, ...week },
    pagarSemana: { total: sum(pagarSemana), count: pagarSemana.length, ...week },
    inbox: listInbox(db).length,
  };
}

/** Projeção diária do saldo a partir dos títulos em aberto (vencidos entram hoje). */
export function cashForecast(db: DB, today: string, days = 21) {
  const open = listTitles(db, { status: "aberto", to: addDays(today, days) });
  let saldo = balance(db, "banco");
  const out: { date: string; entradas: Cents; saidas: Cents; saldo: Cents }[] = [];
  for (let i = 0; i <= days; i++) {
    const date = addDays(today, i);
    const dayTitles = open.filter((t) => (i === 0 ? t.due_date <= date : t.due_date === date));
    const entradas = sum(dayTitles.filter((t) => t.type === "receber"));
    const saidas = sum(dayTitles.filter((t) => t.type === "pagar"));
    saldo += entradas - saidas;
    out.push({ date, entradas, saidas, saldo });
  }
  return out;
}

export function dre(db: DB, from: string, to: string) {
  const b = (a: Account) => balance(db, a, { from, to });
  const receitaProdutos = b("receita_produtos");
  const receitaServicos = b("receita_servicos");
  const receitaBruta = receitaProdutos + receitaServicos;
  const deducoes = b("deducoes");
  const compras = b("custo_mercadorias");
  const despesas = b("despesas");
  const tarifas = b("tarifas");
  const resultado = receitaBruta - deducoes - compras - despesas - tarifas;
  return { from, to, receitaProdutos, receitaServicos, receitaBruta, deducoes, compras, despesas, tarifas, resultado };
}

export type Metric = "caixa" | "receber_hoje" | "pagar_hoje" | "vencidos" | "receber_semana" | "pagar_semana";

export const METRIC_LABEL: Record<Metric, string> = {
  caixa: "Saldo em caixa",
  receber_hoje: "A receber hoje",
  pagar_hoje: "A pagar hoje",
  vencidos: "Recebíveis vencidos",
  receber_semana: "A receber nesta semana",
  pagar_semana: "A pagar nesta semana",
};

export interface Explanation {
  metric: Metric;
  title: string;
  value: Cents;
  formula: string;
  narrative: string;
  rows: { label: string; detail: string; value: Cents; href?: string }[];
}

/** "Explique este número": decompõe o indicador até os documentos de origem. */
export function explain(db: DB, metric: Metric, today: string): Explanation {
  const titleRows = (ts: Title[]) =>
    ts.map((t) => ({
      label: t.party_name,
      detail: `${t.description} · venc. ${fmtDate(t.due_date)}${t.document && !t.description.includes(t.document) ? ` · ${t.document}` : ""}${
        t.due_date < today ? ` · ${diffDays(today, t.due_date)} dias de atraso` : ""
      }`,
      value: t.amount_cents,
      href: `/financeiro?tipo=${t.type}&destaque=${t.id}`,
    }));
  const week = weekRange(today);
  const byTitles = (ts: Title[], title: string, formula: string, extra = ""): Explanation => {
    const total = sum(ts);
    const top = [...ts].sort((a, b) => b.amount_cents - a.amount_cents)[0];
    const narrative =
      ts.length === 0
        ? "Não há títulos neste critério."
        : `São ${ts.length} título${ts.length > 1 ? "s" : ""} somando ${brl(total)}. O maior é de ${top.party_name} (${brl(
            top.amount_cents,
          )}, ${Math.round((top.amount_cents / total) * 100)}% do total).${extra}`;
    return { metric, title, value: total, formula, narrative, rows: titleRows(ts) };
  };

  switch (metric) {
    case "receber_hoje":
      return byTitles(
        listTitles(db, { type: "receber", status: "aberto", from: today, to: today }),
        METRIC_LABEL[metric],
        "Soma das contas a receber em aberto com vencimento hoje",
      );
    case "pagar_hoje":
      return byTitles(
        listTitles(db, { type: "pagar", status: "aberto", from: today, to: today }),
        METRIC_LABEL[metric],
        "Soma das contas a pagar em aberto com vencimento hoje",
      );
    case "vencidos": {
      const ts = listTitles(db, { type: "receber", overdueAt: today });
      const avg = ts.length ? Math.round(ts.reduce((s, t) => s + diffDays(today, t.due_date), 0) / ts.length) : 0;
      return byTitles(ts, METRIC_LABEL[metric], "Contas a receber em aberto com vencimento anterior a hoje", ts.length ? ` Atraso médio de ${avg} dias.` : "");
    }
    case "receber_semana":
      return byTitles(
        listTitles(db, { type: "receber", status: "aberto", from: today, to: week.to }),
        METRIC_LABEL[metric],
        `Contas a receber em aberto de hoje até ${fmtDate(week.to)} (vencidos não incluídos)`,
      );
    case "pagar_semana":
      return byTitles(
        listTitles(db, { type: "pagar", status: "aberto", from: today, to: week.to }),
        METRIC_LABEL[metric],
        `Contas a pagar em aberto de hoje até ${fmtDate(week.to)}`,
      );
    case "caixa": {
      const rows = db
        .prepare(
          `SELECT e.date, e.memo, l.debit_cents - l.credit_cents AS v
           FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
           WHERE l.account = 'banco' ORDER BY e.date DESC, e.id DESC LIMIT 12`,
        )
        .all() as { date: string; memo: string; v: number }[];
      const total = balance(db, "banco");
      const since = addDays(today, -30);
      const entr = db
        .prepare(
          `SELECT COALESCE(SUM(l.debit_cents),0) AS d, COALESCE(SUM(l.credit_cents),0) AS c
           FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account='banco' AND e.date > ?`,
        )
        .get(since) as { d: number; c: number };
      return {
        metric,
        title: METRIC_LABEL.caixa,
        value: total,
        formula: `Saldo da conta ${ACCOUNTS.banco.code} ${ACCOUNTS.banco.name} no razão (débitos − créditos)`,
        narrative: `Nos últimos 30 dias entraram ${brl(entr.d)} e saíram ${brl(entr.c)}, uma variação de ${brl(
          entr.d - entr.c,
        )}. Abaixo estão as últimas movimentações que formam o saldo.`,
        rows: rows.map((r) => ({ label: fmtDate(r.date), detail: r.memo, value: r.v })),
      };
    }
  }
}

import type { DB } from "../db";
import { addDays, diffDays, fmtDate } from "./dates";
import { reconcileTxn } from "./finance";
import { brl } from "./money";
import { addInbox, listTitles, type BankTxn, type Title } from "./repo";

export interface OfxTxn {
  fitid: string;
  date: string;
  amountCents: number;
  memo: string;
}

/** Parser OFX (SGML ou XML) suficiente para extratos de bancos brasileiros. */
export function parseOfx(text: string): OfxTxn[] {
  const out: OfxTxn[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const tag = (b: string, name: string) => {
    const m = b.match(new RegExp(`<${name}>([^<\\r\\n]+)`, "i"));
    return m ? m[1].trim() : "";
  };
  for (const b of blocks) {
    const raw = tag(b, "DTPOSTED");
    const amt = tag(b, "TRNAMT").replace(",", ".");
    if (!raw || !amt) continue;
    out.push({
      fitid: tag(b, "FITID") || `${raw}-${amt}-${out.length}`,
      date: `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`,
      amountCents: Math.round(Number(amt) * 100),
      memo: tag(b, "MEMO") || tag(b, "NAME") || "(sem descrição)",
    });
  }
  return out;
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** Pontua o quanto um título explica uma transação do extrato. */
export function scoreMatch(tx: Pick<BankTxn, "date" | "amount_cents" | "description">, t: Title): number {
  if (Math.abs(tx.amount_cents) !== t.amount_cents) return 0;
  if ((tx.amount_cents > 0 ? "receber" : "pagar") !== t.type) return 0;
  let score = 50;
  const days = Math.abs(diffDays(tx.date, t.due_date));
  score += Math.max(0, 20 - days * 2);
  const memo = norm(tx.description);
  const words = norm(t.party_name).split(/[^A-Z0-9]+/).filter((w) => w.length > 3 && !["LTDA", "CIA", "COMERCIO", "SERVICOS"].includes(w));
  if (words.some((w) => memo.includes(w))) score += 30;
  else if (t.party_doc && memo.replace(/\D/g, "").includes(t.party_doc.replace(/\D/g, ""))) score += 30;
  return score;
}

export function candidatesFor(db: DB, tx: Pick<BankTxn, "date" | "amount_cents" | "description">) {
  const titles = listTitles(db, {
    type: tx.amount_cents > 0 ? "receber" : "pagar",
    status: "aberto",
    from: addDays(tx.date, -45),
    to: addDays(tx.date, 30),
  });
  return titles
    .map((t) => ({ title: t, score: scoreMatch(tx, t) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);
}

export interface ImportResult {
  imported: number;
  duplicates: number;
  autoMatched: { txnId: number; titleId: number; label: string }[];
  toReview: number;
}

/**
 * Importa o extrato e roda o "Agente Financeiro":
 * - candidato único e forte (valor exato + nome no histórico) → concilia sozinho;
 * - vários candidatos ou nenhum → manda para a Inbox com a evidência.
 */
export function importStatement(db: DB, text: string, batch: string): ImportResult {
  const txns = parseOfx(text);
  const res: ImportResult = { imported: 0, duplicates: 0, autoMatched: [], toReview: 0 };
  const ins = db.prepare(
    "INSERT OR IGNORE INTO bank_txns (date, description, amount_cents, fitid, status, batch) VALUES (?,?,?,?, 'pendente', ?)",
  );
  const newIds: number[] = [];
  for (const t of txns) {
    const r = ins.run(t.date, t.memo, t.amountCents, t.fitid, batch);
    if (r.changes === 0) res.duplicates++;
    else {
      res.imported++;
      newIds.push(Number(r.lastInsertRowid));
    }
  }
  for (const id of newIds) {
    const tx = db.prepare("SELECT * FROM bank_txns WHERE id = ?").get(id) as unknown as BankTxn;
    const cands = candidatesFor(db, tx);
    const strong = cands.filter((c) => c.score >= 80);
    const evidence = {
      extrato: { data: fmtDate(tx.date), historico: tx.description, valor: brl(tx.amount_cents) },
      candidatos: cands.slice(0, 4).map((c) => ({
        titulo: c.title.id,
        descricao: `${c.title.party_name} — ${c.title.description}`,
        vencimento: fmtDate(c.title.due_date),
        valor: brl(c.title.amount_cents),
        confianca: `${Math.min(99, c.score)}%`,
      })),
    };
    if (strong.length === 1 && (cands.length === 1 || cands[1].score < 70)) {
      reconcileTxn(db, tx.id, strong[0].title.id);
      res.autoMatched.push({
        txnId: tx.id,
        titleId: strong[0].title.id,
        label: `${strong[0].title.party_name} ${brl(strong[0].title.amount_cents)}`,
      });
      continue;
    }
    res.toReview++;
    if (cands.length > 1) {
      addInbox(db, {
        kind: "conciliacao",
        agent: "Agente Financeiro",
        title: `${tx.amount_cents > 0 ? "Entrada" : "Saída"} de ${brl(Math.abs(tx.amount_cents))} pode ser de ${cands.length} títulos`,
        detail: `Extrato de ${fmtDate(tx.date)}: "${tx.description}". Encontrei mais de um título com o mesmo valor, então preciso que você escolha.`,
        evidence,
        proposal: {
          action: "conciliar_transacao",
          input: { transacao_id: tx.id, titulo_id: cands[0].title.id },
          label: `Conciliar com ${cands[0].title.party_name} (venc. ${fmtDate(cands[0].title.due_date)})`,
        },
        alternatives: cands.slice(1, 4).map((c) => ({
          action: "conciliar_transacao",
          input: { transacao_id: tx.id, titulo_id: c.title.id },
          label: `${c.title.party_name} (venc. ${fmtDate(c.title.due_date)})`,
        })),
      });
    } else if (cands.length === 1) {
      addInbox(db, {
        kind: "conciliacao",
        agent: "Agente Financeiro",
        title: `Confirme: ${brl(Math.abs(tx.amount_cents))} parece ser ${cands[0].title.party_name}`,
        detail: `Extrato de ${fmtDate(tx.date)}: "${tx.description}". O valor bate, mas o histórico não cita o nome.`,
        evidence,
        proposal: {
          action: "conciliar_transacao",
          input: { transacao_id: tx.id, titulo_id: cands[0].title.id },
          label: `Conciliar com ${cands[0].title.party_name}`,
        },
      });
    } else if (tx.amount_cents < 0 && /TARIFA|TAR |CESTA|IOF|PACOTE/i.test(tx.description)) {
      addInbox(db, {
        kind: "conciliacao",
        agent: "Agente Financeiro",
        title: `Saída de ${brl(-tx.amount_cents)} sem conta a pagar: parece tarifa bancária`,
        detail: `Extrato de ${fmtDate(tx.date)}: "${tx.description}". Não há título correspondente.`,
        evidence,
        proposal: {
          action: "classificar_transacao",
          input: { transacao_id: tx.id, categoria: "Tarifas bancárias" },
          label: "Lançar como tarifa bancária",
        },
        alternatives: [{ action: "ignorar_transacao", input: { transacao_id: tx.id }, label: "Ignorar" }],
      });
    } else {
      addInbox(db, {
        kind: "conciliacao",
        agent: "Agente Financeiro",
        title: `${tx.amount_cents > 0 ? "Entrada" : "Saída"} de ${brl(Math.abs(tx.amount_cents))} sem correspondência`,
        detail: `Extrato de ${fmtDate(tx.date)}: "${tx.description}". Não encontrei título com esse valor.`,
        evidence,
        proposal:
          tx.amount_cents < 0
            ? {
                action: "classificar_transacao",
                input: { transacao_id: tx.id, categoria: "Outras despesas" },
                label: "Lançar como outras despesas",
              }
            : undefined,
        alternatives: [{ action: "ignorar_transacao", input: { transacao_id: tx.id }, label: "Ignorar" }],
      });
    }
  }
  return res;
}

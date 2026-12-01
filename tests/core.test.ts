import { describe, expect, it } from "vitest";
import { createMemoryDb } from "../lib/db";
import { fmtDate, today } from "../lib/core/dates";
import { balance, postEntry, reverseEntry, trialBalance } from "../lib/core/ledger";
import { invoiceOrder, cancelInvoicing, planInvoice } from "../lib/core/sales";
import { listTitles, getOrder, listBankTxns } from "../lib/core/repo";
import { settleTitle, unsettleTitle, createPayable, classifyTxn, ignoreTxn, reconcileTxn } from "../lib/core/finance";
import { importStatement } from "../lib/core/bank";
import { sampleOfx } from "../lib/core/samples";

const sumTrial = (db: ReturnType<typeof createMemoryDb>) =>
  trialBalance(db).reduce((s, a) => s + (a.nature === "D" ? a.balance : -a.balance), 0);

describe("razão", () => {
  it("recusa lançamento desbalanceado", () => {
    const db = createMemoryDb();
    expect(() =>
      postEntry(db, { date: today(), memo: "x", lines: [{ account: "banco", debit: 100 }, { account: "capital", credit: 99 }] }),
    ).toThrow(/desbalanceado/);
  });
  it("recusa valores não inteiros", () => {
    const db = createMemoryDb();
    expect(() =>
      postEntry(db, { date: today(), memo: "x", lines: [{ account: "banco", debit: 10.5 }, { account: "capital", credit: 10.5 }] }),
    ).toThrow(/centavos/);
  });
  it("lançamentos são imutáveis e estorno zera o efeito", () => {
    const db = createMemoryDb();
    const before = balance(db, "banco");
    const id = postEntry(db, { date: today(), memo: "teste", lines: [{ account: "banco", debit: 5000 }, { account: "capital", credit: 5000 }] });
    expect(balance(db, "banco")).toBe(before + 5000);
    expect(() => db.prepare("UPDATE journal_lines SET debit_cents = 1 WHERE entry_id = ?").run(id)).toThrow(/imutáveis/);
    reverseEntry(db, id, today());
    expect(balance(db, "banco")).toBe(before);
    expect(() => reverseEntry(db, id, today())).toThrow(/já foi estornado/);
  });
  it("balancete fecha em zero após o seed", () => {
    expect(sumTrial(createMemoryDb())).toBe(0);
  });
});

describe("vendas e fiscal", () => {
  it("pedido misto gera NF-e e NFS-e e títulos a receber", () => {
    const db = createMemoryDb();
    const plan = planInvoice(db, 1042, today());
    expect(plan.docs.map((d) => d.kind)).toEqual(["NF-e", "NFS-e"]);
    const docs = invoiceOrder(db, 1042, today());
    expect(docs).toHaveLength(2);
    expect(getOrder(db, 1042).status).toBe("faturado");
    expect(() => invoiceOrder(db, 1042, today())).toThrow(/já foi faturado/);
    expect(sumTrial(db)).toBe(0);
  });
  it("cancelar faturamento estorna e reabre o pedido", () => {
    const db = createMemoryDb();
    const clientesBefore = balance(db, "clientes");
    invoiceOrder(db, 1042, today());
    cancelInvoicing(db, 1042, today());
    expect(balance(db, "clientes")).toBe(clientesBefore);
    expect(getOrder(db, 1042).status).toBe("aberto");
  });
  it("não cancela nota já recebida", () => {
    const db = createMemoryDb();
    const [doc] = invoiceOrder(db, 1043, today());
    const t = listTitles(db, { type: "receber" }).find((x) => x.origin_id === doc.id)!;
    settleTitle(db, t.id, today());
    expect(() => cancelInvoicing(db, 1043, today())).toThrow(/já foi recebida/);
    unsettleTitle(db, t.id, today());
    cancelInvoicing(db, 1043, today());
  });
});

describe("financeiro", () => {
  it("recusa conta a pagar duplicada", () => {
    const db = createMemoryDb();
    const p = { supplier: "Clima Frio", description: "OS", category: "Outras despesas", issueDate: today(), dueDate: today(), amountCents: 100, document: "X1" };
    createPayable(db, p);
    expect(() => createPayable(db, p)).toThrow(/Já existe/);
  });
  it("importação do extrato concilia o óbvio e manda o ambíguo para a inbox", () => {
    const db = createMemoryDb();
    const bancoBefore = balance(db, "banco");
    const r = importStatement(db, sampleOfx(db, today()), "teste");
    expect(r.imported).toBeGreaterThanOrEqual(6);
    expect(r.autoMatched.length).toBeGreaterThanOrEqual(3);
    expect(r.toReview).toBeGreaterThanOrEqual(2);
    expect(balance(db, "banco")).not.toBe(bancoBefore);
    expect(sumTrial(db)).toBe(0);
    const again = importStatement(db, sampleOfx(db, today()), "teste2");
    expect(again.imported).toBe(0);
  });
  it("tratar de novo uma transação diz qual é, como foi tratada e como desfazer", () => {
    const db = createMemoryDb();
    importStatement(db, sampleOfx(db, today()), "teste");
    const tarifa = listBankTxns(db).find((t) => t.description === "TARIFA PACOTE SERVICOS PJ")!;
    const conciliada = listBankTxns(db, "conciliado")[0];
    const titulo = listTitles(db, { status: "aberto" })[0];
    const quando = fmtDate(tarifa.date);

    ignoreTxn(db, tarifa.id);
    const ignorada = new RegExp(`A transação "TARIFA PACOTE SERVICOS PJ" de R\\$\\s89,90 em ${quando} já foi ignorada\\. Para tratar de novo, desfaça em Atividade\\.`);
    expect(() => ignoreTxn(db, tarifa.id)).toThrow(ignorada);
    expect(() => classifyTxn(db, tarifa.id, "Tarifas bancárias")).toThrow(ignorada);
    expect(() => reconcileTxn(db, tarifa.id, titulo.id)).toThrow(ignorada);

    expect(() => reconcileTxn(db, conciliada.id, titulo.id)).toThrow(/já foi conciliada\. Para tratar de novo, desfaça em Atividade\./);
    expect(() => ignoreTxn(db, conciliada.id)).toThrow(new RegExp(`"${conciliada.description}" de R\\$\\s[\\d.]+,\\d{2} em ${fmtDate(conciliada.date)} já foi conciliada`));
    expect(listBankTxns(db).find((t) => t.id === tarifa.id)!.status).toBe("ignorado");
    expect(sumTrial(db)).toBe(0);
  });
});

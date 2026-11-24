import type { DB } from "../db";
import { addDays } from "./dates";
import { company, listTitles } from "./repo";
import { sampleNfeXml } from "./nfe";

/** Gera um extrato OFX de exemplo coerente com os dados atuais (datas relativas a hoje). */
export function sampleOfx(db: DB, today: string): string {
  const open = listTitles(db, { status: "aberto" });
  const find = (pred: (t: (typeof open)[number]) => boolean) => open.find(pred);
  const lines: { date: string; amount: number; memo: string; id: string }[] = [];
  const mercado = find((t) => t.type === "receber" && t.party_name.startsWith("Mercado") && t.due_date === today);
  if (mercado) lines.push({ date: today, amount: mercado.amount_cents, memo: "PIX RECEBIDO MERCADO BOM PRECO LTDA", id: "A1" });
  const escola = find((t) => t.type === "receber" && t.party_name.startsWith("Escola") && t.due_date === today);
  if (escola) lines.push({ date: today, amount: escola.amount_cents, memo: "TED RECEBIDA ESCOLA APRENDER MAIS", id: "A2" });
  const sup = find((t) => t.type === "receber" && t.amount_cents === 89000);
  if (sup) lines.push({ date: today, amount: 89000, memo: "PIX RECEBIDO - SEM IDENTIFICACAO", id: "A3" });
  const enel = find((t) => t.type === "pagar" && t.party_name.startsWith("Enel"));
  if (enel) lines.push({ date: addDays(today, -1), amount: -enel.amount_cents, memo: "PAGTO CONCESSIONARIA ENEL SP", id: "A4" });
  const vivo = find((t) => t.type === "pagar" && t.party_name.includes("Vivo"));
  if (vivo) lines.push({ date: today, amount: -vivo.amount_cents, memo: "DEB AUTOMATICO VIVO EMPRESAS", id: "A5" });
  lines.push({ date: addDays(today, -1), amount: -8990, memo: "TARIFA PACOTE SERVICOS PJ", id: "A6" });
  lines.push({ date: today, amount: 15000, memo: "PIX RECEBIDO JOAO P SILVA", id: "A7" });

  const c = company(db);
  const dt = (d: string) => d.replace(/-/g, "") + "120000[-3:BRT]";
  const trn = lines
    .map(
      (l) => `<STMTTRN>
<TRNTYPE>${l.amount > 0 ? "CREDIT" : "DEBIT"}
<DTPOSTED>${dt(l.date)}
<TRNAMT>${(l.amount / 100).toFixed(2)}
<FITID>${today.replace(/-/g, "")}${l.id}
<MEMO>${l.memo}
</STMTTRN>`,
    )
    .join("\n");
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII
CHARSET:1252

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>0341<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>${dt(addDays(today, -1))}
<DTEND>${dt(today)}
${trn}
</BANKTRANLIST>
<!-- ${c.trade_name} -->
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;
}

export function sampleNfe(db: DB, today: string): string {
  return sampleNfeXml(today, company(db).cnpj, "cfop");
}

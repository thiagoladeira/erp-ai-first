import type { DB } from "../db";
import { addDays } from "./dates";
import { brl, toCents } from "./money";
import { BusinessError, listParties } from "./repo";

export interface ParsedNfe {
  numero: string;
  serie: string;
  emissao: string;
  emitente: { cnpj: string; nome: string; uf: string };
  destinatario: { cnpj: string; nome: string };
  itens: { descricao: string; ncm: string; cfop: string; qtd: number; valorCents: number }[];
  totalCents: number;
  duplicatas: { numero: string; vencimento: string; valorCents: number }[];
  chave: string;
}

const pick = (xml: string, path: string[]): string => {
  let scope = xml;
  for (const p of path) {
    const m = scope.match(new RegExp(`<${p}(?:\\s[^>]*)?>([\\s\\S]*?)</${p}>`, "i"));
    if (!m) return "";
    scope = m[1];
  }
  return scope.trim();
};

const all = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi"))].map((m) => m[1]);

export function parseNfeXml(xml: string): ParsedNfe {
  if (!/<infNFe/i.test(xml)) throw new BusinessError("Arquivo não parece um XML de NF-e (sem <infNFe>)");
  const emit = pick(xml, ["emit"]);
  const dest = pick(xml, ["dest"]);
  const itens = all(xml, "det").map((d) => ({
    descricao: pick(d, ["xProd"]),
    ncm: pick(d, ["NCM"]),
    cfop: pick(d, ["CFOP"]),
    qtd: Number(pick(d, ["qCom"]) || 0),
    valorCents: toCents(Number(pick(d, ["vProd"]) || 0)),
  }));
  const totalCents = toCents(Number(pick(xml, ["total", "ICMSTot", "vNF"]) || 0));
  const emissao = pick(xml, ["ide", "dhEmi"]).slice(0, 10);
  let duplicatas = all(xml, "dup").map((d) => ({
    numero: pick(d, ["nDup"]),
    vencimento: pick(d, ["dVenc"]),
    valorCents: toCents(Number(pick(d, ["vDup"]) || 0)),
  }));
  if (!duplicatas.length && totalCents > 0)
    duplicatas = [{ numero: "001", vencimento: addDays(emissao, 30), valorCents: totalCents }];
  const chave = (xml.match(/Id="NFe(\d{44})"/i) || [])[1] ?? "";
  return {
    numero: pick(xml, ["ide", "nNF"]),
    serie: pick(xml, ["ide", "serie"]),
    emissao,
    emitente: { cnpj: pick(emit, ["CNPJ"]), nome: pick(emit, ["xNome"]), uf: pick(emit, ["enderEmit", "UF"]) },
    destinatario: { cnpj: pick(dest, ["CNPJ"]), nome: pick(dest, ["xNome"]) },
    itens,
    totalCents,
    duplicatas,
    chave,
  };
}

/** Confere a nota contra o cadastro e regras simples; devolve alertas para o humano. */
export function checkNfe(db: DB, nfe: ParsedNfe, companyCnpj: string) {
  const warnings: string[] = [];
  const supplier = listParties(db, "fornecedor").find(
    (p) => p.doc.replace(/\D/g, "") === nfe.emitente.cnpj.replace(/\D/g, ""),
  );
  if (!supplier) warnings.push(`Fornecedor ${nfe.emitente.nome} (${nfe.emitente.cnpj}) não está cadastrado; será criado.`);
  if (nfe.destinatario.cnpj.replace(/\D/g, "") !== companyCnpj.replace(/\D/g, ""))
    warnings.push("O destinatário da nota NÃO é a sua empresa. Verifique antes de lançar.");
  const sumDup = nfe.duplicatas.reduce((s, d) => s + d.valorCents, 0);
  if (sumDup !== nfe.totalCents)
    warnings.push(`Soma das parcelas (${brl(sumDup)}) difere do total da nota (${brl(nfe.totalCents)}).`);
  const interstate = nfe.emitente.uf && nfe.emitente.uf !== "SP";
  for (const i of nfe.itens) {
    if (interstate && i.cfop.startsWith("5"))
      warnings.push(`Item "${i.descricao}": CFOP ${i.cfop} é de operação interna, mas o emitente é de ${nfe.emitente.uf} (esperado 6xxx).`);
  }
  const dup = db
    .prepare("SELECT id FROM titles WHERE type='pagar' AND document LIKE ? AND status != 'cancelado'")
    .get(`NF ${nfe.numero}/%`);
  if (dup) warnings.push(`A NF ${nfe.numero} já foi lançada antes.`);
  return { supplier, warnings, blocking: !!dup };
}

/** XML de exemplo (compra de mercadorias) para a demonstração. */
export function sampleNfeXml(today: string, companyCnpj: string, variant: "ok" | "cfop" = "cfop"): string {
  const venc1 = addDays(today, 28);
  const venc2 = addDays(today, 56);
  const uf = variant === "cfop" ? "MG" : "SP";
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
<NFe><infNFe Id="NFe31${today.slice(2, 4)}${today.slice(5, 7)}12345678000195550010000487211000487210" versao="4.00">
<ide><cUF>31</cUF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>48721</nNF><dhEmi>${today}T09:14:00-03:00</dhEmi><tpNF>1</tpNF></ide>
<emit><CNPJ>12345678000195</CNPJ><xNome>TechParts Distribuidora de Informática Ltda</xNome><enderEmit><xMun>Belo Horizonte</xMun><UF>${uf}</UF></enderEmit></emit>
<dest><CNPJ>${companyCnpj.replace(/\D/g, "")}</CNPJ><xNome>Nexo Tecnologia e Comércio Ltda</xNome></dest>
<det nItem="1"><prod><cProd>RT-AX3000</cProd><xProd>Roteador Wi-Fi 6 AX3000</xProd><NCM>85176277</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>20.0000</qCom><vUnCom>389.00</vUnCom><vProd>7780.00</vProd></prod></det>
<det nItem="2"><prod><cProd>SW-24G</cProd><xProd>Switch Gerenciável 24 portas</xProd><NCM>85176239</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>4.0000</qCom><vUnCom>1215.00</vUnCom><vProd>4860.00</vProd></prod></det>
<total><ICMSTot><vProd>12640.00</vProd><vNF>12640.00</vNF></ICMSTot></total>
<cobr><fat><nFat>48721</nFat><vLiq>12640.00</vLiq></fat>
<dup><nDup>001</nDup><dVenc>${venc1}</dVenc><vDup>6320.00</vDup></dup>
<dup><nDup>002</nDup><dVenc>${venc2}</dVenc><vDup>6320.00</vDup></dup></cobr>
</infNFe></NFe></nfeProc>`;
}

/**
 * Modo roteirizado: sem chave de API, reconhece as frases da demonstração por padrão de texto
 * e chama AS MESMAS ações do catálogo que o Claude chamaria. Nada aqui contorna as regras.
 */
import { getDb } from "../db";
import { addDays, diffDays, fmtDate, today, weekRange } from "../core/dates";
import { brl, toCents } from "../core/money";
import { getQuote, listOrders, listParties, listProducts, listQuotes, listTitles, quoteSituation, type Party } from "../core/repo";
import { handleToolCall } from "./copilot";
import type { CopilotEvent, CopilotRequest } from "./types";

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const STOP = new Set(["ltda", "comercio", "servicos", "associados", "brasil", "distribuidora", "sao", "paulo"]);

function partiesIn(text: string, kind?: Party["kind"]): Party[] {
  const t = norm(text);
  return listParties(getDb(), kind).filter((p) =>
    norm(p.name)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3 && !STOP.has(w))
      .some((w) => new RegExp(`\\b${w}`).test(t)),
  );
}

const PRODUCT_WORDS: [RegExp, string][] = [
  [/notebook|note\b|laptop/, "NB-PRO14"],
  [/monitor/, "MON-24"],
  [/roteador|wi-?fi/, "RT-AX3000"],
  [/switch/, "SW-24G"],
  [/teclado|mouse|kit/, "KIT-TM"],
  [/suporte/, "SUP-MENSAL"],
  [/instala/, "INST-REDE"],
  [/hora/, "HORA-TEC"],
  [/consultoria/, "CONS-TI"],
];

/** Itens citados na frase: "3 monitores", "10h de consultoria", "instalação". */
function itemsFrom(q: string): { produto: string; quantidade: number }[] {
  const items: { produto: string; quantidade: number }[] = [];
  for (const [re, sku] of PRODUCT_WORDS) {
    const m = q.match(new RegExp(`(\\d+)\\s*(?:x\\s*)?(?:un\\w*\\s+(?:de\\s+)?|h\\w*\\s+(?:de\\s+)?)?[a-z\\s-]{0,20}?${re.source}`));
    if (m || re.test(q)) items.push({ produto: sku, quantidade: m ? Number(m[1]) : 1 });
  }
  return items;
}

/** "R$ 1.299", "1299,90", "1.299,90" → centavos (ponto como milhar quando não há vírgula). */
function moneyIn(raw: string): number | null {
  const m = raw.match(/r?\$?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:reais)?\s*$/i);
  if (!m) return null;
  return toCents(m[1].includes(",") ? m[1] : m[1].replace(/\./g, ""));
}

const DOC_RE = /\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/;
const EMAIL_RE = /[^\s@,;:]+@[^\s@,;:]+\.[^\s@,;:]+/;
const PHONE_RE = /\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/;

/** Último dia do mês: dia 1 do mês seguinte menos um dia. */
function endOfMonth(date: string): string {
  const firstNext = addDays(date.slice(0, 8) + "28", 4).slice(0, 8) + "01";
  return addDays(firstNext, -1);
}

function list(rows: string[], max = 5) {
  const shown = rows.slice(0, max).map((r) => `• ${r}`);
  if (rows.length > max) shown.push(`• … e mais ${rows.length - max}`);
  return shown.join("\n");
}

export function runScript(req: CopilotRequest): CopilotEvent[] {
  const events: CopilotEvent[] = [];
  const say = (text: string) => events.push({ type: "text", text });
  const call = (name: string, input: unknown) => handleToolCall(name, input, events);
  const db = getDb();
  const T = today();
  const last = [...req.messages].reverse().find((m) => m.role === "user" && !m.content.startsWith("[Sistema]"));
  const raw = last?.content ?? "";
  const q = norm(raw);
  const att = req.attachments?.[0];

  // Anexos
  if (att?.kind === "ofx" || (!att && /extrato|ofx|conciliar banco|concilia/.test(q))) {
    const r = call("importar_extrato", att ? { anexo_id: att.id } : { exemplo: true });
    say(r.isError ? r.content : `Preparei a importação do extrato${att ? ` "${att.name}"` : " de exemplo"}. Confira as transações no cartão: ao confirmar, eu concilio sozinho o que for inequívoco e mando o resto para a sua Inbox.`);
    return events;
  }
  if (att?.kind === "xml" || (!att && /\bxml\b|nota de compra|nf de compra|nfe de compra|nota do fornecedor/.test(q))) {
    const r = call("importar_nfe_compra", att ? { anexo_id: att.id } : { exemplo: true });
    say(r.isError ? r.content : "Li o XML da NF-e. Veja os itens, as parcelas e os alertas no cartão antes de lançar as contas a pagar.");
    return events;
  }

  // Cadastro de cliente/fornecedor
  if (/cadastr|(novo|nova|cria|criar|inclui|incluir) (o |a |um |uma )?(cliente|fornecedor)/.test(q) && /cliente|fornecedor/.test(q)) {
    const tipo = /fornecedor/.test(q) ? "fornecedor" : "cliente";
    const doc = raw.match(DOC_RE)?.[0];
    const email = raw.match(EMAIL_RE)?.[0];
    const rest = raw.replace(DOC_RE, "").replace(EMAIL_RE, "");
    const telefone = rest.match(PHONE_RE)?.[0];
    const cidade = raw.match(/cidade\s*:?\s*([^,.;]+)/i)?.[1]?.trim();
    const nome = raw
      .match(/(?:cliente|fornecedor)\s*:?\s+(.+?)(?=\s*,|\s+(?:cnpj|cpf|com|e-?mail|tel|telefone|cidade|doc)\b|\s*\d{2}\.?\d{3}|$)/i)?.[1]
      ?.trim();
    if (!nome) {
      say(`Qual o nome do ${tipo}? Exemplo: "cadastra o ${tipo} Farmácia Vida Ltda, CNPJ 11.222.333/0001-81, e-mail contato@farmaciavida.com.br".`);
      return events;
    }
    if (!doc) {
      say(`Qual o CNPJ ou CPF de ${nome}? Eu valido o dígito verificador antes de cadastrar.`);
      return events;
    }
    const r = call("criar_cadastro", { tipo, nome, documento: doc, email, telefone, cidade });
    say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : `Conferi o ${doc.replace(/\D/g, "").length === 14 ? "CNPJ" : "CPF"} e preparei o cadastro de ${nome}. Confirme no cartão.`);
    return events;
  }

  // Preço de produto
  if (/(muda|mude|altera|altere|atualiza|reajusta|coloca|corrige).{0,40}preco|preco.{0,40}(para|pra)\s*r?\$?\s*\d/.test(q)) {
    const sku = PRODUCT_WORDS.find(([re]) => re.test(q))?.[1];
    const cents = moneyIn(raw);
    if (!sku) {
      say(`De qual item? Catálogo: ${listProducts(db).map((p) => p.name).join(", ")}.`);
      return events;
    }
    if (cents === null) {
      say("Qual o novo preço? Exemplo: \"muda o preço do monitor para R$ 949,90\".");
      return events;
    }
    const r = call("editar_produto", { produto: sku, preco_centavos: cents });
    say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : "Preparei o reajuste. Pedidos e orçamentos já feitos mantêm o preço antigo; confirme no cartão.");
    return events;
  }

  // Dados de contato de cliente/fornecedor
  if (/(muda|altera|atualiza|troca|corrige).{0,25}(e-?mail|telefone|whats|celular|cidade)/.test(q)) {
    const ps = partiesIn(raw);
    if (ps.length !== 1) {
      say(ps.length ? `De quem? Encontrei: ${ps.map((p) => p.name).join(", ")}.` : "De qual cliente ou fornecedor?");
      return events;
    }
    const email = raw.match(EMAIL_RE)?.[0];
    const telefone = raw.match(PHONE_RE)?.[0];
    const cidade = raw.match(/cidade\s+(?:para|pra)\s+([^,.;]+)/i)?.[1]?.trim();
    if (!email && !telefone && !cidade) {
      say(`Qual o novo dado de ${ps[0].name}?`);
      return events;
    }
    const r = call("editar_cadastro", { cadastro: String(ps[0].id), email, telefone, cidade });
    say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : `Preparei a alteração no cadastro de ${ps[0].name}. Confira o antes e depois no cartão.`);
    return events;
  }

  // Orçamentos
  const quoteNum = q.match(/\b(3\d{2})\b/)?.[1];
  if (quoteNum && (/orcamento/.test(q) || /convert|aprov/.test(q))) {
    const n = Number(quoteNum);
    if (/aprov|convert|vira|virar|fech|aceit/.test(q)) {
      const r = call("aprovar_orcamento", { orcamento: n });
      say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : `O orçamento ${n} vira pedido com os mesmos preços. Confirme no cartão; depois é só faturar.`);
      return events;
    }
    if (/recus|perd|rejeit|cancel|desist/.test(q)) {
      const motivo = raw.match(/(?:motivo|porque|pois)\s*:?\s*(.+)$/i)?.[1]?.trim();
      const r = call("recusar_orcamento", { orcamento: n, motivo });
      say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : `Confirme no cartão para marcar o orçamento ${n} como recusado.`);
      return events;
    }
    if (/envi|reenvi|manda|mande/.test(q)) {
      const canal = /e-?mail/.test(q) ? "email" : "whatsapp";
      const r = call("enviar_orcamento", { orcamento: n, canal });
      say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : `Escrevi a mensagem do orçamento ${n}. Revise e confirme o envio (simulado).`);
      return events;
    }
    try {
      const o = getQuote(db, n);
      say(`Orçamento ${n}: ${o.party_name}, ${brl(o.total_cents)}, ${quoteSituation(o, T)} (validade ${fmtDate(o.valid_until)}).\nPosso "aprovar", "enviar" ou "recusar".`);
    } catch {
      say(`Não encontrei o orçamento ${n}.`);
    }
    return events;
  }
  if (/orcamento/.test(q) && (/\b(novo|nova|cria|criar|faz|fazer|monta|montar|prepara|gera)\b/.test(q) || /orcamento (para|pra)\b/.test(q))) {
    const ps = partiesIn(raw, "cliente");
    if (ps.length !== 1) {
      say(ps.length ? `Para qual cliente? ${ps.map((p) => p.name).join(", ")}.` : "Para qual cliente é o orçamento?");
      return events;
    }
    const items = itemsFrom(q);
    if (!items.length) {
      say(`O que vai no orçamento? Catálogo: ${listProducts(db).map((p) => p.name).join(", ")}.`);
      return events;
    }
    const validade = Number(q.match(/validade (?:de )?(\d{1,2}) dias/)?.[1] ?? 15);
    call("criar_orcamento", { cliente: String(ps[0].id), itens: items, validade_dias: validade });
    say(`Montei o orçamento para ${ps[0].name}, válido por ${validade} dias. Confira no cartão; depois posso enviar por WhatsApp.`);
    return events;
  }

  if (/orcamento/.test(q)) {
    call("listar_orcamentos", {});
    const qs = listQuotes(db).filter((x) => x.status === "aberto");
    say(
      qs.length
        ? `Orçamentos em aberto:\n${list(qs.map((x) => `${x.number} · ${x.party_name}: ${brl(x.total_cents)}${quoteSituation(x, T) === "vencido" ? ` (vencido em ${fmtDate(x.valid_until)})` : ` (válido até ${fmtDate(x.valid_until)})`}`))}\n\nDiga "aprova o orçamento ${qs[0].number}" quando o cliente aceitar.`
        : "Não há orçamentos em aberto.",
    );
    return events;
  }
  // Faturar / emitir nota
  const orderNum = q.match(/\b(10\d{2})\b/)?.[1];
  if (/emit|fatur|nota fiscal|\bnf\b|nfs?-?e/.test(q) && orderNum) {
    const r = call("emitir_nota", { pedido: Number(orderNum) });
    say(r.isError ? `Não consegui preparar: ${r.content.replace(/^.*?: /, "")}` : `Pronto para faturar o pedido ${orderNum}. Confira os itens e os impostos no cartão e confirme a emissão (simulada).`);
    return events;
  }
  if (/fatur|emit/.test(q) && /pronto|pendente|abert/.test(q)) {
    const open = listOrders(db, "aberto");
    say(open.length ? `Pedidos em aberto:\n${list(open.map((o) => `Pedido ${o.number}: ${o.party_name}, ${brl(o.total_cents)}`))}\n\nDiga "fatura o pedido ${open[open.length - 1].number}" para eu preparar.` : "Não há pedidos em aberto.");
    return events;
  }

  // Cobrança
  if (/cobr/.test(q) && !/quem|quais|lista/.test(q)) {
    const ps = partiesIn(raw, "cliente");
    const overdue = listTitles(db, { type: "receber", overdueAt: T });
    const target = ps.length === 1 ? overdue.find((t) => t.party_id === ps[0].id) ?? listTitles(db, { type: "receber", status: "aberto", partyId: ps[0].id })[0] : undefined;
    if (ps.length > 1) {
      say(`Encontrei mais de um cliente: ${ps.map((p) => p.name).join(", ")}. Qual deles?`);
      return events;
    }
    if (!target) {
      say(ps.length ? `${ps[0].name} não tem títulos em aberto.` : `Quem devo cobrar? Clientes em atraso: ${overdue.map((t) => t.party_name).join(", ") || "nenhum"}.`);
      return events;
    }
    const canal = /e-?mail/.test(q) ? "email" : "whatsapp";
    call("enviar_cobranca", { titulo_id: target.id, canal });
    say(`Escrevi a cobrança de ${brl(target.amount_cents)} para ${target.party_name} por ${canal === "email" ? "e-mail" : "WhatsApp"}, com Pix copia e cola. Revise a mensagem e confirme o envio (simulado).`);
    return events;
  }

  // Atrasados
  if (/atras|vencid|inadimpl|devendo|quem (nao|não) pagou/.test(q)) {
    call("listar_contas", { tipo: "receber", situacao: "vencido" });
    const ts = listTitles(db, { type: "receber", overdueAt: T });
    const total = ts.reduce((s, t) => s + t.amount_cents, 0);
    say(
      ts.length
        ? `Você tem ${ts.length} recebíveis vencidos, somando ${brl(total)}:\n${list(ts.map((t) => `${t.party_name}: ${brl(t.amount_cents)}, ${diffDays(T, t.due_date)} dias de atraso`))}\n\nQuer que eu cobre? Por exemplo: "cobra o ${ts[0].party_name.split(" ")[0]}".`
        : "Nenhum recebível vencido. 🎉",
    );
    return events;
  }

  // Baixa manual
  if (/recebi|pagou|pagamento d[oa]|baixa/.test(q)) {
    const ps = partiesIn(raw);
    if (ps.length === 1) {
      const t = listTitles(db, { status: "aberto", partyId: ps[0].id })[0];
      if (t) {
        call("baixar_titulo", { titulo_id: t.id });
        say(`Encontrei o título de ${brl(t.amount_cents)} de ${t.party_name} (venc. ${fmtDate(t.due_date)}). Confirme a baixa no cartão.`);
        return events;
      }
      say(`${ps[0].name} não tem títulos em aberto.`);
      return events;
    }
    if (ps.length > 1) {
      say(`De quem? Encontrei: ${ps.map((p) => p.name).join(", ")}.`);
      return events;
    }
  }

  // Novo pedido
  if (/(novo|cria|criar|abre|abrir|lanca|lança|faz|fazer).{0,12}pedido|pedido (para|pra)/.test(q)) {
    const ps = partiesIn(raw, "cliente");
    if (ps.length !== 1) {
      say(ps.length ? `Para qual cliente? ${ps.map((p) => p.name).join(", ")}.` : "Para qual cliente é o pedido?");
      return events;
    }
    const items = itemsFrom(q);
    if (!items.length) {
      say(`O que vai no pedido? Catálogo: ${listProducts(db).map((p) => p.name).join(", ")}.`);
      return events;
    }
    call("criar_pedido", { cliente: String(ps[0].id), itens: items });
    say(`Montei o pedido para ${ps[0].name}. Confira itens e preços no cartão.`);
    return events;
  }

  // Contas a receber / pagar
  const tipo = /pagar|pago eu|devo|despesa|boleto/.test(q) ? "pagar" : /receber|entrar|entra|recebo|faturar/.test(q) ? "receber" : null;
  if (tipo) {
    const week = weekRange(T);
    const range = /hoje/.test(q)
      ? { de: T, ate: T, label: "hoje" }
      : /amanh/.test(q)
        ? { de: addDays(T, 1), ate: addDays(T, 1), label: "amanhã" }
        : /mes|mês/.test(q)
          ? { de: T, ate: endOfMonth(T), label: "até o fim do mês" }
          : { de: T, ate: week.to, label: "nesta semana" };
    call("listar_contas", { tipo, situacao: "aberto", de: range.de, ate: range.ate });
    const ts = listTitles(db, { type: tipo, status: "aberto", from: range.de, to: range.ate });
    const total = ts.reduce((s, t) => s + t.amount_cents, 0);
    const overdue = listTitles(db, { type: tipo, overdueAt: T });
    say(
      `${tipo === "receber" ? "A receber" : "A pagar"} ${range.label}: ${brl(total)} em ${ts.length} título${ts.length === 1 ? "" : "s"}.` +
        (ts.length ? `\n${list(ts.map((t) => `${fmtDate(t.due_date)} · ${t.party_name}: ${brl(t.amount_cents)}`))}` : "") +
        (overdue.length && tipo === "receber"
          ? `\n\nAlém disso, há ${brl(overdue.reduce((s, t) => s + t.amount_cents, 0))} vencidos (não incluídos).`
          : ""),
    );
    return events;
  }

  // Caixa / projeção
  if (/proje|vai faltar|aperto|fluxo/.test(q)) {
    call("projecao_caixa", { dias: 21 });
    say("Projetei o caixa dos próximos 21 dias com base nos títulos em aberto. O gráfico na tela Hoje mostra o mesmo cálculo.");
    return events;
  }
  if (/caixa|saldo|banco|dinheiro/.test(q)) {
    call("explicar_indicador", { indicador: "caixa" });
    const data = JSON.parse(call("resumo_do_dia", {}).content) as Record<string, string>;
    say(`Seu saldo em caixa é ${data.caixa}. Hoje entram ${data.receber_hoje} e saem ${data.pagar_hoje}. O menor saldo projetado para as próximas 3 semanas é ${data.menor_saldo_projetado_21_dias}.`);
    return events;
  }
  if (/dre|resultado|lucro|margem/.test(q)) {
    const r = call("relatorio_dre", {});
    const d = JSON.parse(r.content) as Record<string, string>;
    say(`Resultado do mês até hoje: ${d.resultado}.\n• Receita bruta: ${d.receitaBruta}\n• Impostos (Simples): ${d.deducoes}\n• Compras: ${d.compras}\n• Despesas: ${d.despesas}`);
    return events;
  }
  if (/pendenc|inbox|precisa de mim|o que (eu )?tenho que/.test(q)) {
    const r = call("listar_pendencias", {});
    const items = JSON.parse(r.content) as { titulo: string; agente: string }[];
    say(items.length ? `Você tem ${items.length} pendências:\n${list(items.map((i) => `${i.titulo} (${i.agente})`))}` : "Nenhuma pendência. Tudo em dia!");
    return events;
  }
  if (/resumo|como (estamos|esta|está)|bom dia|boa tarde|ola|olá|oi\b/.test(q)) {
    const r = call("resumo_do_dia", {});
    const d = JSON.parse(r.content) as Record<string, string | number>;
    say(`Bom dia! Resumo de hoje:\n• Caixa: ${d.caixa}\n• A receber hoje: ${d.receber_hoje}\n• A pagar hoje: ${d.pagar_hoje}\n• Vencidos: ${d.recebiveis_vencidos}\n• ${d.pendencias_inbox} pendências na Inbox aguardando você`);
    return events;
  }

  say(
    `Estou no modo demonstração (sem IA conectada), então entendo frases como:\n${list(
      [
        "quanto tenho a receber esta semana?",
        "quem está atrasado?",
        "cobra o Restaurante",
        "fatura o pedido 1042",
        "novo pedido para a Academia de 3 monitores",
        "orçamento para a Padaria de 2 notebooks",
        "aprova o orçamento 301",
        "cadastra o cliente Farmácia Vida, CNPJ 11.222.333/0001-81",
        "muda o preço do monitor para R$ 949,90",
        "importa o extrato do banco",
        "lança a nota de compra (XML)",
        "como está meu caixa?",
        "qual o resultado do mês?",
      ],
      13,
    )}\n\nCom a chave da API do Claude configurada, entendo qualquer pedido.`,
  );
  return events;
}

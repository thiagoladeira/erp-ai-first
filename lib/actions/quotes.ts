import { z } from "zod";
import { diffDays, fmtDate } from "../core/dates";
import { brl } from "../core/money";
import {
  approveQuote,
  buildQuoteDraft,
  createQuote,
  markQuoteSent,
  quoteMessage,
  refuseQuote,
  reopenQuote,
  undoApproval,
} from "../core/quotes";
import { getQuote, listQuotes, nextSeqPeek, quoteSituation, resolveParty } from "../core/repo";
import { defineAction } from "./types";

const itens = z
  .array(
    z.object({
      produto: z.string().describe("SKU ou nome"),
      quantidade: z.number().int().positive(),
      preco_unitario_centavos: z.number().int().nonnegative().optional(),
    }),
  )
  .min(1);

const SITUACAO_LABEL = { aberto: "em aberto", vencido: "vencido", aprovado: "aprovado", recusado: "recusado" } as const;

export const listarOrcamentos = defineAction({
  name: "listar_orcamentos",
  title: "Listar orçamentos",
  description: "Lista orçamentos de venda. 'vencido' = em aberto com validade passada.",
  risk: "leitura",
  input: z.object({
    situacao: z.enum(["aberto", "vencido", "aprovado", "recusado"]).optional(),
    cliente: z.string().optional(),
  }),
  run: (ctx, i) => {
    const party = i.cliente ? resolveParty(ctx.db, i.cliente, "cliente") : undefined;
    const qs = listQuotes(ctx.db)
      .filter((q) => !i.situacao || quoteSituation(q, ctx.today) === i.situacao)
      .filter((q) => !party || q.party_id === party.id);
    return {
      summary: `${qs.length} orçamentos`,
      data: qs.slice(0, 30).map((q) => ({
        orcamento: q.number,
        cliente: q.party_name,
        data: q.date,
        validade: q.valid_until,
        situacao: SITUACAO_LABEL[quoteSituation(q, ctx.today)],
        total: brl(q.total_cents),
        pedido_gerado: q.order_number,
      })),
      link: "/vendas?aba=orcamentos",
    };
  },
});

export const criarOrcamento = defineAction({
  name: "criar_orcamento",
  title: "Criar orçamento",
  description: "Cria um orçamento de venda (proposta ao cliente). Ao ser aprovado, vira pedido com os mesmos preços.",
  risk: "baixo",
  input: z.object({
    cliente: z.string().describe("nome ou id do cliente"),
    itens,
    validade_dias: z.number().int().min(1).max(90).default(15),
    prazo_dias: z.number().int().min(0).max(120).optional(),
    observacao: z.string().optional(),
  }),
  preview: (ctx, i) => {
    const d = buildQuoteDraft(ctx.db, {
      customer: i.cliente,
      items: i.itens.map((x) => ({ product: x.produto, qty: x.quantidade, unitCents: x.preco_unitario_centavos })),
      date: ctx.today,
      paymentDays: i.prazo_dias,
      validDays: i.validade_dias,
    });
    return {
      title: `Novo orçamento ${nextSeqPeek(ctx.db, "orcamento")}`,
      subtitle: `${d.customer.name} · ${d.customer.doc}`,
      items: d.items.map((x) => ({
        description: x.product.name,
        qty: `${x.qty} ${x.product.unit}`,
        unit: brl(x.unit_cents),
        total: brl(x.total_cents),
      })),
      totals: [{ label: "Total", value: brl(d.total), strong: true }],
      lines: [
        { label: "Validade", value: `${fmtDate(d.validUntil)} (${i.validade_dias} dias)` },
        { label: "Prazo de pagamento", value: `${d.paymentDays} dias` },
      ],
    };
  },
  run: (ctx, i) => {
    const n = createQuote(ctx.db, {
      customer: i.cliente,
      items: i.itens.map((x) => ({ product: x.produto, qty: x.quantidade, unitCents: x.preco_unitario_centavos })),
      date: ctx.today,
      paymentDays: i.prazo_dias,
      validDays: i.validade_dias,
      notes: i.observacao,
    });
    const q = getQuote(ctx.db, n);
    return {
      summary: `Orçamento ${n} criado para ${q.party_name} (${brl(q.total_cents)})`,
      data: { orcamento: n },
      link: `/vendas?aba=orcamentos&orcamento=${n}`,
      undo: { action: "recusar_orcamento", input: { orcamento: n, motivo: "Desfeito" } },
    };
  },
});

export const enviarOrcamento = defineAction({
  name: "enviar_orcamento",
  title: "Enviar orçamento",
  description: "Envia o orçamento ao cliente por WhatsApp ou e-mail (SIMULADO). Se estiver vencido, renova a validade por 15 dias.",
  risk: "baixo",
  input: z.object({ orcamento: z.number().int(), canal: z.enum(["whatsapp", "email"]).default("whatsapp") }),
  preview: (ctx, i) => {
    const m = quoteMessage(ctx.db, i.orcamento, i.canal, ctx.today);
    return {
      title: `Orçamento ${m.q.number} por ${i.canal === "whatsapp" ? "WhatsApp" : "e-mail"}`,
      subtitle: `${m.party.name} · ${m.to}`,
      message: m.body,
      totals: [{ label: "Total", value: brl(m.q.total_cents), strong: true }],
      warnings: m.expired ? [`Venceu em ${fmtDate(m.q.valid_until)}; a validade será renovada até ${fmtDate(m.validUntil)}.`] : undefined,
      simulated: true,
    };
  },
  run: (ctx, i) => {
    const m = quoteMessage(ctx.db, i.orcamento, i.canal, ctx.today);
    markQuoteSent(ctx.db, i.orcamento, m.validUntil);
    return {
      summary: `Orçamento ${m.q.number} enviado por ${i.canal === "whatsapp" ? "WhatsApp" : "e-mail"} para ${m.party.name} [simulado]`,
      link: `/vendas?aba=orcamentos&orcamento=${m.q.number}`,
    };
  },
});

export const aprovarOrcamento = defineAction({
  name: "aprovar_orcamento",
  title: "Aprovar orçamento",
  description: "Registra que o cliente aprovou o orçamento e gera o pedido de venda com os preços do orçamento.",
  risk: "baixo",
  input: z.object({ orcamento: z.number().int() }),
  preview: (ctx, i) => {
    const q = getQuote(ctx.db, i.orcamento);
    const title = `Aprovar orçamento ${q.number}`;
    if (q.status !== "aberto")
      return { title, blocking: `O orçamento está ${q.status}${q.order_number ? ` (virou o pedido ${q.order_number})` : ""}.` };
    const sit = quoteSituation(q, ctx.today);
    return {
      title,
      subtitle: `${q.party_name} · vira o pedido ${nextSeqPeek(ctx.db, "pedido")}`,
      items: q.items.map((x) => ({ description: x.name, qty: `${x.qty} ${x.unit}`, unit: brl(x.unit_cents), total: brl(x.total_cents) })),
      totals: [{ label: "Total do pedido", value: brl(q.total_cents), strong: true }],
      lines: [{ label: "Prazo de pagamento", value: `${q.payment_days} dias` }],
      warnings:
        sit === "vencido"
          ? [`Orçamento vencido há ${diffDays(ctx.today, q.valid_until)} dias. Confirme que o cliente aceitou os preços antigos.`]
          : undefined,
      notes: ["O pedido usa os preços do orçamento, mesmo que o catálogo tenha mudado."],
    };
  },
  run: (ctx, i) => {
    const n = approveQuote(ctx.db, i.orcamento, ctx.today);
    return {
      summary: `Orçamento ${i.orcamento} aprovado: virou o pedido ${n}`,
      data: { pedido: n },
      link: `/vendas?pedido=${n}`,
      undo: { action: "desfazer_aprovacao", input: { orcamento: i.orcamento } },
    };
  },
});

export const desfazerAprovacao = defineAction({
  name: "desfazer_aprovacao",
  title: "Desfazer aprovação de orçamento",
  description: "Cancela o pedido gerado (se ainda não faturado) e reabre o orçamento.",
  risk: "baixo",
  internal: true,
  input: z.object({ orcamento: z.number().int() }),
  run: (ctx, i) => {
    const n = undoApproval(ctx.db, i.orcamento);
    return { summary: `Aprovação do orçamento ${i.orcamento} desfeita; pedido ${n} cancelado`, link: "/vendas?aba=orcamentos" };
  },
});

export const recusarOrcamento = defineAction({
  name: "recusar_orcamento",
  title: "Recusar orçamento",
  description: "Marca o orçamento como recusado pelo cliente.",
  risk: "baixo",
  input: z.object({ orcamento: z.number().int(), motivo: z.string().optional() }),
  preview: (ctx, i) => {
    const q = getQuote(ctx.db, i.orcamento);
    return {
      title: `Recusar orçamento ${q.number}`,
      subtitle: q.party_name,
      totals: [{ label: "Total", value: brl(q.total_cents) }],
      lines: i.motivo ? [{ label: "Motivo", value: i.motivo }] : undefined,
      blocking: q.status !== "aberto" ? `O orçamento está ${q.status}.` : undefined,
    };
  },
  run: (ctx, i) => {
    refuseQuote(ctx.db, i.orcamento, i.motivo);
    return {
      summary: `Orçamento ${i.orcamento} recusado${i.motivo ? `: ${i.motivo}` : ""}`,
      link: "/vendas?aba=orcamentos",
      undo: { action: "reabrir_orcamento", input: { orcamento: i.orcamento } },
    };
  },
});

export const reabrirOrcamento = defineAction({
  name: "reabrir_orcamento",
  title: "Reabrir orçamento",
  description: "Volta um orçamento recusado para em aberto.",
  risk: "baixo",
  internal: true,
  input: z.object({ orcamento: z.number().int() }),
  run: (ctx, i) => {
    reopenQuote(ctx.db, i.orcamento);
    return { summary: `Orçamento ${i.orcamento} reaberto`, link: "/vendas?aba=orcamentos" };
  },
});

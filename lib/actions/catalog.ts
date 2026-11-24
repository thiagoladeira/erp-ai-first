import { z } from "zod";
import { candidatesFor, importStatement, parseOfx } from "../core/bank";
import { diffDays, fmtDate, nowIso } from "../core/dates";
import {
  cancelTitle,
  classifyTxn,
  createPayable,
  ignoreTxn,
  PAYABLE_CATEGORIES,
  reconcileTxn,
  settleTitle,
  unreconcile,
  unsettleTitle,
} from "../core/finance";
import { brl } from "../core/money";
import { checkNfe, parseNfeXml } from "../core/nfe";
import {
  BusinessError,
  company,
  findParties,
  getBankTxn,
  getOrder,
  getTitle,
  listBankTxns,
  listFiscalDocs,
  listInbox,
  listOrders,
  listProducts,
  listTitles,
  resolveParty,
} from "../core/repo";
import { cashForecast, dre, explain, summary, type Metric } from "../core/reports";
import { buildOrderDraft, cancelInvoicing, cancelOrder, createOrder, invoiceOrder, planInvoice } from "../core/sales";
import { sampleNfe, sampleOfx } from "../core/samples";
import { aprovarOrcamento, criarOrcamento, desfazerAprovacao, enviarOrcamento, listarOrcamentos, reabrirOrcamento, recusarOrcamento } from "./quotes";
import { criarCadastro, criarProduto, editarCadastro, editarProduto, excluirCadastro, excluirProduto } from "./registry";
import { defineAction, type ActionDef, type Ctx, type Preview } from "./types";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD");
const categorias = Object.keys(PAYABLE_CATEGORIES) as [string, ...string[]];

function attachment(ctx: Ctx, id: string): { name: string; content: string } {
  const a = ctx.db.prepare("SELECT name, content FROM attachments WHERE id = ?").get(id) as
    | { name: string; content: string }
    | undefined;
  if (!a) throw new BusinessError(`Anexo ${id} não encontrado`);
  return a;
}

const titleView = (t: ReturnType<typeof getTitle>, today: string) => ({
  titulo_id: t.id,
  tipo: t.type,
  cliente_ou_fornecedor: t.party_name,
  descricao: t.description,
  documento: t.document,
  vencimento: t.due_date,
  valor: brl(t.amount_cents),
  valor_centavos: t.amount_cents,
  situacao: t.status === "aberto" && t.due_date < today ? `vencido há ${diffDays(today, t.due_date)} dias` : t.status,
});

// =====================================================================================
// CONSULTAS (risco "leitura": o Copiloto executa direto, sem confirmação)
// =====================================================================================

const resumoDoDia = defineAction({
  name: "resumo_do_dia",
  title: "Resumo do dia",
  description: "Saldo em caixa, contas a receber/pagar de hoje e da semana, vencidos e pendências da inbox.",
  risk: "leitura",
  input: z.object({}),
  run: (ctx) => {
    const s = summary(ctx.db, ctx.today);
    const f = cashForecast(ctx.db, ctx.today, 21);
    const min = f.reduce((m, d) => (d.saldo < m.saldo ? d : m), f[0]);
    return {
      summary: `Caixa ${brl(s.caixa)}`,
      data: {
        hoje: ctx.today,
        caixa: brl(s.caixa),
        receber_hoje: `${brl(s.receberHoje.total)} (${s.receberHoje.count} títulos)`,
        pagar_hoje: `${brl(s.pagarHoje.total)} (${s.pagarHoje.count} títulos)`,
        recebiveis_vencidos: `${brl(s.vencidos.total)} (${s.vencidos.count} títulos)`,
        receber_semana: `${brl(s.receberSemana.total)} até ${s.receberSemana.to}`,
        pagar_semana: `${brl(s.pagarSemana.total)} até ${s.pagarSemana.to}`,
        menor_saldo_projetado_21_dias: `${brl(min.saldo)} em ${fmtDate(min.date)}`,
        pendencias_inbox: s.inbox,
      },
      link: "/hoje",
    };
  },
});

const listarContas = defineAction({
  name: "listar_contas",
  title: "Listar contas a receber/pagar",
  description:
    "Lista títulos financeiros. Use para perguntas como 'quanto tenho a receber esta semana', 'quem está atrasado', 'contas a pagar de amanhã'.",
  risk: "leitura",
  input: z.object({
    tipo: z.enum(["receber", "pagar"]),
    situacao: z.enum(["aberto", "pago", "vencido", "todos"]).default("aberto"),
    de: date.optional().describe("vencimento a partir de (AAAA-MM-DD)"),
    ate: date.optional().describe("vencimento até (AAAA-MM-DD)"),
    cliente_ou_fornecedor: z.string().optional(),
  }),
  run: (ctx, i) => {
    const party = i.cliente_ou_fornecedor
      ? resolveParty(ctx.db, i.cliente_ou_fornecedor, i.tipo === "receber" ? "cliente" : "fornecedor")
      : undefined;
    const ts = listTitles(ctx.db, {
      type: i.tipo,
      status: i.situacao === "aberto" || i.situacao === "pago" ? i.situacao : undefined,
      overdueAt: i.situacao === "vencido" ? ctx.today : undefined,
      from: i.de,
      to: i.ate,
      partyId: party?.id,
    }).filter((t) => (i.situacao === "todos" ? t.status !== "cancelado" : true));
    const total = ts.reduce((s, t) => s + t.amount_cents, 0);
    return {
      summary: `${ts.length} títulos, total ${brl(total)}`,
      data: { total: brl(total), quantidade: ts.length, titulos: ts.slice(0, 30).map((t) => titleView(t, ctx.today)) },
      link: `/financeiro?tipo=${i.tipo}`,
    };
  },
});

const listarPedidos = defineAction({
  name: "listar_pedidos",
  title: "Listar pedidos de venda",
  description: "Lista pedidos de venda, opcionalmente por situação.",
  risk: "leitura",
  input: z.object({ situacao: z.enum(["aberto", "faturado", "cancelado"]).optional() }),
  run: (ctx, i) => {
    const os = listOrders(ctx.db, i.situacao);
    return {
      summary: `${os.length} pedidos`,
      data: os.slice(0, 30).map((o) => ({
        pedido: o.number,
        cliente: o.party_name,
        data: o.date,
        situacao: o.status,
        total: brl(o.total_cents),
      })),
      link: "/vendas",
    };
  },
});

const detalharPedido = defineAction({
  name: "detalhar_pedido",
  title: "Detalhar pedido",
  description: "Itens, total e situação de um pedido, e quais notas o faturamento vai gerar.",
  risk: "leitura",
  input: z.object({ pedido: z.number().int() }),
  run: (ctx, i) => {
    const o = getOrder(ctx.db, i.pedido);
    let plano: unknown = null;
    if (o.status === "aberto") {
      const p = planInvoice(ctx.db, i.pedido, ctx.today);
      plano = p.docs.map((d) => ({ documento: d.kind, total: brl(d.total), vencimento: d.dueDate }));
    }
    return {
      summary: `Pedido ${o.number}: ${brl(o.total_cents)}`,
      data: {
        pedido: o.number,
        cliente: o.party_name,
        situacao: o.status,
        prazo_dias: o.payment_days,
        itens: o.items.map((it) => ({ item: it.name, tipo: it.kind, qtd: it.qty, unitario: brl(it.unit_cents), total: brl(it.total_cents) })),
        total: brl(o.total_cents),
        faturamento_gera: plano,
      },
      link: `/vendas?pedido=${o.number}`,
    };
  },
});

const buscarCadastro = defineAction({
  name: "buscar_cadastro",
  title: "Buscar cliente/fornecedor",
  description: "Procura clientes e fornecedores por nome ou CNPJ. Retorna todos os que combinam; se houver mais de um, pergunte ao usuário qual.",
  risk: "leitura",
  input: z.object({ busca: z.string(), tipo: z.enum(["cliente", "fornecedor"]).optional() }),
  run: (ctx, i) => {
    const ps = findParties(ctx.db, i.busca, i.tipo);
    return { summary: `${ps.length} encontrados`, data: ps, link: "/cadastros" };
  },
});

const listarProdutos = defineAction({
  name: "listar_produtos",
  title: "Listar produtos e serviços",
  description: "Catálogo de produtos (NF-e) e serviços (NFS-e) com preço.",
  risk: "leitura",
  input: z.object({}),
  run: (ctx) => ({
    summary: "catálogo",
    data: listProducts(ctx.db).map((p) => ({ sku: p.sku, nome: p.name, tipo: p.kind, unidade: p.unit, preco: brl(p.price_cents) })),
    link: "/cadastros",
  }),
});

const metricEnum = z.enum(["caixa", "receber_hoje", "pagar_hoje", "vencidos", "receber_semana", "pagar_semana"]);

const explicarIndicador = defineAction({
  name: "explicar_indicador",
  title: "Explicar indicador",
  description: "Decompõe um número do painel até os títulos e lançamentos que o formam ('por que meu caixa está assim?').",
  risk: "leitura",
  input: z.object({ indicador: metricEnum }),
  run: (ctx, i) => {
    const e = explain(ctx.db, i.indicador as Metric, ctx.today);
    return {
      summary: `${e.title}: ${brl(e.value)}`,
      data: { ...e, value: brl(e.value), rows: e.rows.map((r) => ({ ...r, value: brl(r.value) })) },
    };
  },
});

const relatorioDre = defineAction({
  name: "relatorio_dre",
  title: "DRE gerencial",
  description: "Demonstrativo de resultado (receitas, impostos, compras, despesas, resultado) de um período. Padrão: mês atual.",
  risk: "leitura",
  input: z.object({ de: date.optional(), ate: date.optional() }),
  run: (ctx, i) => {
    const from = i.de ?? ctx.today.slice(0, 8) + "01";
    const to = i.ate ?? ctx.today;
    const r = dre(ctx.db, from, to);
    const fmt = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "number" ? brl(v) : v]));
    return { summary: `Resultado ${brl(r.resultado)}`, data: fmt, link: "/relatorios" };
  },
});

const projecaoCaixa = defineAction({
  name: "projecao_caixa",
  title: "Projeção de caixa",
  description: "Saldo projetado dia a dia considerando os títulos em aberto (vencidos contam como hoje).",
  risk: "leitura",
  input: z.object({ dias: z.number().int().min(1).max(60).default(14) }),
  run: (ctx, i) => {
    const f = cashForecast(ctx.db, ctx.today, i.dias);
    return {
      summary: `Saldo final projetado ${brl(f[f.length - 1].saldo)}`,
      data: f.filter((d) => d.entradas || d.saidas).map((d) => ({ data: d.date, entradas: brl(d.entradas), saidas: brl(d.saidas), saldo: brl(d.saldo) })),
      link: "/relatorios",
    };
  },
});

const listarPendencias = defineAction({
  name: "listar_pendencias",
  title: "Listar pendências da inbox",
  description: "Itens que os agentes deixaram para decisão humana.",
  risk: "leitura",
  input: z.object({}),
  run: (ctx) => {
    const items = listInbox(ctx.db);
    return {
      summary: `${items.length} pendências`,
      data: items.map((i) => ({ id: i.id, agente: i.agent, titulo: i.title })),
      link: "/inbox",
    };
  },
});

const listarNotas = defineAction({
  name: "listar_notas",
  title: "Listar notas fiscais",
  description: "Notas fiscais emitidas (NF-e e NFS-e, simuladas na demo).",
  risk: "leitura",
  input: z.object({}),
  run: (ctx) => ({
    summary: "notas",
    data: listFiscalDocs(ctx.db).slice(0, 30).map((d) => ({
      nota: `${d.kind} ${d.number}`,
      pedido: d.order_number,
      cliente: d.party_name,
      emissao: d.issued_at,
      total: brl(d.total_cents),
      situacao: d.status,
    })),
    link: "/fiscal",
  }),
});

const listarExtrato = defineAction({
  name: "listar_extrato",
  title: "Listar extrato bancário",
  description: "Transações do extrato importado e se já foram conciliadas.",
  risk: "leitura",
  input: z.object({ situacao: z.enum(["pendente", "conciliado", "ignorado"]).optional() }),
  run: (ctx, i) => ({
    summary: "extrato",
    data: listBankTxns(ctx.db, i.situacao).map((t) => ({
      transacao_id: t.id,
      data: t.date,
      historico: t.description,
      valor: brl(t.amount_cents),
      situacao: t.status,
      titulo_id: t.title_id,
    })),
    link: "/financeiro?tipo=extrato",
  }),
});

// =====================================================================================
// AÇÕES (exigem confirmação do usuário)
// =====================================================================================

const criarPedido = defineAction({
  name: "criar_pedido",
  title: "Criar pedido de venda",
  description: "Cria um pedido de venda em aberto. Produtos pelo SKU ou nome do catálogo; preço padrão do catálogo se não informado.",
  risk: "baixo",
  input: z.object({
    cliente: z.string().describe("nome ou id do cliente"),
    itens: z
      .array(
        z.object({
          produto: z.string().describe("SKU ou nome"),
          quantidade: z.number().int().positive(),
          preco_unitario_centavos: z.number().int().nonnegative().optional(),
        }),
      )
      .min(1),
    prazo_dias: z.number().int().min(0).max(120).optional(),
    observacao: z.string().optional(),
  }),
  preview: (ctx, i) => {
    const d = buildOrderDraft(ctx.db, {
      customer: i.cliente,
      items: i.itens.map((x) => ({ product: x.produto, qty: x.quantidade, unitCents: x.preco_unitario_centavos })),
      date: ctx.today,
      paymentDays: i.prazo_dias,
    });
    return {
      title: "Novo pedido de venda",
      subtitle: `${d.customer.name} · ${d.customer.doc}`,
      items: d.items.map((x) => ({
        description: x.product.name,
        qty: `${x.qty} ${x.product.unit}`,
        unit: brl(x.unit_cents),
        total: brl(x.total_cents),
      })),
      totals: [{ label: "Total", value: brl(d.total), strong: true }],
      lines: [{ label: "Prazo", value: `${d.paymentDays} dias` }],
    };
  },
  run: (ctx, i) => {
    const n = createOrder(ctx.db, {
      customer: i.cliente,
      items: i.itens.map((x) => ({ product: x.produto, qty: x.quantidade, unitCents: x.preco_unitario_centavos })),
      date: ctx.today,
      paymentDays: i.prazo_dias,
      notes: i.observacao,
    });
    const o = getOrder(ctx.db, n);
    return {
      summary: `Pedido ${n} criado para ${o.party_name} (${brl(o.total_cents)})`,
      data: { pedido: n },
      link: `/vendas?pedido=${n}`,
      undo: { action: "cancelar_pedido", input: { pedido: n } },
    };
  },
});

const cancelarPedido = defineAction({
  name: "cancelar_pedido",
  title: "Cancelar pedido",
  description: "Cancela um pedido em aberto (não faturado).",
  risk: "baixo",
  input: z.object({ pedido: z.number().int() }),
  preview: (ctx, i) => {
    const o = getOrder(ctx.db, i.pedido);
    if (o.status !== "aberto") return { title: `Cancelar pedido ${o.number}`, blocking: `O pedido está ${o.status}.` };
    return { title: `Cancelar pedido ${o.number}`, subtitle: o.party_name, totals: [{ label: "Total", value: brl(o.total_cents) }] };
  },
  run: (ctx, i) => {
    cancelOrder(ctx.db, i.pedido);
    return { summary: `Pedido ${i.pedido} cancelado`, link: "/vendas" };
  },
});

function invoicePreview(ctx: Ctx, pedido: number): Preview {
  const { order, docs } = planInvoice(ctx.db, pedido, ctx.today);
  const c = company(ctx.db);
  return {
    title: `Faturar pedido ${order.number}`,
    subtitle: `${order.party_name} · ${docs.map((d) => d.kind).join(" + ")}`,
    simulated: true,
    sections: docs.map((d) => ({
      title: d.kind === "NF-e" ? "NF-e (produtos)" : "NFS-e (serviços)",
      subtitle: `Emitente ${c.trade_name} · ${c.regime}`,
      items: d.items.map((it) => ({
        description: it.name,
        qty: `${it.qty} ${it.unit}`,
        unit: brl(it.unit_cents),
        total: brl(it.total_cents),
      })),
      totals: [
        ...d.taxes.lines.map((t) => ({
          label: `${t.name}${t.rate_bp ? ` ${(t.rate_bp / 100).toLocaleString("pt-BR")}%` : ""}`,
          value: t.value ? brl(t.value) : "—",
        })),
        { label: "Total da nota", value: brl(d.total), strong: true },
      ],
      lines: [
        { label: "Conta a receber", value: `${brl(d.total)} venc. ${fmtDate(d.dueDate)}` },
        { label: "Provisão DAS", value: brl(d.taxes.das_provision) },
      ],
    })),
    notes: ["Emissão SIMULADA: na demo nenhuma nota é transmitida à SEFAZ ou à prefeitura."],
  };
}

const emitirNota = defineAction({
  name: "emitir_nota",
  title: "Faturar pedido e emitir nota",
  description:
    "Fatura um pedido em aberto: emite NF-e para produtos e/ou NFS-e para serviços, gera contas a receber e lança no razão. Ação fiscal.",
  risk: "alto",
  input: z.object({ pedido: z.number().int() }),
  preview: (ctx, i) => invoicePreview(ctx, i.pedido),
  run: (ctx, i) => {
    const docs = invoiceOrder(ctx.db, i.pedido, ctx.today);
    const o = getOrder(ctx.db, i.pedido);
    return {
      summary: `Pedido ${i.pedido} faturado: ${docs.map((d) => `${d.kind} ${d.number}`).join(" e ")} para ${o.party_name} (${brl(o.total_cents)})`,
      data: docs.map((d) => ({ nota: `${d.kind} ${d.number}`, protocolo: d.protocol, total: brl(d.total_cents) })),
      link: "/fiscal",
      undo: { action: "cancelar_faturamento", input: { pedido: i.pedido } },
    };
  },
});

const cancelarFaturamento = defineAction({
  name: "cancelar_faturamento",
  title: "Cancelar faturamento",
  description: "Cancela as notas de um pedido, estorna os lançamentos e reabre o pedido. Só se ainda não foi recebido.",
  risk: "alto",
  input: z.object({ pedido: z.number().int() }),
  preview: (ctx, i) => {
    const o = getOrder(ctx.db, i.pedido);
    return {
      title: `Cancelar notas do pedido ${o.number}`,
      subtitle: o.party_name,
      totals: [{ label: "Total", value: brl(o.total_cents) }],
      notes: ["As notas serão canceladas (simulação) e os lançamentos estornados. Nada é apagado."],
    };
  },
  run: (ctx, i) => {
    const docs = cancelInvoicing(ctx.db, i.pedido, ctx.today);
    return { summary: `Canceladas ${docs.map((d) => `${d.kind} ${d.number}`).join(" e ")}; pedido ${i.pedido} reaberto`, link: "/fiscal" };
  },
});

const baixarTitulo = defineAction({
  name: "baixar_titulo",
  title: "Registrar recebimento/pagamento",
  description: "Dá baixa total em um título (recebimento de cliente ou pagamento a fornecedor), movimentando o banco.",
  risk: "medio",
  input: z.object({ titulo_id: z.number().int(), data: date.optional() }),
  preview: (ctx, i) => {
    const t = getTitle(ctx.db, i.titulo_id);
    return {
      title: t.type === "receber" ? "Registrar recebimento" : "Registrar pagamento",
      subtitle: `${t.party_name} · ${t.description}`,
      lines: [
        { label: "Vencimento", value: fmtDate(t.due_date) },
        { label: "Data da baixa", value: fmtDate(i.data ?? ctx.today) },
        { label: "Conta", value: "Banco conta corrente" },
      ],
      totals: [{ label: "Valor", value: brl(t.amount_cents), strong: true }],
      blocking: t.status !== "aberto" ? `Título está ${t.status}.` : undefined,
    };
  },
  run: (ctx, i) => {
    const t = getTitle(ctx.db, i.titulo_id);
    settleTitle(ctx.db, t.id, i.data ?? ctx.today);
    return {
      summary: `${t.type === "receber" ? "Recebimento" : "Pagamento"} de ${brl(t.amount_cents)} registrado (${t.party_name})`,
      link: `/financeiro?tipo=${t.type}`,
      undo: { action: "estornar_baixa", input: { titulo_id: t.id } },
    };
  },
});

const estornarBaixa = defineAction({
  name: "estornar_baixa",
  title: "Estornar baixa",
  description: "Desfaz um recebimento/pagamento: estorna o lançamento e reabre o título.",
  risk: "medio",
  input: z.object({ titulo_id: z.number().int() }),
  preview: (ctx, i) => {
    const t = getTitle(ctx.db, i.titulo_id);
    return { title: "Estornar baixa", subtitle: `${t.party_name} · ${t.description}`, totals: [{ label: "Valor", value: brl(t.amount_cents) }] };
  },
  run: (ctx, i) => {
    const t = getTitle(ctx.db, i.titulo_id);
    unsettleTitle(ctx.db, t.id, ctx.today);
    return { summary: `Baixa estornada: ${t.party_name} ${brl(t.amount_cents)} voltou para em aberto`, link: `/financeiro?tipo=${t.type}` };
  },
});

const lancarContaPagar = defineAction({
  name: "lancar_conta_pagar",
  title: "Lançar conta a pagar",
  description: "Registra uma conta a pagar (boleto, fatura) de um fornecedor cadastrado.",
  risk: "medio",
  input: z.object({
    fornecedor: z.string(),
    descricao: z.string(),
    categoria: z.enum(categorias),
    vencimento: date,
    valor_centavos: z.number().int().positive(),
    documento: z.string().optional(),
  }),
  preview: (ctx, i) => {
    const f = resolveParty(ctx.db, i.fornecedor, "fornecedor");
    return {
      title: "Nova conta a pagar",
      subtitle: `${f.name} · ${f.doc}`,
      lines: [
        { label: "Descrição", value: i.descricao },
        { label: "Categoria", value: i.categoria },
        { label: "Vencimento", value: fmtDate(i.vencimento) },
        ...(i.documento ? [{ label: "Documento", value: i.documento }] : []),
      ],
      totals: [{ label: "Valor", value: brl(i.valor_centavos), strong: true }],
      warnings: i.vencimento < ctx.today ? ["O vencimento já passou."] : undefined,
    };
  },
  run: (ctx, i) => {
    const id = createPayable(ctx.db, {
      supplier: i.fornecedor,
      description: i.descricao,
      category: i.categoria,
      issueDate: ctx.today,
      dueDate: i.vencimento,
      amountCents: i.valor_centavos,
      document: i.documento,
    });
    const t = getTitle(ctx.db, id);
    return {
      summary: `Conta a pagar lançada: ${t.party_name} ${brl(t.amount_cents)} venc. ${fmtDate(t.due_date)}`,
      link: "/financeiro?tipo=pagar",
      undo: { action: "cancelar_titulo", input: { titulo_ids: [id] } },
    };
  },
});

const cancelarTitulo = defineAction({
  name: "cancelar_titulo",
  title: "Cancelar título",
  description: "Cancela títulos em aberto lançados manualmente (estorna o lançamento).",
  risk: "medio",
  input: z.object({ titulo_ids: z.array(z.number().int()).min(1) }),
  preview: (ctx, i) => {
    const ts = i.titulo_ids.map((id) => getTitle(ctx.db, id));
    return {
      title: "Cancelar título(s)",
      lines: ts.map((t) => ({ label: t.party_name, value: `${t.description} · ${brl(t.amount_cents)}` })),
    };
  },
  run: (ctx, i) => {
    for (const id of i.titulo_ids) cancelTitle(ctx.db, id, ctx.today);
    return { summary: `${i.titulo_ids.length} título(s) cancelado(s)`, link: "/financeiro?tipo=pagar" };
  },
});

function reminderText(ctx: Ctx, titleId: number, canal: "whatsapp" | "email") {
  const t = getTitle(ctx.db, titleId);
  const c = company(ctx.db);
  const late = diffDays(ctx.today, t.due_date);
  const pix = `00020126580014BR.GOV.BCB.PIX0136${c.cnpj.replace(/\D/g, "")}-nexo520400005303986540${(t.amount_cents / 100).toFixed(2)}5802BR`;
  const body =
    late > 0
      ? `Olá! Aqui é da ${c.trade_name}. Identificamos que o título ${t.document ?? t.description}, de ${brl(t.amount_cents)}, venceu em ${fmtDate(t.due_date)} (${late} dias). Para facilitar, segue o Pix copia e cola:\n\n${pix.slice(0, 48)}…\n\nSe já pagou, por favor desconsidere. Qualquer dúvida, é só responder esta mensagem.`
      : `Olá! Aqui é da ${c.trade_name}. Lembrete: o título ${t.document ?? t.description}, de ${brl(t.amount_cents)}, vence em ${fmtDate(t.due_date)}. Pix copia e cola:\n\n${pix.slice(0, 48)}…`;
  return { t, body, canal };
}

const enviarCobranca = defineAction({
  name: "enviar_cobranca",
  title: "Enviar cobrança",
  description: "Envia lembrete de cobrança com Pix copia-e-cola por WhatsApp ou e-mail (envio SIMULADO na demo).",
  risk: "baixo",
  input: z.object({ titulo_id: z.number().int(), canal: z.enum(["whatsapp", "email"]).default("whatsapp") }),
  preview: (ctx, i) => {
    const { t, body } = reminderText(ctx, i.titulo_id, i.canal);
    const party = resolveParty(ctx.db, t.party_id);
    return {
      title: `Cobrança por ${i.canal === "whatsapp" ? "WhatsApp" : "e-mail"}`,
      subtitle: `${t.party_name} · ${i.canal === "whatsapp" ? party.phone : party.email}`,
      message: body,
      totals: [{ label: "Valor em aberto", value: brl(t.amount_cents), strong: true }],
      simulated: true,
      blocking: t.status !== "aberto" ? `Título está ${t.status}.` : undefined,
    };
  },
  run: (ctx, i) => {
    const { t } = reminderText(ctx, i.titulo_id, i.canal);
    ctx.db.prepare("UPDATE titles SET last_reminder_at = ? WHERE id = ?").run(nowIso(), t.id);
    return {
      summary: `Cobrança enviada por ${i.canal === "whatsapp" ? "WhatsApp" : "e-mail"} para ${t.party_name} (${brl(t.amount_cents)}) [simulado]`,
      link: "/financeiro?tipo=receber",
    };
  },
});

const importarExtrato = defineAction({
  name: "importar_extrato",
  title: "Importar extrato bancário (OFX)",
  description:
    "Importa um extrato OFX (anexo do usuário ou o extrato de exemplo) e concilia automaticamente o que for inequívoco; o resto vai para a inbox.",
  risk: "medio",
  input: z.object({ anexo_id: z.string().optional(), exemplo: z.boolean().optional() }),
  preview: (ctx, i) => {
    const text = i.anexo_id ? attachment(ctx, i.anexo_id).content : sampleOfx(ctx.db, ctx.today);
    const txns = parseOfx(text);
    return {
      title: "Importar extrato bancário",
      subtitle: i.anexo_id ? attachment(ctx, i.anexo_id).name : "extrato-exemplo.ofx (Itaú, conta 12345-6)",
      lines: txns.map((t) => ({ label: `${fmtDate(t.date)} ${t.memo}`, value: brl(t.amountCents) })),
      notes: ["O Agente Financeiro concilia sozinho o que tiver valor e nome batendo; o resto vai para a Inbox."],
    };
  },
  run: (ctx, i) => {
    const text = i.anexo_id ? attachment(ctx, i.anexo_id).content : sampleOfx(ctx.db, ctx.today);
    const r = importStatement(ctx.db, text, `${ctx.today}-${Date.now()}`);
    return {
      summary: `Extrato importado: ${r.imported} transações, ${r.autoMatched.length} conciliadas automaticamente, ${r.toReview} para revisar na Inbox${
        r.duplicates ? `, ${r.duplicates} já importadas antes` : ""
      }`,
      data: r,
      link: r.toReview ? "/inbox" : "/financeiro?tipo=extrato",
      undo: r.autoMatched.length ? { action: "desfazer_conciliacao", input: { transacoes: r.autoMatched.map((m) => m.txnId) } } : null,
    };
  },
});

const conciliarTransacao = defineAction({
  name: "conciliar_transacao",
  title: "Conciliar transação",
  description: "Associa uma transação do extrato a um título em aberto e dá baixa nele.",
  risk: "medio",
  input: z.object({ transacao_id: z.number().int(), titulo_id: z.number().int() }),
  preview: (ctx, i) => {
    const tx = getBankTxn(ctx.db, i.transacao_id);
    const t = getTitle(ctx.db, i.titulo_id);
    const others = candidatesFor(ctx.db, tx).filter((c) => c.title.id !== t.id);
    return {
      title: "Conciliar extrato com título",
      subtitle: `${fmtDate(tx.date)} · ${tx.description}`,
      lines: [
        { label: "Título", value: `${t.party_name} — ${t.description}` },
        { label: "Vencimento", value: fmtDate(t.due_date) },
      ],
      totals: [{ label: "Valor", value: brl(Math.abs(tx.amount_cents)), strong: true }],
      warnings: others.length ? [`Há outro(s) ${others.length} título(s) com o mesmo valor: ${others.map((o) => o.title.party_name).join(", ")}.`] : undefined,
    };
  },
  run: (ctx, i) => {
    const t = getTitle(ctx.db, i.titulo_id);
    reconcileTxn(ctx.db, i.transacao_id, i.titulo_id);
    return {
      summary: `Conciliado: ${t.party_name} ${brl(t.amount_cents)}`,
      link: "/financeiro?tipo=extrato",
      undo: { action: "desfazer_conciliacao", input: { transacoes: [i.transacao_id] } },
    };
  },
});

const classificarTransacao = defineAction({
  name: "classificar_transacao",
  title: "Classificar transação como despesa",
  description: "Lança uma saída do extrato sem título (ex.: tarifa bancária) diretamente como despesa.",
  risk: "medio",
  input: z.object({ transacao_id: z.number().int(), categoria: z.enum(categorias) }),
  preview: (ctx, i) => {
    const tx = getBankTxn(ctx.db, i.transacao_id);
    return {
      title: "Lançar saída como despesa",
      subtitle: `${fmtDate(tx.date)} · ${tx.description}`,
      lines: [{ label: "Categoria", value: i.categoria }],
      totals: [{ label: "Valor", value: brl(Math.abs(tx.amount_cents)), strong: true }],
    };
  },
  run: (ctx, i) => {
    const tx = getBankTxn(ctx.db, i.transacao_id);
    classifyTxn(ctx.db, i.transacao_id, i.categoria);
    return {
      summary: `${tx.description} (${brl(Math.abs(tx.amount_cents))}) lançado como ${i.categoria}`,
      link: "/financeiro?tipo=extrato",
      undo: { action: "desfazer_conciliacao", input: { transacoes: [i.transacao_id] } },
    };
  },
});

const ignorarTransacao = defineAction({
  name: "ignorar_transacao",
  title: "Ignorar transação",
  description: "Marca uma transação do extrato como ignorada (ex.: transferência entre contas próprias).",
  risk: "baixo",
  input: z.object({ transacao_id: z.number().int() }),
  preview: (ctx, i) => {
    const tx = getBankTxn(ctx.db, i.transacao_id);
    return { title: "Ignorar transação", subtitle: `${fmtDate(tx.date)} · ${tx.description}`, totals: [{ label: "Valor", value: brl(tx.amount_cents) }] };
  },
  run: (ctx, i) => {
    const tx = getBankTxn(ctx.db, i.transacao_id);
    ignoreTxn(ctx.db, i.transacao_id);
    return {
      summary: `Transação ignorada: ${tx.description} (${brl(tx.amount_cents)})`,
      undo: { action: "desfazer_conciliacao", input: { transacoes: [i.transacao_id] } },
    };
  },
});

const desfazerConciliacao = defineAction({
  name: "desfazer_conciliacao",
  title: "Desfazer conciliação",
  description: "Volta transações do extrato para pendente, estornando as baixas.",
  risk: "medio",
  internal: true,
  input: z.object({ transacoes: z.array(z.number().int()).min(1) }),
  run: (ctx, i) => {
    unreconcile(ctx.db, i.transacoes, ctx.today);
    return { summary: `${i.transacoes.length} conciliação(ões) desfeita(s)`, link: "/financeiro?tipo=extrato" };
  },
});

function nfeSource(ctx: Ctx, i: { anexo_id?: string }) {
  if (i.anexo_id) return { ...attachment(ctx, i.anexo_id) };
  return { name: "NFe-48721-TechParts.xml", content: sampleNfe(ctx.db, ctx.today) };
}

const importarNfeCompra = defineAction({
  name: "importar_nfe_compra",
  title: "Lançar NF-e de compra",
  description:
    "Lê o XML de uma NF-e de compra (anexo ou exemplo), confere com o cadastro e gera as contas a pagar das parcelas (duplicatas).",
  risk: "medio",
  input: z.object({
    anexo_id: z.string().optional(),
    exemplo: z.boolean().optional(),
    categoria: z.enum(categorias).default("Compras de mercadorias"),
  }),
  preview: (ctx, i) => {
    const src = nfeSource(ctx, i);
    const nfe = parseNfeXml(src.content);
    const check = checkNfe(ctx.db, nfe, company(ctx.db).cnpj);
    return {
      title: `NF-e de compra ${nfe.numero}`,
      subtitle: `${nfe.emitente.nome} · ${nfe.emitente.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")} · ${nfe.emitente.uf}`,
      items: nfe.itens.map((it) => ({
        description: `${it.descricao} (CFOP ${it.cfop})`,
        qty: String(it.qtd),
        unit: brl(Math.round(it.valorCents / (it.qtd || 1))),
        total: brl(it.valorCents),
      })),
      lines: nfe.duplicatas.map((d) => ({ label: `Parcela ${d.numero}`, value: `${brl(d.valorCents)} venc. ${fmtDate(d.vencimento)}` })),
      totals: [{ label: "Total da nota", value: brl(nfe.totalCents), strong: true }],
      warnings: check.warnings.length ? check.warnings : undefined,
      blocking: check.blocking ? "Esta nota já foi lançada." : undefined,
      notes: [`Arquivo: ${src.name}`],
    };
  },
  run: (ctx, i) => {
    const src = nfeSource(ctx, i);
    const nfe = parseNfeXml(src.content);
    const check = checkNfe(ctx.db, nfe, company(ctx.db).cnpj);
    if (check.blocking) throw new BusinessError(`NF ${nfe.numero} já foi lançada`);
    let supplierId = check.supplier?.id;
    if (!supplierId) {
      const r = ctx.db
        .prepare("INSERT INTO parties (kind, name, doc, city) VALUES ('fornecedor', ?, ?, ?)")
        .run(nfe.emitente.nome, nfe.emitente.cnpj, nfe.emitente.uf);
      supplierId = Number(r.lastInsertRowid);
    }
    const ids = nfe.duplicatas.map((d) =>
      createPayable(ctx.db, {
        supplier: supplierId!,
        description: `NF ${nfe.numero} — parcela ${d.numero}/${nfe.duplicatas.length}`,
        category: i.categoria,
        issueDate: nfe.emissao || ctx.today,
        dueDate: d.vencimento,
        amountCents: d.valorCents,
        document: `NF ${nfe.numero}/${d.numero}`,
        originType: "nfe_compra",
      }),
    );
    return {
      summary: `NF-e ${nfe.numero} de ${nfe.emitente.nome} lançada: ${ids.length} parcela(s), total ${brl(nfe.totalCents)}`,
      link: "/financeiro?tipo=pagar",
      undo: { action: "cancelar_titulo", input: { titulo_ids: ids } },
    };
  },
});

export const ACTIONS: ActionDef[] = [
  resumoDoDia,
  listarContas,
  listarPedidos,
  detalharPedido,
  buscarCadastro,
  listarProdutos,
  explicarIndicador,
  relatorioDre,
  projecaoCaixa,
  listarPendencias,
  listarNotas,
  listarExtrato,
  criarPedido,
  cancelarPedido,
  emitirNota,
  cancelarFaturamento,
  baixarTitulo,
  estornarBaixa,
  lancarContaPagar,
  cancelarTitulo,
  enviarCobranca,
  importarExtrato,
  conciliarTransacao,
  classificarTransacao,
  ignorarTransacao,
  desfazerConciliacao,
  importarNfeCompra,
  criarCadastro,
  editarCadastro,
  excluirCadastro,
  criarProduto,
  editarProduto,
  excluirProduto,
  listarOrcamentos,
  criarOrcamento,
  enviarOrcamento,
  aprovarOrcamento,
  desfazerAprovacao,
  recusarOrcamento,
  reabrirOrcamento,
] as ActionDef[];


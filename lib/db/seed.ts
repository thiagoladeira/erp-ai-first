import type { DatabaseSync } from "node:sqlite";
import { addDays, today } from "../core/dates";
import { createPayable, settleTitle } from "../core/finance";
import { postEntry } from "../core/ledger";
import { addInbox, logActivity } from "../core/repo";
import { createQuote, refuseQuote } from "../core/quotes";
import { createOrder, invoiceOrder } from "../core/sales";

/** Empresa fictícia "Nexo Tecnologia" com ~2 meses de histórico, datas relativas a hoje. */
export function seed(db: DatabaseSync) {
  const T = today();
  const d = (n: number) => addDays(T, n);

  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO company (id, name, trade_name, cnpj, regime, simples_rate_bp, city, uf) VALUES (1,?,?,?,?,?,?,?)",
    ).run("Nexo Tecnologia e Comércio Ltda", "Nexo Tecnologia", "45.723.118/0001-86", "Simples Nacional", 600, "São Paulo", "SP");
    const seq = db.prepare("INSERT INTO seq (name, value) VALUES (?,?)");
    seq.run("pedido", 1030);
    seq.run("nfe", 2210);
    seq.run("nfse", 512);
    seq.run("orcamento", 300);

    const party = db.prepare("INSERT INTO parties (kind, name, doc, email, phone, city) VALUES (?,?,?,?,?,?)");
    const clientes = [
      ["Clínica Sorriso Feliz Ltda", "18.402.337/0001-90", "financeiro@sorrisofeliz.com.br", "(11) 98811-2034", "São Paulo"],
      ["Padaria Pão Dourado Ltda", "27.115.904/0001-19", "contato@paodourado.com.br", "(11) 97420-5521", "São Paulo"],
      ["Mercado Bom Preço Ltda", "09.664.210/0001-59", "compras@bompreco.com.br", "(11) 3344-9087", "Osasco"],
      ["Lima & Associados Advocacia", "31.508.776/0001-40", "adm@limaassociados.adv.br", "(11) 3021-4410", "São Paulo"],
      ["Restaurante Sabor da Terra Ltda", "22.981.453/0001-89", "gerencia@sabordaterra.com.br", "(11) 99102-7788", "Guarulhos"],
      ["Academia Corpo em Forma Ltda", "40.217.665/0001-76", "financeiro@corpoemforma.com.br", "(11) 98234-1166", "São Paulo"],
      ["Escola Aprender Mais Ltda", "14.330.892/0001-01", "secretaria@aprendermais.edu.br", "(11) 3877-6620", "Santo André"],
    ];
    for (const c of clientes) party.run("cliente", ...c);
    const fornecedores = [
      ["TechParts Distribuidora de Informática Ltda", "12.345.678/0001-95", "vendas@techparts.com.br", "(31) 3555-1200", "Belo Horizonte"],
      ["Enel Distribuição São Paulo", "61.695.227/0001-93", null, null, "São Paulo"],
      ["Imobiliária Central Ltda", "05.882.441/0001-88", "aluguel@imobcentral.com.br", "(11) 3255-0099", "São Paulo"],
      ["Contabilidade Exata Ltda", "19.774.302/0001-45", "contato@contabexata.com.br", "(11) 3101-7745", "São Paulo"],
      ["Telefônica Brasil S.A. (Vivo Empresas)", "02.558.157/0001-62", null, null, "São Paulo"],
      ["Receita Federal do Brasil (DAS)", "00.394.460/0058-87", null, null, "Brasília"],
      ["Clima Frio Refrigeração Ltda", "33.640.118/0001-33", "os@climafrio.com.br", "(11) 94120-3378", "São Paulo"],
    ];
    for (const f of fornecedores) party.run("fornecedor", ...f);

    const prod = db.prepare(
      "INSERT INTO products (sku, name, kind, unit, price_cents, ncm, service_code, iss_rate_bp) VALUES (?,?,?,?,?,?,?,?)",
    );
    prod.run("NB-PRO14", 'Notebook Pro 14" i7 16GB', "produto", "UN", 589000, "84713012", null, null);
    prod.run("MON-24", 'Monitor 24" Full HD', "produto", "UN", 89900, "85285200", null, null);
    prod.run("RT-AX3000", "Roteador Wi-Fi 6 AX3000", "produto", "UN", 64900, "85176277", null, null);
    prod.run("SW-24G", "Switch gerenciável 24 portas", "produto", "UN", 199000, "85176239", null, null);
    prod.run("KIT-TM", "Kit teclado e mouse sem fio", "produto", "UN", 18900, "84716052", null, null);
    prod.run("SUP-MENSAL", "Suporte técnico mensal", "servico", "MÊS", 89000, null, "1.07", 200);
    prod.run("INST-REDE", "Instalação e configuração de rede", "servico", "UN", 240000, null, "1.07", 200);
    prod.run("HORA-TEC", "Hora técnica", "servico", "H", 18000, null, "1.07", 200);
    prod.run("CONS-TI", "Consultoria em TI", "servico", "H", 32000, null, "1.06", 200);

    postEntry(db, {
      date: d(-60),
      memo: "Saldo inicial da conta corrente",
      lines: [
        { account: "banco", debit: 3500000 },
        { account: "capital", credit: 3500000 },
      ],
    });

    // Pedidos e faturamento histórico (clientes: 1..7)
    const order = (
      date: number,
      customer: number,
      items: [string, number][],
      opts: { pay?: number; invoice?: boolean; paidAt?: number } = {},
    ) => {
      const n = createOrder(db, {
        customer,
        items: items.map(([product, qty]) => ({ product, qty })),
        date: d(date),
        paymentDays: opts.pay ?? 14,
      });
      if (opts.invoice) {
        const docs = invoiceOrder(db, n, d(date));
        if (opts.paidAt !== undefined) {
          for (const doc of docs) {
            const t = db
              .prepare("SELECT id FROM titles WHERE origin_type='fiscal_doc' AND origin_id=?")
              .get(doc.id) as { id: number };
            settleTitle(db, t.id, d(opts.paidAt));
          }
        }
      }
      return n;
    };
    order(-45, 2, [["MON-24", 2], ["KIT-TM", 1]], { invoice: true, paidAt: -31 });
    order(-40, 7, [["NB-PRO14", 3]], { invoice: true, paidAt: -26 });
    order(-35, 4, [["CONS-TI", 20]], { invoice: true, paidAt: -20 });
    order(-30, 1, [["SUP-MENSAL", 1]], { invoice: true, paidAt: -16 });
    order(-29, 5, [["INST-REDE", 1]], { invoice: true }); // vencido há 15 dias
    order(-25, 3, [["NB-PRO14", 1], ["MON-24", 2]], { invoice: true, pay: 25 }); // vence hoje
    order(-20, 6, [["SUP-MENSAL", 1]], { invoice: true }); // vencido há 6 dias
    order(-18, 2, [["SUP-MENSAL", 1]], { invoice: true, pay: 18 }); // vence hoje (mesmo valor!)
    order(-14, 7, [["SW-24G", 1], ["RT-AX3000", 3]], { invoice: true }); // vence hoje
    order(-10, 4, [["CONS-TI", 10]], { invoice: true, pay: 12 });
    order(-7, 1, [["MON-24", 2]], { invoice: true, pay: 10 });
    order(-1, 1, [["RT-AX3000", 3], ["INST-REDE", 1]], { pay: 21 }); // 1042: pronto para faturar
    order(0, 3, [["KIT-TM", 10]], { pay: 28 });
    order(0, 6, [["NB-PRO14", 2]], { pay: 30 });

    // Orçamentos: 301 em aberto, 302 vencido sem resposta, 303 recusado
    const quote = (date: number, customer: number, items: [string, number][], validDays: number, notes?: string) =>
      createQuote(db, { customer, items: items.map(([product, qty]) => ({ product, qty })), date: d(date), validDays, notes });
    quote(-3, 6, [["MON-24", 4], ["KIT-TM", 4]], 15, "Expansão da recepção");
    const q302 = quote(-20, 7, [["SW-24G", 1], ["INST-REDE", 1]], 10, "Rede do novo laboratório");
    db.prepare("UPDATE quotes SET sent_at = ? WHERE number = ?").run(`${d(-20)}T14:20:00.000Z`, q302);
    const q303 = quote(-12, 2, [["NB-PRO14", 2]], 15);
    refuseQuote(db, q303, "Cliente achou mais barato no concorrente");

    // Contas a pagar (fornecedores: 8..14)
    const pay = (
      supplier: number,
      description: string,
      category: string,
      issue: number,
      due: number,
      amountCents: number,
      document: string,
      paidAt?: number,
    ) => {
      const id = createPayable(db, { supplier, description, category, issueDate: d(issue), dueDate: d(due), amountCents, document });
      if (paidAt !== undefined) settleTitle(db, id, d(paidAt));
      return id;
    };
    pay(10, "Aluguel do escritório — mês anterior", "Aluguel", -40, -30, 450000, "Boleto ALG-0921", -30);
    pay(12, "Telefonia e internet — mês anterior", "Telefonia e internet", -38, -28, 38990, "Fatura 8812-09", -28);
    pay(8, "NF 47110 — reposição de estoque", "Compras de mercadorias", -32, -2, 845000, "NF 47110/1", -2);
    pay(9, "Energia elétrica — mês anterior", "Energia", -35, -27, 119730, "Conta 5530021", -27);
    pay(11, "Honorários contábeis — mês anterior", "Serviços contábeis", -33, -25, 115000, "Boleto CE-0912", -25);
    pay(10, "Aluguel do escritório", "Aluguel", -10, 0, 450000, "Boleto ALG-1021");
    pay(12, "Telefonia e internet", "Telefonia e internet", -8, 0, 38990, "Fatura 8812-10");
    pay(9, "Energia elétrica", "Energia", -6, 2, 128490, "Conta 5530187");
    pay(13, "DAS Simples Nacional — competência anterior", "Impostos", -5, 4, 185000, "DAS 0925");
    pay(11, "Honorários contábeis", "Serviços contábeis", -3, 5, 115000, "Boleto CE-1012");
    pay(8, "NF 47602 — notebooks e monitores", "Compras de mercadorias", -25, 6, 632000, "NF 47602/1");

    // Inbox inicial
    const restaurante = db
      .prepare("SELECT id, amount_cents FROM titles WHERE type='receber' AND party_id=5 AND status='aberto'")
      .get() as { id: number; amount_cents: number };
    addInbox(db, {
      kind: "cobranca",
      agent: "Agente de Cobrança",
      title: "Restaurante Sabor da Terra está 15 dias em atraso (R$ 2.400,00)",
      detail:
        "Já enviei 2 lembretes automáticos por e-mail sem resposta. Sugiro mandar uma cobrança pelo WhatsApp com link de pagamento Pix.",
      evidence: {
        titulo: restaurante.id,
        historico: [
          `${d(-14)}: lembrete por e-mail (sem resposta)`,
          `${d(-7)}: 2º lembrete por e-mail (sem resposta)`,
          "Cliente pagou os 3 últimos títulos com 3 a 5 dias de atraso",
        ],
      },
      proposal: { action: "enviar_cobranca", input: { titulo_id: restaurante.id, canal: "whatsapp" }, label: "Enviar cobrança por WhatsApp" },
      alternatives: [{ action: "enviar_cobranca", input: { titulo_id: restaurante.id, canal: "email" }, label: "Enviar por e-mail" }],
      createdAt: `${T}T11:02:00.000Z`,
    });
    addInbox(db, {
      kind: "captura",
      agent: "Agente de Documentos",
      title: "Boleto recebido por e-mail: Clima Frio Refrigeração — R$ 680,00",
      detail:
        "Li o PDF que chegou em notas@nexo (assunto \"OS 2281 — manutenção preventiva\"). Fornecedor já cadastrado, sem lançamento duplicado.",
      evidence: {
        arquivo: "boleto_OS2281.pdf",
        linha_digitavel: "23793.38128 60082.281003 64000.063305 9 98760000068000",
        vencimento: d(7),
        valor: "R$ 680,00",
      },
      proposal: {
        action: "lancar_conta_pagar",
        input: {
          fornecedor: "Clima Frio",
          descricao: "Manutenção preventiva do ar-condicionado (OS 2281)",
          categoria: "Outras despesas",
          vencimento: d(7),
          valor_centavos: 68000,
          documento: "Boleto OS-2281",
        },
        label: "Lançar conta a pagar",
      },
      createdAt: `${T}T10:41:00.000Z`,
    });
    addInbox(db, {
      kind: "faturamento",
      agent: "Agente de Vendas",
      title: "Pedido 1042 (Clínica Sorriso Feliz) está pronto para faturar",
      detail:
        "A instalação foi concluída ontem, segundo a OS. O pedido tem produtos e serviço, então vai gerar NF-e (roteadores) e NFS-e (instalação).",
      proposal: { action: "emitir_nota", input: { pedido: 1042 }, label: "Faturar e emitir notas" },
      createdAt: `${T}T10:30:00.000Z`,
    });

    addInbox(db, {
      kind: "comercial",
      agent: "Agente Comercial",
      title: `Orçamento ${q302} (Escola Aprender Mais) venceu sem resposta`,
      detail:
        "Enviado há 20 dias por WhatsApp, validade expirou há 10 dias e o cliente não respondeu. Sugiro reenviar com a validade renovada; a escola costuma decidir compras no fim do mês.",
      evidence: {
        orcamento: q302,
        enviado_em: d(-20),
        validade: d(-10),
        historico: ["Escola comprou 3 notebooks há 40 dias e pagou em dia"],
      },
      proposal: { action: "enviar_orcamento", input: { orcamento: q302, canal: "whatsapp" }, label: "Reenviar por WhatsApp" },
      alternatives: [{ action: "recusar_orcamento", input: { orcamento: q302, motivo: "Sem resposta do cliente" }, label: "Dar como perdido" }],
      createdAt: `${T}T10:15:00.000Z`,
    });

    logActivity(db, {
      actor: "Agente Financeiro",
      channel: "automático",
      action: "importar_extrato",
      summary: "Conciliou 38 de 40 transações do extrato de ontem; as 2 restantes eram transferências entre contas.",
      at: `${d(-1)}T10:05:00.000Z`,
    });
    logActivity(db, {
      actor: "Agente de Cobrança",
      channel: "automático",
      action: "enviar_cobranca",
      summary: "Enviou 4 lembretes de vencimento por e-mail (títulos que vencem hoje).",
      at: `${T}T10:00:00.000Z`,
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

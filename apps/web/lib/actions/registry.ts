import { z } from "zod";
import { brl } from "../core/money";
import {
  checkParty,
  checkProduct,
  createParty,
  createProduct,
  deleteParty,
  deleteProduct,
  updateParty,
  updateProduct,
  type ProductFields,
} from "../core/registry";
import { BusinessError, findParties, getParty, getProduct, resolveParty, resolveProduct, type Party, type Product } from "../core/repo";
import { defineAction, type Preview } from "./types";

/** Erro de regra vira cartão bloqueado (o usuário vê o motivo); qualquer outro erro sobe. */
function blockOn(title: string, fn: () => Preview): Preview {
  try {
    return fn();
  } catch (e) {
    if (e instanceof BusinessError) return { title, blocking: e.message };
    throw e;
  }
}

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "—" : String(v));
const pct = (bp: number | null | undefined) => (bp == null ? "—" : `${(bp / 100).toLocaleString("pt-BR")}%`);

function diffLines<T>(fields: [string, keyof T, (v: T[keyof T]) => string][], before: T, after: T) {
  return fields
    .filter(([, k]) => before[k] !== after[k])
    .map(([label, k, fmt]) => ({ label, value: `${fmt(before[k])} → ${fmt(after[k])}` }));
}

// ---------- Clientes e fornecedores ----------

const partyFields = {
  nome: z.string().min(1),
  documento: z.string().describe("CNPJ ou CPF, com ou sem pontuação"),
  email: z.string().optional(),
  telefone: z.string().optional(),
  cidade: z.string().optional(),
};

const GENERIC = /^(ltda|eireli|com[eé]rcio|servi[cç]os|empresa|associados|distribuidora)$/i;

const PARTY_DIFF: [string, keyof Party, (v: Party[keyof Party]) => string][] = [
  ["Nome", "name", show],
  ["Documento", "doc", show],
  ["E-mail", "email", show],
  ["Telefone", "phone", show],
  ["Cidade", "city", show],
];

export const criarCadastro = defineAction({
  name: "criar_cadastro",
  title: "Cadastrar cliente ou fornecedor",
  description: "Cadastra um cliente ou fornecedor. O CPF/CNPJ é validado (dígito verificador) e não pode repetir.",
  risk: "baixo",
  input: z.object({ tipo: z.enum(["cliente", "fornecedor"]), ...partyFields }),
  preview: (ctx, i) =>
    blockOn(`Novo ${i.tipo}`, () => {
      const v = checkParty(ctx.db, { name: i.nome, doc: i.documento, email: i.email, phone: i.telefone, city: i.cidade });
      const key = v.name.split(/\s+/).find((w) => w.length >= 4 && !GENERIC.test(w));
      const similar = key ? findParties(ctx.db, key) : [];
      return {
        title: `Novo ${i.tipo}`,
        subtitle: v.name,
        lines: [
          { label: "CPF/CNPJ", value: v.doc },
          { label: "E-mail", value: show(v.email) },
          { label: "Telefone", value: show(v.phone) },
          { label: "Cidade", value: show(v.city) },
        ],
        warnings: similar.length
          ? [`Já existe cadastro com nome parecido: ${similar.map((p) => `${p.name} (${p.doc})`).join(", ")}. Confira se não é o mesmo.`]
          : undefined,
      };
    }),
  run: (ctx, i) => {
    const id = createParty(ctx.db, i.tipo, { name: i.nome, doc: i.documento, email: i.email, phone: i.telefone, city: i.cidade });
    const p = getParty(ctx.db, id);
    return {
      summary: `${i.tipo === "cliente" ? "Cliente" : "Fornecedor"} ${p.name} cadastrado (${p.doc})`,
      data: { cadastro_id: id },
      link: "/cadastros",
      undo: { action: "excluir_cadastro", input: { cadastro_id: id } },
    };
  },
});

export const editarCadastro = defineAction({
  name: "editar_cadastro",
  title: "Editar cliente ou fornecedor",
  description: "Altera dados de um cliente ou fornecedor existente. Informe só os campos que mudam.",
  risk: "baixo",
  input: z.object({
    cadastro: z.string().describe("nome, CNPJ ou id do cadastro"),
    nome: partyFields.nome.optional(),
    documento: partyFields.documento.optional(),
    email: partyFields.email,
    telefone: partyFields.telefone,
    cidade: partyFields.cidade,
  }),
  preview: (ctx, i) =>
    blockOn("Editar cadastro", () => {
      const p = resolveParty(ctx.db, i.cadastro);
      const merged = { ...p, ...stripUndef({ name: i.nome, doc: i.documento, email: i.email, phone: i.telefone, city: i.cidade }) };
      const v = checkParty(ctx.db, merged, p.id, { checkDoc: merged.doc.replace(/\D/g, "") !== p.doc.replace(/\D/g, "") });
      const lines = diffLines(PARTY_DIFF, p, { ...p, ...v });
      return {
        title: `Editar ${p.kind}`,
        subtitle: p.name,
        lines,
        blocking: lines.length ? undefined : "Nada para alterar: os valores informados são iguais aos atuais.",
      };
    }),
  run: (ctx, i) => {
    const p = resolveParty(ctx.db, i.cadastro);
    const { before, after } = updateParty(ctx.db, p.id, { name: i.nome, doc: i.documento, email: i.email, phone: i.telefone, city: i.cidade });
    const changed = diffLines(PARTY_DIFF, before, after).map((l) => l.label.toLowerCase());
    return {
      summary: `${after.name}: ${changed.join(", ") || "sem mudanças"} atualizado${changed.length > 1 ? "s" : ""}`,
      link: "/cadastros",
      undo: {
        action: "editar_cadastro",
        input: {
          cadastro: String(before.id),
          nome: before.name,
          documento: before.doc,
          email: before.email ?? "",
          telefone: before.phone ?? "",
          cidade: before.city ?? "",
        },
      },
    };
  },
});

export const excluirCadastro = defineAction({
  name: "excluir_cadastro",
  title: "Excluir cadastro",
  description: "Desfaz um cadastro recém-criado (só se ainda não houver movimento).",
  risk: "baixo",
  internal: true,
  input: z.object({ cadastro_id: z.number().int() }),
  run: (ctx, i) => {
    const p = deleteParty(ctx.db, i.cadastro_id);
    return { summary: `Cadastro de ${p.name} excluído`, link: "/cadastros" };
  },
});

// ---------- Produtos e serviços ----------

const productFields = {
  sku: z.string().min(1),
  nome: z.string().min(1),
  tipo: z.enum(["produto", "servico"]).describe("produto sai em NF-e; servico sai em NFS-e"),
  unidade: z.string().optional().describe("UN, H, MÊS… (padrão: UN para produto, H para serviço)"),
  preco_centavos: z.number().int().nonnegative(),
  ncm: z.string().optional().describe("obrigatório para produto: 8 dígitos"),
  codigo_servico: z.string().optional().describe("obrigatório para serviço: item da LC 116, ex. 1.07"),
  aliquota_iss_bp: z.number().int().optional().describe("obrigatório para serviço: ISS em pontos-base (200 = 2%)"),
};

const PRODUCT_DIFF: [string, keyof Product, (v: Product[keyof Product]) => string][] = [
  ["SKU", "sku", show],
  ["Nome", "name", show],
  ["Tipo", "kind", show],
  ["Unidade", "unit", show],
  ["Preço", "price_cents", (v) => brl(Number(v))],
  ["NCM", "ncm", show],
  ["Cód. serviço", "service_code", show],
  ["ISS", "iss_rate_bp", (v) => pct(v as number | null)],
];

function productInput(i: Partial<Record<keyof typeof productFields, unknown>>): Partial<ProductFields> {
  return stripUndef({
    sku: i.sku as string | undefined,
    name: i.nome as string | undefined,
    kind: i.tipo as ProductFields["kind"] | undefined,
    unit: i.unidade as string | undefined,
    price_cents: i.preco_centavos as number | undefined,
    ncm: i.ncm as string | undefined,
    service_code: i.codigo_servico as string | undefined,
    iss_rate_bp: i.aliquota_iss_bp as number | undefined,
  });
}

function stripUndef<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export const criarProduto = defineAction({
  name: "criar_produto",
  title: "Cadastrar produto ou serviço",
  description: "Cadastra item no catálogo. Produto exige NCM; serviço exige código da LC 116 e alíquota de ISS (2% a 5%).",
  risk: "baixo",
  input: z.object(productFields),
  preview: (ctx, i) =>
    blockOn(`Novo ${i.tipo === "produto" ? "produto" : "serviço"}`, () => {
      const v = checkProduct(ctx.db, { unit: i.tipo === "produto" ? "UN" : "H", ...productInput(i) } as ProductFields);
      return {
        title: `Novo ${v.kind === "produto" ? "produto" : "serviço"}`,
        subtitle: `${v.sku} · ${v.name}`,
        lines: [
          { label: "Preço", value: `${brl(v.price_cents)} / ${v.unit}` },
          ...(v.kind === "produto"
            ? [{ label: "NCM", value: show(v.ncm) }, { label: "Documento fiscal", value: "NF-e" }]
            : [
                { label: "Cód. serviço (LC 116)", value: show(v.service_code) },
                { label: "ISS", value: pct(v.iss_rate_bp) },
                { label: "Documento fiscal", value: "NFS-e" },
              ]),
        ],
      };
    }),
  run: (ctx, i) => {
    const id = createProduct(ctx.db, { unit: i.tipo === "produto" ? "UN" : "H", ...productInput(i) } as ProductFields);
    const p = getProduct(ctx.db, id);
    return {
      summary: `${p.kind === "produto" ? "Produto" : "Serviço"} ${p.sku} · ${p.name} cadastrado (${brl(p.price_cents)})`,
      data: { produto_id: id },
      link: "/cadastros",
      undo: { action: "excluir_produto", input: { produto_id: id } },
    };
  },
});

export const editarProduto = defineAction({
  name: "editar_produto",
  title: "Editar produto ou serviço",
  description: "Altera preço ou dados de um item do catálogo. Pedidos e orçamentos já feitos mantêm o preço antigo.",
  risk: "baixo",
  input: z.object({ produto: z.string().describe("SKU, nome ou id") }).extend(z.object(productFields).partial().shape),
  preview: (ctx, i) =>
    blockOn("Editar produto", () => {
      const p = resolveProduct(ctx.db, i.produto);
      const v = checkProduct(ctx.db, { ...p, ...productInput(i) }, p.id);
      const lines = diffLines(PRODUCT_DIFF, p, { ...p, ...v } as Product);
      return {
        title: `Editar ${p.kind === "produto" ? "produto" : "serviço"}`,
        subtitle: `${p.sku} · ${p.name}`,
        lines,
        notes: lines.some((l) => l.label === "Preço") ? ["Pedidos e orçamentos já feitos mantêm o preço combinado."] : undefined,
        blocking: lines.length ? undefined : "Nada para alterar: os valores informados são iguais aos atuais.",
      };
    }),
  run: (ctx, i) => {
    const p = resolveProduct(ctx.db, i.produto);
    const { before, after } = updateProduct(ctx.db, p.id, productInput(i));
    const changed = diffLines(PRODUCT_DIFF, before, after);
    return {
      summary: `${after.sku} · ${after.name}: ${changed.map((l) => `${l.label.toLowerCase()} ${l.value}`).join(", ") || "sem mudanças"}`,
      link: "/cadastros",
      undo: {
        action: "editar_produto",
        input: {
          produto: String(before.id),
          sku: before.sku,
          nome: before.name,
          tipo: before.kind,
          unidade: before.unit,
          preco_centavos: before.price_cents,
          ncm: before.ncm ?? undefined,
          codigo_servico: before.service_code ?? undefined,
          aliquota_iss_bp: before.iss_rate_bp ?? undefined,
        },
      },
    };
  },
});

export const excluirProduto = defineAction({
  name: "excluir_produto",
  title: "Excluir produto",
  description: "Desfaz um produto recém-cadastrado (só se ainda não estiver em pedido ou orçamento).",
  risk: "baixo",
  internal: true,
  input: z.object({ produto_id: z.number().int() }),
  run: (ctx, i) => {
    const p = deleteProduct(ctx.db, i.produto_id);
    return { summary: `${p.sku} · ${p.name} excluído do catálogo`, link: "/cadastros" };
  },
});

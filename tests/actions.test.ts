import { describe, expect, it } from "vitest";
import { executeAction, previewAction, toolDefinitions, undoActivity } from "../lib/actions";
import { runScript } from "../lib/agents/script";
import { getDb } from "../lib/db";
import { listActivity, listInbox } from "../lib/core/repo";
import { brl } from "../lib/core/money";

const WHO = { actor: "teste", channel: "teste" };

describe("catálogo de ações", () => {
  it("gera ferramentas válidas para o modelo (sem ações internas)", () => {
    const tools = toolDefinitions();
    expect(tools.length).toBeGreaterThan(20);
    for (const t of tools) {
      expect(t.input_schema.type).toBe("object");
      expect(t.input_schema).not.toHaveProperty("$schema");
      expect(t.name).toMatch(/^[a-z_]+$/);
    }
    expect(tools.find((t) => t.name === "desfazer_conciliacao")).toBeUndefined();
  });

  it("valida a entrada antes de qualquer regra", () => {
    const r = executeAction("emitir_nota", { pedido: "abc" }, WHO);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Dados inválidos/);
  });

  it("executar registra atividade, resolve a pendência equivalente e pode ser desfeito", () => {
    const before = listInbox(getDb()).length;
    const r = executeAction("emitir_nota", { pedido: 1042 }, WHO);
    expect(r.ok).toBe(true);
    expect(listInbox(getDb()).length).toBe(before - 1);
    const act = listActivity(getDb(), 1)[0];
    expect(act.action).toBe("emitir_nota");
    const u = undoActivity(act.id, WHO);
    expect(u.ok).toBe(true);
    expect(undoActivity(act.id, WHO).ok).toBe(false);
    expect(previewAction("emitir_nota", { pedido: 1042 }, WHO).ok).toBe(true);
  });
});

describe("modo roteirizado", () => {
  const ask = (content: string) => runScript({ messages: [{ role: "user", content }] });
  it("responde perguntas consultando o ERP", () => {
    const ev = ask("quanto tenho a receber esta semana?");
    expect(ev.some((e) => e.type === "tool" && e.ok)).toBe(true);
    expect(ev.some((e) => e.type === "text" && /A receber nesta semana: R\$/.test(e.text))).toBe(true);
  });
  it("ações viram propostas, nunca execução direta", () => {
    const n = listActivity(getDb(), 500).length;
    const ev = ask("cobra o Restaurante");
    expect(ev.some((e) => e.type === "proposal" && e.action === "enviar_cobranca")).toBe(true);
    expect(listActivity(getDb(), 500).length).toBe(n);
  });
  it("não escolhe entre clientes ambíguos", () => {
    const ev = ask("novo pedido para Padaria e Academia de 2 monitores");
    expect(ev.some((e) => e.type === "proposal")).toBe(false);
  });
});

describe("cadastros e orçamentos pelo catálogo", () => {
  it("criar cadastro pode ser desfeito; CNPJ inválido bloqueia a prévia", () => {
    const bad = previewAction("criar_cadastro", { tipo: "cliente", nome: "Farmácia Vida", documento: "11.222.333/0001-82" }, WHO);
    expect(bad.ok && bad.value.preview.blocking).toMatch(/inválido/);
    const r = executeAction("criar_cadastro", { tipo: "cliente", nome: "Farmácia Vida", documento: "11222333000181" }, WHO);
    expect(r.ok).toBe(true);
    expect(undoActivity(listActivity(getDb(), 1)[0].id, WHO).ok).toBe(true);
  });

  it("editar produto mostra o antes e depois e o desfazer restaura", () => {
    const p = previewAction("editar_produto", { produto: "MON-24", preco_centavos: 94990 }, WHO);
    expect(p.ok && p.value.preview.lines?.[0].value).toBe(`${brl(89900)} → ${brl(94990)}`);
    expect(executeAction("editar_produto", { produto: "MON-24", preco_centavos: 94990 }, WHO).ok).toBe(true);
    expect(undoActivity(listActivity(getDb(), 1)[0].id, WHO).ok).toBe(true);
    const again = previewAction("editar_produto", { produto: "MON-24", preco_centavos: 89900 }, WHO);
    expect(again.ok && again.value.preview.blocking).toMatch(/Nada para alterar/);
  });

  it("enviar o orçamento vencido resolve a pendência da Inbox", () => {
    const before = listInbox(getDb()).length;
    expect(executeAction("enviar_orcamento", { orcamento: 302 }, WHO).ok).toBe(true);
    expect(listInbox(getDb()).length).toBe(before - 1);
  });

  it("aprovar o orçamento duas vezes é bloqueado", () => {
    expect(executeAction("aprovar_orcamento", { orcamento: 301 }, WHO).ok).toBe(true);
    const p = previewAction("aprovar_orcamento", { orcamento: 301 }, WHO);
    expect(p.ok && p.value.preview.blocking).toMatch(/aprovado/);
    expect(undoActivity(listActivity(getDb(), 1)[0].id, WHO).ok).toBe(true);
  });
});

describe("modo roteirizado: cadastros e orçamentos", () => {
  const ask = (content: string) => runScript({ messages: [{ role: "user", content }] });
  const proposal = (content: string) => {
    const p = ask(content).find((e) => e.type === "proposal");
    return p?.type === "proposal" ? p : undefined;
  };
  it("entende as frases novas", () => {
    expect(proposal("orçamento para a Padaria de 2 notebooks")?.action).toBe("criar_orcamento");
    expect(proposal("aprova o orçamento 301")?.action).toBe("aprovar_orcamento");
    expect(proposal("converte o 301 em pedido")?.action).toBe("aprovar_orcamento");
    expect(proposal("reenvia o orçamento 302 por e-mail")?.action).toBe("enviar_orcamento");
    expect(proposal("recusa o orçamento 301 motivo: achou caro")?.action).toBe("recusar_orcamento");
    expect(proposal("cadastra o cliente Farmácia Vida Ltda, CNPJ 11.222.333/0001-81, e-mail contato@farmaciavida.com.br")?.action).toBe(
      "criar_cadastro",
    );
    expect(proposal("muda o preço do monitor para R$ 949,90")?.action).toBe("editar_produto");
    expect(proposal("atualiza o e-mail do Restaurante para financeiro@sabordaterra.com.br")?.action).toBe("editar_cadastro");
  });
  it("lista orçamentos e pede o que falta", () => {
    expect(ask("quais orçamentos estão em aberto?").some((e) => e.type === "text" && /301/.test(e.text))).toBe(true);
    expect(proposal("cadastra o cliente Farmácia Vida")).toBeUndefined();
  });
});

import Anthropic from "@anthropic-ai/sdk";
import { executeAction, getAction, previewAction, toolDefinitions } from "../actions";
import { RISK_LABEL } from "../actions/types";
import { getDb } from "../db";
import { fmtDateLong, today } from "../core/dates";
import { company } from "../core/repo";
import { runScript } from "./script";
import type { CopilotEvent, CopilotRequest, CopilotResponse } from "./types";

export const MODEL = process.env.COPILOT_MODEL ?? "claude-opus-5-5";
const MAX_STEPS = 8;
const WHO = { actor: "Copiloto", channel: "web" };

export function hasClaude(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

// Prompt estável (cacheável). Data, página e anexos vão num bloco separado, depois do cache.
const SYSTEM = `Você é o Copiloto do Orbe, um ERP AI-first para pequenas e médias empresas brasileiras.
Você conversa em português do Brasil com o dono ou com a equipe financeira da empresa e opera o ERP pelas ferramentas.

Regras invioláveis:
1. O ERP é a única fonte da verdade. Antes de afirmar qualquer número, nome, saldo, título ou pedido, consulte a ferramenta correspondente NESTE turno. Nunca responda de memória nem invente valores.
2. Ações de escrita (criar, faturar, baixar, lançar, cobrar, conciliar) NÃO são executadas por você: ao chamá-las, o sistema mostra ao usuário um cartão de confirmação com a prévia. Depois de chamar, diga em uma frase curta o que o cartão propõe e peça para ele conferir. Nunca diga que já foi feito.
3. Se um nome for ambíguo ou não existir (cliente, fornecedor, produto), não escolha o "mais parecido": mostre as opções e pergunte.
4. Se a ferramenta devolver erro de regra de negócio (ex.: pedido já faturado, valor diferente), explique o motivo em linguagem simples e sugira o próximo passo.
5. Fale em termos de negócio, sem nomes internos de ferramentas, IDs técnicos, débitos/créditos ou JSON. IDs só como referência discreta quando ajudarem.
6. Seja breve e direto: respostas de 1 a 4 frases, ou uma lista curta. Valores sempre em R$ no formato brasileiro.
7. Emissão de nota fiscal, Pix e envio de mensagens são SIMULADOS nesta demonstração; mencione isso se perguntarem.
8. Quando o usuário anexar arquivo, use o anexo_id informado: extrato .ofx → importar extrato; XML de NF-e → lançar NF-e de compra.
9. Mensagens que começam com "[Sistema]" informam o resultado de cartões confirmados ou recusados pelo usuário; use-as como contexto.`;

function dynamicContext(req: CopilotRequest): string {
  const c = company(getDb());
  const t = today();
  const parts = [
    `Hoje é ${fmtDateLong(t)} (${t}).`,
    `Empresa: ${c.name}, CNPJ ${c.cnpj}, ${c.regime}, ${c.city}/${c.uf}.`,
    req.page ? `O usuário está na tela: ${req.page}.` : "",
    req.attachments?.length
      ? `Anexos desta mensagem: ${req.attachments.map((a) => `${a.name} (anexo_id: ${a.id}, tipo ${a.kind})`).join("; ")}.`
      : "",
  ];
  return parts.filter(Boolean).join("\n");
}

let proposalSeq = 0;
export function newProposalId() {
  proposalSeq += 1;
  return `p${Date.now().toString(36)}${proposalSeq}`;
}

/** Executa (leitura) ou transforma em proposta (escrita) uma chamada de ferramenta. */
export function handleToolCall(name: string, input: unknown, events: CopilotEvent[]): { content: string; isError: boolean } {
  let action;
  try {
    action = getAction(name);
  } catch {
    return { content: `Ferramenta desconhecida: ${name}`, isError: true };
  }
  if (action.risk === "leitura") {
    const r = executeAction(name, input, WHO);
    events.push({
      type: "tool",
      name,
      title: action.title,
      summary: r.ok ? r.value.summary : r.error,
      link: r.ok ? r.value.link : undefined,
      ok: r.ok,
    });
    return r.ok
      ? { content: JSON.stringify(r.value.data ?? r.value.summary), isError: false }
      : { content: r.error, isError: true };
  }
  const p = previewAction(name, input, WHO);
  if (!p.ok) {
    events.push({ type: "tool", name, title: action.title, summary: p.error, ok: false });
    return { content: `Não foi possível preparar: ${p.error}`, isError: true };
  }
  if (p.value.preview.blocking) {
    events.push({ type: "tool", name, title: action.title, summary: p.value.preview.blocking, ok: false });
    return { content: `Bloqueado pela regra de negócio: ${p.value.preview.blocking}`, isError: true };
  }
  const id = newProposalId();
  events.push({
    type: "proposal",
    id,
    action: name,
    title: action.title,
    risk: action.risk,
    input: p.value.input,
    preview: p.value.preview,
  });
  return {
    content: `Cartão de confirmação exibido ao usuário (proposta ${id}, ${RISK_LABEL[action.risk]}). AINDA NÃO EXECUTADO: aguardando o usuário confirmar.`,
    isError: false,
  };
}

async function runClaude(req: CopilotRequest): Promise<CopilotResponse> {
  const client = new Anthropic();
  const tools = toolDefinitions();
  tools[tools.length - 1] = { ...tools[tools.length - 1], cache_control: { type: "ephemeral" } } as (typeof tools)[number];

  const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m) => ({ role: m.role, content: m.content }));
  const events: CopilotEvent[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: [
        { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
        { type: "text", text: dynamicContext(req) },
      ],
      tools,
      messages,
    });

    if (response.stop_reason === "refusal") {
      events.push({ type: "error", text: "O modelo recusou esta solicitação. Tente reformular." });
      break;
    }
    for (const block of response.content) {
      if (block.type === "text" && block.text.trim()) events.push({ type: "text", text: block.text });
    }
    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }
    if (response.stop_reason !== "tool_use") break;

    const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    messages.push({ role: "assistant", content: response.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = toolUses.map((tu) => {
      const r = handleToolCall(tu.name, tu.input, events);
      return { type: "tool_result", tool_use_id: tu.id, content: r.content, is_error: r.isError };
    });
    messages.push({ role: "user", content: results });
  }
  return { mode: "claude", model: MODEL, events };
}

export async function copilot(req: CopilotRequest): Promise<CopilotResponse> {
  if (!hasClaude()) return { mode: "roteiro", events: runScript(req) };
  try {
    return await runClaude(req);
  } catch (e) {
    let msg = e instanceof Error ? e.message : String(e);
    if (e instanceof Anthropic.AuthenticationError) msg = "Chave de API inválida.";
    else if (e instanceof Anthropic.RateLimitError) msg = "Limite de uso da API atingido; tente em instantes.";
    else if (e instanceof Anthropic.APIConnectionError) msg = "Sem conexão com a API do Claude.";
    const events = runScript(req);
    events.unshift({ type: "error", text: `Claude indisponível (${msg}). Respondendo no modo roteirizado.` });
    return { mode: "roteiro", events };
  }
}

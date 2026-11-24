import { z } from "zod";
import { getDb, tx, type DB } from "../db";
import { today } from "../core/dates";
import { BusinessError, getInbox, listInbox, logActivity, resolveInbox } from "../core/repo";
import { LedgerError } from "../core/ledger";
import { ACTIONS } from "./catalog";
import type { ActionDef, Ctx, Preview, Result } from "./types";

export { ACTIONS };
export type { ActionDef, Preview, Result };

const BY_NAME = new Map(ACTIONS.map((a) => [a.name, a]));

export function getAction(name: string): ActionDef {
  const a = BY_NAME.get(name);
  if (!a) throw new BusinessError(`Ação desconhecida: ${name}`);
  return a;
}

export interface Actor {
  actor: string;
  channel: string;
}

function ctxFor(db: DB, who: Actor): Ctx {
  return { db, today: today(), ...who };
}

function friendlyError(e: unknown): string {
  if (e instanceof z.ZodError)
    return "Dados inválidos: " + e.issues.map((i) => `${i.path.join(".") || "entrada"}: ${i.message}`).join("; ");
  if (e instanceof BusinessError || e instanceof LedgerError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

export function previewAction(name: string, raw: unknown, who: Actor): Outcome<{ action: ActionDef; input: unknown; preview: Preview }> {
  try {
    const action = getAction(name);
    const input = action.input.parse(raw ?? {});
    const db = getDb();
    const preview = action.preview
      ? action.preview(ctxFor(db, who), input)
      : { title: action.title };
    return { ok: true, value: { action, input, preview } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/**
 * Único caminho de escrita do sistema: valida o schema, roda a regra de negócio numa transação,
 * registra a atividade (com o "desfazer") e resolve o item da inbox, se houver.
 */
export function executeAction(
  name: string,
  raw: unknown,
  who: Actor,
  opts: { inboxId?: number } = {},
): Outcome<Result> {
  try {
    const action = getAction(name);
    const input = action.input.parse(raw ?? {});
    const db = getDb();
    const result = tx(db, () => {
      const r = action.run(ctxFor(db, who), input);
      if (action.risk !== "leitura") {
        logActivity(db, {
          actor: who.actor,
          channel: who.channel,
          action: action.name,
          summary: r.summary,
          link: r.link,
          undo: r.undo ?? null,
        });
        if (opts.inboxId) {
          getInbox(db, opts.inboxId);
          resolveInbox(db, opts.inboxId, "aprovado");
        }
        // A mesma ação feita por outro caminho (tela, Copiloto) também resolve a pendência equivalente.
        const key = JSON.stringify(input);
        for (const item of listInbox(db)) {
          if (!item.proposal_json) continue;
          const p = JSON.parse(item.proposal_json) as { action: string; input: unknown };
          if (p.action !== action.name) continue;
          const parsed = action.input.safeParse(p.input);
          if (parsed.success && JSON.stringify(parsed.data) === key) resolveInbox(db, item.id, "aprovado");
        }
      }
      return r;
    });
    return { ok: true, value: result };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

export function rejectInbox(id: number, who: Actor): Outcome<null> {
  try {
    const db = getDb();
    tx(db, () => {
      const item = getInbox(db, id);
      resolveInbox(db, id, "rejeitado");
      logActivity(db, { ...who, action: "rejeitar_pendencia", summary: `Rejeitou: ${item.title}` });
    });
    return { ok: true, value: null };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

export function undoActivity(id: number, who: Actor): Outcome<Result> {
  const db = getDb();
  const a = db.prepare("SELECT * FROM activity WHERE id = ?").get(id) as
    | { undo_json: string | null; undone_at: string | null; summary: string }
    | undefined;
  if (!a) return { ok: false, error: "Atividade não encontrada" };
  if (!a.undo_json) return { ok: false, error: "Esta atividade não pode ser desfeita" };
  if (a.undone_at) return { ok: false, error: "Já foi desfeita" };
  const undo = JSON.parse(a.undo_json) as { action: string; input: unknown };
  const r = executeAction(undo.action, undo.input, who);
  if (r.ok) db.prepare("UPDATE activity SET undone_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  return r;
}

/** Ferramentas para o modelo: uma por ação pública, com schema JSON gerado do Zod. */
export function toolDefinitions() {
  return ACTIONS.filter((a) => !a.internal).map((a) => {
    const schema = z.toJSONSchema(a.input, { io: "input" }) as Record<string, unknown>;
    delete schema.$schema;
    return {
      name: a.name,
      description: `${a.description}${a.risk === "leitura" ? "" : ` [AÇÃO DE ESCRITA, risco ${a.risk}: o sistema mostra um cartão de confirmação ao usuário; ela NÃO é executada até ele confirmar.]`}`,
      input_schema: schema as { type: "object"; [k: string]: unknown },
    };
  });
}

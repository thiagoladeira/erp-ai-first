import type { z } from "zod";
import type { DB } from "../db";

/** Nível de risco define a confirmação: leitura executa direto; o resto exige cartão de confirmação. */
export type Risk = "leitura" | "baixo" | "medio" | "alto";

export const RISK_LABEL: Record<Risk, string> = {
  leitura: "Consulta",
  baixo: "Risco baixo",
  medio: "Financeiro",
  alto: "Fiscal",
};

export interface Ctx {
  db: DB;
  today: string;
  actor: string;
  channel: string;
}

export interface Preview {
  title: string;
  subtitle?: string;
  lines?: { label: string; value: string }[];
  items?: { description: string; qty: string; unit: string; total: string }[];
  totals?: { label: string; value: string; strong?: boolean }[];
  warnings?: string[];
  notes?: string[];
  /** Pré-visualização de mensagem a ser enviada (cobrança). */
  message?: string;
  /** Vários documentos (ex.: NF-e + NFS-e do mesmo pedido). */
  sections?: Preview[];
  simulated?: boolean;
  blocking?: string;
}

export interface Result {
  summary: string;
  data?: unknown;
  link?: string;
  undo?: { action: string; input: unknown } | null;
}

export interface ActionDef<S extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  risk: Risk;
  input: S;
  /** Ações internas não são oferecidas ao modelo (ex.: desfazer). */
  internal?: boolean;
  preview?: (ctx: Ctx, input: z.infer<S>) => Preview;
  run: (ctx: Ctx, input: z.infer<S>) => Result;
}

export function defineAction<S extends z.ZodType>(a: ActionDef<S>): ActionDef<S> {
  return a;
}

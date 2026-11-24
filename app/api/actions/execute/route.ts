import { executeAction } from "@/lib/actions";
import { body, json, WEB_USER } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ action: string; input: unknown; inboxId?: number; via?: string }>(req);
  const who = b.via === "copilot" ? { actor: "Copiloto (confirmado por você)", channel: "web" } : WEB_USER;
  const r = executeAction(b.action, b.input, who, { inboxId: b.inboxId });
  return r.ok ? json({ ok: true, result: r.value }) : json({ ok: false, error: r.error }, 422);
}

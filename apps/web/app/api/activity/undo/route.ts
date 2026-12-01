import { undoActivity } from "@/lib/actions";
import { body, json, WEB_USER } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ id: number }>(req);
  const r = undoActivity(Number(b.id), WEB_USER);
  return r.ok ? json({ ok: true, result: r.value }) : json({ ok: false, error: r.error }, 422);
}

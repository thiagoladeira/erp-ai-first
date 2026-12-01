import { rejectInbox } from "@/lib/actions";
import { body, json, WEB_USER } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ id: number }>(req);
  const r = rejectInbox(Number(b.id), WEB_USER);
  return r.ok ? json({ ok: true }) : json({ ok: false, error: r.error }, 422);
}

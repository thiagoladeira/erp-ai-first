import { previewAction } from "@/lib/actions";
import { RISK_LABEL } from "@/lib/actions/types";
import { body, json, WEB_USER } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ action: string; input: unknown }>(req);
  const r = previewAction(b.action, b.input, WEB_USER);
  if (!r.ok) return json({ ok: false, error: r.error }, 422);
  const { action, input, preview } = r.value;
  return json({ ok: true, action: action.name, title: action.title, risk: action.risk, riskLabel: RISK_LABEL[action.risk], input, preview });
}

import { getDb } from "@/lib/db";
import { today } from "@/lib/core/dates";
import { explain, METRIC_LABEL, type Metric } from "@/lib/core/reports";
import { body, json } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ metric: Metric }>(req);
  if (!(b.metric in METRIC_LABEL)) return json({ error: "Indicador desconhecido" }, 400);
  return json(explain(getDb(), b.metric, today()));
}

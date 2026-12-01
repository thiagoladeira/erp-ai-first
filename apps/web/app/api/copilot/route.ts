import { copilot } from "@/lib/agents/copilot";
import type { ChatTurn, CopilotRequest } from "@/lib/agents/types";
import { body, json } from "@/lib/http";

/** A API exige começar com "user" e alternar papéis; a UI pode ter saudações e avisos locais. */
function normalize(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    if (!t.content?.trim()) continue;
    if (!out.length && t.role !== "user") continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === t.role) prev.content += `\n\n${t.content}`;
    else out.push({ role: t.role, content: t.content });
  }
  return out.slice(-30);
}

export async function POST(req: Request) {
  const b = await body<CopilotRequest>(req);
  const messages = normalize(b.messages ?? []);
  if (!messages.length || messages[messages.length - 1].role !== "user")
    return json({ error: "Envie uma mensagem" }, 400);
  return json(await copilot({ ...b, messages }));
}

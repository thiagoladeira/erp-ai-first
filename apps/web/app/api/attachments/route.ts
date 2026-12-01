import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { nowIso } from "@/lib/core/dates";
import { json } from "@/lib/http";

const MAX = 2 * 1024 * 1024;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Arquivo ausente" }, 400);
  if (file.size > MAX) return json({ error: "Arquivo maior que 2 MB" }, 400);
  const buf = Buffer.from(await file.arrayBuffer());
  // Extratos de bancos brasileiros costumam vir em Windows-1252.
  let content = buf.toString("utf8");
  if (content.includes("�")) content = new TextDecoder("windows-1252").decode(buf);
  const name = file.name || "arquivo";
  const kind = /\.ofx$/i.test(name) || /<OFX>/i.test(content) ? "ofx" : /\.xml$/i.test(name) || /<infNFe/i.test(content) ? "xml" : "outro";
  const id = randomUUID().slice(0, 8);
  getDb().prepare("INSERT INTO attachments (id, name, content, created_at) VALUES (?,?,?,?)").run(id, name, content, nowIso());
  return json({ id, name, kind });
}

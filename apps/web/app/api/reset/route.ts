import { resetDb } from "@/lib/db";
import { json } from "@/lib/http";

export async function POST() {
  resetDb();
  return json({ ok: true });
}

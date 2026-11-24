import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { today } from "@/lib/core/dates";
import { sampleOfx } from "@/lib/core/samples";

export async function GET() {
  await connection();
  return new Response(sampleOfx(getDb(), today()), {
    headers: { "Content-Type": "application/x-ofx", "Content-Disposition": 'attachment; filename="extrato-exemplo.ofx"' },
  });
}

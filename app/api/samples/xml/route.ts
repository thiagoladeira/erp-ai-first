import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { today } from "@/lib/core/dates";
import { sampleNfe } from "@/lib/core/samples";

export async function GET() {
  await connection();
  return new Response(sampleNfe(getDb(), today()), {
    headers: { "Content-Type": "application/xml", "Content-Disposition": 'attachment; filename="NFe-48721-TechParts.xml"' },
  });
}

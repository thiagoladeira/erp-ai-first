import { connection } from "next/server";
import { hasClaude, MODEL } from "@/lib/agents/copilot";

export async function GET() {
  await connection();
  return Response.json({ claude: hasClaude(), model: hasClaude() ? MODEL : undefined });
}

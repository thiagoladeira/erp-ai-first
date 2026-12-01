import { connection } from "next/server";
import { InboxCard } from "@/components/inbox-card";
import { Badge, Card, CardHeader, Empty, PageHeader } from "@/components/ui";
import { getDb } from "@/lib/db";
import { listInbox } from "@/lib/core/repo";

export default async function InboxPage() {
  await connection();
  const db = getDb();
  const pend = listInbox(db, "pendente");
  const done = [...listInbox(db, "aprovado"), ...listInbox(db, "rejeitado")]
    .sort((a, b) => (b.resolved_at ?? "").localeCompare(a.resolved_at ?? ""))
    .slice(0, 8);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Inbox de exceções"
        subtitle="Os agentes processam o fluxo normal sozinhos e trazem para cá só o que é ambíguo ou precisa da sua decisão."
      />
      <div className="space-y-3">
        {pend.length ? pend.map((i) => <InboxCard key={i.id} item={i} />) : <Card><Empty>Nenhuma pendência. Os agentes cuidaram de tudo. 🎉</Empty></Card>}
      </div>
      {done.length > 0 && (
        <Card className="mt-8">
          <CardHeader title="Resolvidas recentemente" />
          <ul className="divide-y divide-line">
            {done.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="text-muted">{i.title}</span>
                <Badge tone={i.status === "aprovado" ? "pos" : "neutral"}>{i.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

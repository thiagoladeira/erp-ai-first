import { connection } from "next/server";
import { ActivityList } from "@/components/activity-list";
import { Card, PageHeader } from "@/components/ui";
import { getDb } from "@/lib/db";
import { listActivity } from "@/lib/core/repo";

export default async function AtividadePage() {
  await connection();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Atividade dos agentes"
        subtitle="Trilha de auditoria: tudo o que foi feito, por quem (pessoa, agente ou Copiloto), por qual canal, e com o botão de desfazer. Desfazer gera estorno; nada é apagado."
      />
      <Card>
        <ActivityList items={listActivity(getDb(), 100)} />
      </Card>
    </div>
  );
}

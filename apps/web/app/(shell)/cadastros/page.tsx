import { connection } from "next/server";
import { PartyFormButton, ProductFormButton } from "@/components/registry-forms";
import { Badge, Card, CardHeader, PageHeader, td, th } from "@/components/ui";
import { getDb } from "@/lib/db";
import { brl } from "@/lib/core/money";
import { listParties, listProducts } from "@/lib/core/repo";

export default async function CadastrosPage() {
  await connection();
  const db = getDb();
  // node:sqlite devolve objetos sem protótipo: espalhar antes de passar a componentes cliente.
  const parties = listParties(db).map((p) => ({ ...p }));
  const products = listProducts(db).map((p) => ({ ...p }));
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Cadastros" subtitle="Clientes, fornecedores e catálogo. Toda alteração passa pelo cartão de confirmação e pode ser desfeita." />
      <div className="grid gap-5 lg:grid-cols-2">
        {(["cliente", "fornecedor"] as const).map((k) => (
          <Card key={k} className="overflow-hidden">
            <CardHeader title={k === "cliente" ? "Clientes" : "Fornecedores"} action={<PartyFormButton kind={k} />} />
            <table className="w-full">
              <tbody className="divide-y divide-line">
                {parties
                  .filter((p) => p.kind === k)
                  .map((p) => (
                    <tr key={p.id}>
                      <td className={td}>
                        <div>{p.name}</div>
                        <div className="text-[11px] text-faint">{[p.city, p.email, p.phone].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className="num py-2.5 pl-2 text-xs whitespace-nowrap text-muted">{p.doc}</td>
                      <td className="w-8 py-1 pr-2 text-right">
                        <PartyFormButton kind={k} party={p} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Produtos e serviços" action={<ProductFormButton />} />
        <table className="w-full">
          <thead className="border-b border-line bg-surface-2/50">
            <tr>
              <th className={th}>SKU</th>
              <th className={th}>Nome</th>
              <th className={th}>Tipo</th>
              <th className={th}>NCM / Cód. serviço</th>
              <th className={th + " text-right"}>Preço</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {products.map((p) => (
              <tr key={p.id}>
                <td className={td + " font-mono text-xs"}>{p.sku}</td>
                <td className={td}>{p.name}</td>
                <td className={td}>
                  <Badge tone={p.kind === "produto" ? "brand" : "pos"}>{p.kind === "produto" ? "Produto · NF-e" : "Serviço · NFS-e"}</Badge>
                </td>
                <td className={td + " num text-xs text-muted"}>{p.ncm ?? `${p.service_code} (ISS ${(p.iss_rate_bp ?? 0) / 100}%)`}</td>
                <td className={td + " num text-right"}>
                  {brl(p.price_cents)} <span className="text-[11px] text-faint">/{p.unit}</span>
                </td>
                <td className="w-8 py-1 pr-2 text-right">
                  <ProductFormButton product={p} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { brl } from "@/lib/core/money";
import { useActions } from "./action-provider";
import { centsToField, inputCls, Modal, moneyToCents } from "./form-dialog";
import { btn, cx } from "./ui";

export interface CatalogItem {
  id: number;
  sku: string;
  name: string;
  unit: string;
  price_cents: number;
  kind: "produto" | "servico";
}

interface Row {
  key: number;
  sku: string;
  qty: string;
  price: string;
}

/** Pedido ou orçamento montado à mão. Abre o mesmo cartão de confirmação de criar_pedido / criar_orcamento. */
export function OrderFormButton({
  mode,
  customers,
  products,
}: {
  mode: "pedido" | "orcamento";
  customers: { id: number; name: string }[];
  products: CatalogItem[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={btn.secondary} onClick={() => setOpen(true)}>
        <Plus className="size-4" /> {mode === "pedido" ? "Novo pedido" : "Novo orçamento"}
      </button>
      {open && <OrderForm mode={mode} customers={customers} products={products} onClose={() => setOpen(false)} />}
    </>
  );
}

function OrderForm({
  mode,
  customers,
  products,
  onClose,
}: {
  mode: "pedido" | "orcamento";
  customers: { id: number; name: string }[];
  products: CatalogItem[];
  onClose: () => void;
}) {
  const { openAction } = useActions();
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const [customer, setCustomer] = useState("");
  const [rows, setRows] = useState<Row[]>([{ key: 1, sku: products[0]?.sku ?? "", qty: "1", price: centsToField(products[0]?.price_cents) }]);
  const [prazo, setPrazo] = useState("14");
  const [validade, setValidade] = useState("15");
  const [obs, setObs] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const lineTotal = (r: Row) => (moneyToCents(r.price) ?? 0) * (Number(r.qty) || 0);
  const total = rows.reduce((s, r) => s + lineTotal(r), 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const itens = rows
      .filter((r) => r.sku)
      .map((r) => {
        const price = moneyToCents(r.price);
        const catalog = bySku.get(r.sku)?.price_cents;
        return {
          produto: r.sku,
          quantidade: Number(r.qty),
          ...(price !== undefined && price !== catalog ? { preco_unitario_centavos: price } : {}),
        };
      });
    const input = {
      cliente: customer,
      itens,
      prazo_dias: Number(prazo),
      ...(mode === "orcamento" ? { validade_dias: Number(validade) } : {}),
      ...(obs.trim() ? { observacao: obs.trim() } : {}),
    };
    const opened = await openAction(mode === "pedido" ? "criar_pedido" : "criar_orcamento", input, {
      onDone: onClose,
      onCancel: () => setReviewing(false),
    });
    setReviewing(opened);
  };

  return (
    <form onSubmit={submit}>
      <Modal
        wide
        hidden={reviewing}
        title={mode === "pedido" ? "Novo pedido de venda" : "Novo orçamento"}
        subtitle={mode === "orcamento" ? "Ao ser aprovado, vira pedido com estes preços." : undefined}
        onClose={onClose}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className={btn.primary} disabled={!customer || rows.every((r) => !r.sku)}>
              Revisar
            </button>
          </>
        }
      >
        <div className="space-y-4 px-5 py-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">
              Cliente <span className="text-neg">*</span>
            </span>
            <select className={inputCls} value={customer} onChange={(e) => setCustomer(e.target.value)} required>
              <option value="">Selecione…</option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <div>
            <div className="mb-1 grid grid-cols-[1fr_4.5rem_7rem_6.5rem_2rem] gap-2 text-xs font-medium text-muted max-sm:hidden">
              <span>Item</span>
              <span className="text-right">Qtd</span>
              <span className="text-right">Preço unit.</span>
              <span className="text-right">Total</span>
              <span />
            </div>
            <div className="space-y-2">
              {rows.map((r) => (
                <div key={r.key} className="grid grid-cols-[1fr_4.5rem_7rem_6.5rem_2rem] items-center gap-2 max-sm:grid-cols-[1fr_4rem_2rem]">
                  <select
                    className={inputCls}
                    value={r.sku}
                    aria-label="Item"
                    onChange={(e) => update(r.key, { sku: e.target.value, price: centsToField(bySku.get(e.target.value)?.price_cents) })}
                  >
                    {products.map((p) => (
                      <option key={p.sku} value={p.sku}>
                        {p.name} ({p.kind === "produto" ? "NF-e" : "NFS-e"})
                      </option>
                    ))}
                  </select>
                  <input
                    className={cx(inputCls, "num text-right")}
                    inputMode="numeric"
                    aria-label="Quantidade"
                    value={r.qty}
                    onChange={(e) => update(r.key, { qty: e.target.value.replace(/\D/g, "") })}
                  />
                  <input
                    className={cx(inputCls, "num text-right max-sm:hidden")}
                    inputMode="decimal"
                    aria-label="Preço unitário"
                    value={r.price}
                    onChange={(e) => update(r.key, { price: e.target.value })}
                  />
                  <span className="num text-right text-sm max-sm:hidden">{brl(lineTotal(r))}</span>
                  <button
                    type="button"
                    className={btn.ghost}
                    aria-label="Remover item"
                    disabled={rows.length === 1}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between">
              <button
                type="button"
                className={btn.ghost}
                onClick={() =>
                  setRows((rs) => [...rs, { key: Math.max(...rs.map((x) => x.key)) + 1, sku: products[0]?.sku ?? "", qty: "1", price: centsToField(products[0]?.price_cents) }])
                }
              >
                <Plus className="size-3.5" /> Adicionar item
              </button>
              <span className="text-sm">
                Total <strong className="num ml-1">{brl(total)}</strong>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted">Prazo de pagamento (dias)</span>
              <input className={cx(inputCls, "num")} inputMode="numeric" value={prazo} onChange={(e) => setPrazo(e.target.value.replace(/\D/g, ""))} />
            </label>
            {mode === "orcamento" && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted">Validade (dias)</span>
                <input className={cx(inputCls, "num")} inputMode="numeric" value={validade} onChange={(e) => setValidade(e.target.value.replace(/\D/g, ""))} />
              </label>
            )}
            <label className="col-span-2 block">
              <span className="mb-1 block text-xs font-medium text-muted">Observação</span>
              <input className={inputCls} value={obs} onChange={(e) => setObs(e.target.value)} />
            </label>
          </div>
        </div>
      </Modal>
    </form>
  );
}

"use client";

import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import type { Party, Product } from "@/lib/core/repo";
import { bpToField, centsToField, FormDialog, moneyToCents, percentToBp, type Field } from "./form-dialog";
import { btn } from "./ui";

const PARTY_FIELDS: Field[] = [
  { name: "nome", label: "Razão social ou nome", required: true },
  { name: "documento", label: "CNPJ ou CPF", required: true, half: true, placeholder: "00.000.000/0000-00", hint: "O dígito verificador é conferido." },
  { name: "cidade", label: "Cidade", half: true },
  { name: "email", label: "E-mail", type: "email", half: true },
  { name: "telefone", label: "Telefone / WhatsApp", half: true, placeholder: "(11) 90000-0000" },
];

export function PartyFormButton({ kind, party }: { kind: Party["kind"]; party?: Party }) {
  const [open, setOpen] = useState(false);
  const label = kind === "cliente" ? "cliente" : "fornecedor";
  return (
    <>
      {party ? (
        <button className={btn.ghost} onClick={() => setOpen(true)} aria-label={`Editar ${party.name}`}>
          <Pencil className="size-3.5" />
        </button>
      ) : (
        <button className={btn.small} onClick={() => setOpen(true)}>
          <Plus className="size-3.5" /> Novo {label}
        </button>
      )}
      {open && (
        <FormDialog
          title={party ? `Editar ${label}` : `Novo ${label}`}
          subtitle={party?.name}
          action={party ? "editar_cadastro" : "criar_cadastro"}
          fields={PARTY_FIELDS}
          initial={{
            nome: party?.name ?? "",
            documento: party?.doc ?? "",
            cidade: party?.city ?? "",
            email: party?.email ?? "",
            telefone: party?.phone ?? "",
          }}
          toInput={(v) =>
            party
              ? { cadastro: String(party.id), ...v }
              : { tipo: kind, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim() !== "")) }
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const PRODUCT_FIELDS: Field[] = [
  {
    name: "tipo",
    label: "Tipo",
    type: "select",
    half: true,
    options: [
      { value: "produto", label: "Produto (NF-e)" },
      { value: "servico", label: "Serviço (NFS-e)" },
    ],
  },
  { name: "sku", label: "SKU", required: true, half: true, placeholder: "CAB-HDMI" },
  { name: "nome", label: "Nome", required: true },
  { name: "preco", label: "Preço", type: "money", required: true, half: true, placeholder: "0,00" },
  { name: "unidade", label: "Unidade", half: true, placeholder: "UN, H, MÊS" },
  { name: "ncm", label: "NCM", half: true, placeholder: "8 dígitos", showIf: (v) => v.tipo === "produto" },
  { name: "codigo_servico", label: "Código do serviço (LC 116)", half: true, placeholder: "1.07", showIf: (v) => v.tipo === "servico" },
  { name: "iss", label: "Alíquota de ISS", type: "percent", half: true, placeholder: "2", hint: "Entre 2% e 5%.", showIf: (v) => v.tipo === "servico" },
];

export function ProductFormButton({ product }: { product?: Product }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {product ? (
        <button className={btn.ghost} onClick={() => setOpen(true)} aria-label={`Editar ${product.name}`}>
          <Pencil className="size-3.5" />
        </button>
      ) : (
        <button className={btn.small} onClick={() => setOpen(true)}>
          <Plus className="size-3.5" /> Novo produto ou serviço
        </button>
      )}
      {open && (
        <FormDialog
          title={product ? "Editar item do catálogo" : "Novo produto ou serviço"}
          subtitle={product ? `${product.sku} · ${product.name}` : undefined}
          action={product ? "editar_produto" : "criar_produto"}
          fields={PRODUCT_FIELDS}
          initial={{
            tipo: product?.kind ?? "produto",
            sku: product?.sku ?? "",
            nome: product?.name ?? "",
            preco: centsToField(product?.price_cents),
            unidade: product?.unit ?? "",
            ncm: product?.ncm ?? "",
            codigo_servico: product?.service_code ?? "",
            iss: bpToField(product?.iss_rate_bp),
          }}
          toInput={(v) => {
            const servico = v.tipo === "servico";
            const input = {
              tipo: v.tipo,
              sku: v.sku,
              nome: v.nome,
              preco_centavos: moneyToCents(v.preco),
              unidade: v.unidade.trim() || undefined,
              ncm: servico ? undefined : v.ncm,
              codigo_servico: servico ? v.codigo_servico : undefined,
              aliquota_iss_bp: servico ? percentToBp(v.iss) : undefined,
            };
            return product ? { produto: String(product.id), ...input } : input;
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

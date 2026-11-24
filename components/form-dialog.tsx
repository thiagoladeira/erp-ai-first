"use client";

import { X } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useActions } from "./action-provider";
import { btn, cx } from "./ui";

export const inputCls =
  "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink outline-none placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15";

/** Moldura de modal dos formulários. O cartão de confirmação abre por cima dela. */
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
  hidden,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  wide?: boolean;
  /** Escondido (mas montado, sem perder o que foi digitado) enquanto o cartão de confirmação está aberto. */
  hidden?: boolean;
}) {
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, hidden]);
  return (
    <div className={cx("fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[8vh]", hidden && "hidden")} onClick={onClose}>
      <div
        className={cx("fade-in max-h-[84vh] w-full overflow-y-auto rounded-2xl bg-surface shadow-2xl", wide ? "max-w-2xl" : "max-w-lg")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 className="text-base font-semibold">{title}</h3>
            {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
          </div>
          <button type="button" className={btn.ghost} onClick={onClose} aria-label="Fechar">
            <X className="size-4" />
          </button>
        </div>
        {children}
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>
      </div>
    </div>
  );
}

export interface Field {
  name: string;
  label: string;
  type?: "text" | "email" | "money" | "percent" | "select";
  options?: { value: string; label: string }[];
  placeholder?: string;
  required?: boolean;
  hint?: string;
  half?: boolean;
  showIf?: (v: Record<string, string>) => boolean;
}

/**
 * Formulário genérico: não grava nada. Ao enviar, abre o MESMO cartão de confirmação
 * das outras ações (executeAction só roda quando o usuário confirma lá).
 */
export function FormDialog({
  title,
  subtitle,
  action,
  fields,
  initial,
  toInput,
  submitLabel = "Revisar",
  onClose,
}: {
  title: string;
  subtitle?: string;
  action: string;
  fields: Field[];
  initial: Record<string, string>;
  toInput: (v: Record<string, string>) => unknown;
  submitLabel?: string;
  onClose: () => void;
}) {
  const { openAction } = useActions();
  const [values, setValues] = useState(initial);
  const [reviewing, setReviewing] = useState(false);
  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const opened = await openAction(action, toInput(values), { onDone: onClose, onCancel: () => setReviewing(false) });
    setReviewing(opened);
  };

  return (
    <form onSubmit={submit}>
      <Modal
        title={title}
        subtitle={subtitle}
        onClose={onClose}
        hidden={reviewing}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className={btn.primary}>
              {submitLabel}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 px-5 py-4">
          {fields
            .filter((f) => !f.showIf || f.showIf(values))
            .map((f) => (
              <label key={f.name} className={cx("block", f.half ? "col-span-2 sm:col-span-1" : "col-span-2")}>
                <span className="mb-1 block text-xs font-medium text-muted">
                  {f.label}
                  {f.required && <span className="text-neg"> *</span>}
                </span>
                {f.type === "select" ? (
                  <select className={inputCls} value={values[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)}>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="relative">
                    {f.type === "money" && <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-faint">R$</span>}
                    <input
                      className={cx(inputCls, f.type === "money" && "num pl-9", f.type === "percent" && "num pr-7")}
                      type={f.type === "email" ? "email" : "text"}
                      inputMode={f.type === "money" || f.type === "percent" ? "decimal" : undefined}
                      value={values[f.name] ?? ""}
                      placeholder={f.placeholder}
                      required={f.required}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                    {f.type === "percent" && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-faint">%</span>}
                  </div>
                )}
                {f.hint && <span className="mt-1 block text-[11px] text-faint">{f.hint}</span>}
              </label>
            ))}
        </div>
      </Modal>
    </form>
  );
}

/** "949,90" → 94990; vazio → undefined. */
export function moneyToCents(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
}

export const centsToField = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

/** "2,5" → 250 pontos-base. */
export function percentToBp(s: string): number | undefined {
  const t = s.trim().replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
}

export const bpToField = (bp: number | null | undefined) => (bp == null ? "" : String(bp / 100).replace(".", ","));

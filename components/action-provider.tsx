"use client";

import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Preview, Result } from "@/lib/actions/types";
import { PreviewBody } from "./preview-card";
import { Badge, btn, RISK_TEXT, RISK_TONE } from "./ui";

interface PreviewResponse {
  ok: boolean;
  error?: string;
  action: string;
  title: string;
  risk: string;
  input: unknown;
  preview: Preview;
}

interface Pending extends PreviewResponse {
  inboxId?: number;
  onDone?: (r: Result) => void;
  onCancel?: () => void;
}

interface Toast {
  id: number;
  kind: "ok" | "error";
  text: string;
  link?: string;
}

interface Ctx {
  /** Abre o cartão de confirmação de uma ação (mesmo fluxo do Copiloto). Devolve false se a prévia falhou. */
  openAction: (
    action: string,
    input: unknown,
    opts?: { inboxId?: number; onDone?: (r: Result) => void; onCancel?: () => void },
  ) => Promise<boolean>;
  /** Executa direto (usado quando o usuário já confirmou num cartão). */
  runAction: (action: string, input: unknown, opts?: { inboxId?: number; via?: string }) => Promise<Result | null>;
  toast: (kind: Toast["kind"], text: string, link?: string) => void;
  refresh: () => void;
}

const ActionCtx = createContext<Ctx | null>(null);

export function useActions() {
  const c = useContext(ActionCtx);
  if (!c) throw new Error("useActions fora do ActionProvider");
  return c;
}

export async function postJson<T>(url: string, data: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  return (await r.json()) as T;
}

export function ActionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((kind: Toast["kind"], text: string, link?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text, link }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const refresh = useCallback(() => {
    router.refresh();
    window.dispatchEvent(new CustomEvent("erp:changed"));
  }, [router]);

  const runAction = useCallback<Ctx["runAction"]>(
    async (action, input, opts = {}) => {
      const r = await postJson<{ ok: boolean; result?: Result; error?: string }>("/api/actions/execute", { action, input, ...opts });
      if (!r.ok || !r.result) {
        toast("error", r.error ?? "Falha ao executar");
        return null;
      }
      toast("ok", r.result.summary, r.result.link);
      refresh();
      return r.result;
    },
    [refresh, toast],
  );

  const openAction = useCallback<Ctx["openAction"]>(
    async (action, input, opts = {}) => {
      const r = await postJson<PreviewResponse>("/api/actions/preview", { action, input });
      if (!r.ok) {
        toast("error", r.error ?? "Não foi possível preparar a ação");
        return false;
      }
      setPending({ ...r, ...opts });
      return true;
    },
    [toast],
  );

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    const r = await runAction(pending.action, pending.input, { inboxId: pending.inboxId });
    setBusy(false);
    if (r) {
      pending.onDone?.(r);
      setPending(null);
    }
  };

  const dismiss = useCallback(() => {
    pending?.onCancel?.();
    setPending(null);
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, dismiss]);

  return (
    <ActionCtx.Provider value={{ openAction, runAction, toast, refresh }}>
      {children}

      {pending && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[10vh]" onClick={dismiss}>
          <div className="fade-in max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <div className="mb-1">
                  <Badge tone={RISK_TONE[pending.risk]}>{RISK_TEXT[pending.risk]}</Badge>
                </div>
                <h3 className="text-base font-semibold">{pending.preview.title}</h3>
                {pending.preview.subtitle && <p className="text-sm text-muted">{pending.preview.subtitle}</p>}
              </div>
              <button className={btn.ghost} onClick={dismiss} aria-label="Fechar">
                <X className="size-4" />
              </button>
            </div>
            <div className="px-5 py-4">
              <PreviewBody p={pending.preview} />
            </div>
            <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
              <button className={btn.secondary} onClick={dismiss}>
                Cancelar
              </button>
              <button className={btn.primary} onClick={confirm} disabled={busy || !!pending.preview.blocking} autoFocus>
                {busy && <Loader2 className="size-4 animate-spin" />} Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((t) => (
          <div key={t.id} className="fade-in pointer-events-auto flex max-w-xl items-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-lg">
            {t.kind === "ok" ? <CheckCircle2 className="size-4 shrink-0 text-emerald-400" /> : <XCircle className="size-4 shrink-0 text-orange-400" />}
            <span>{t.text}</span>
            {t.link && (
              <Link href={t.link} className="ml-2 shrink-0 font-medium text-indigo-300 hover:underline">
                Abrir
              </Link>
            )}
          </div>
        ))}
      </div>
    </ActionCtx.Provider>
  );
}

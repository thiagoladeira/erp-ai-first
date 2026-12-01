import { AlertTriangle, Ban, FlaskConical, Info } from "lucide-react";
import type { Preview } from "@/lib/actions/types";
import { cx } from "./ui";

export function PreviewBody({ p, nested = false }: { p: Preview; nested?: boolean }) {
  return (
    <div className={cx("space-y-3", nested && "rounded-lg border border-line p-3")}>
      {nested && (
        <div>
          <div className="text-sm font-semibold">{p.title}</div>
          {p.subtitle && <div className="text-xs text-muted">{p.subtitle}</div>}
        </div>
      )}
      {p.message && (
        <div className="rounded-lg rounded-tl-none bg-[#e7f8e9] px-3 py-2 text-[13px] whitespace-pre-wrap text-ink shadow-sm [overflow-wrap:anywhere]">{p.message}</div>
      )}
      {p.items && p.items.length > 0 && (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] text-faint">
              <th className="pb-1 text-left font-medium">Item</th>
              <th className="pb-1 pl-2 text-right font-medium">Qtd</th>
              <th className="pb-1 pl-2 text-right font-medium">Unit.</th>
              <th className="pb-1 pl-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {p.items.map((it, i) => (
              <tr key={i} className="border-t border-line/70">
                <td className="py-1 pr-2">{it.description}</td>
                <td className="num py-1 pl-2 text-right whitespace-nowrap">{it.qty}</td>
                <td className="num py-1 pl-2 text-right whitespace-nowrap">{it.unit}</td>
                <td className="num py-1 pl-2 text-right whitespace-nowrap">{it.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {p.lines && p.lines.length > 0 && (
        <dl className="space-y-1 text-[13px]">
          {p.lines.map((l, i) => (
            <div key={i} className="flex justify-between gap-3">
              <dt className="text-muted">{l.label}</dt>
              <dd className="num text-right">{l.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {p.totals && p.totals.length > 0 && (
        <dl className="space-y-1 border-t border-line pt-2 text-[13px]">
          {p.totals.map((t, i) => (
            <div key={i} className={cx("flex justify-between gap-3", t.strong ? "font-semibold text-ink" : "text-muted")}>
              <dt>{t.label}</dt>
              <dd className="num">{t.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {p.sections?.map((s, i) => <PreviewBody key={i} p={s} nested />)}
      {p.warnings?.map((w, i) => (
        <div key={i} className="flex gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{w}</span>
        </div>
      ))}
      {p.blocking && (
        <div className="flex gap-2 rounded-lg bg-neg-soft px-3 py-2 text-[13px] text-neg">
          <Ban className="mt-0.5 size-4 shrink-0" />
          <span>{p.blocking}</span>
        </div>
      )}
      {p.notes?.map((n, i) => (
        <div key={i} className="flex gap-2 text-xs text-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>{n}</span>
        </div>
      ))}
      {p.simulated && !nested && (
        <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-faint uppercase">
          <FlaskConical className="size-3.5" /> Simulação: nada é transmitido a terceiros
        </div>
      )}
    </div>
  );
}

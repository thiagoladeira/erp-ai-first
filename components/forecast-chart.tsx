"use client";

import { useMemo, useState } from "react";
import { fmtDate } from "@/lib/core/dates";
import { brl } from "@/lib/core/money";

interface Day {
  date: string;
  entradas: number;
  saidas: number;
  saldo: number;
}

const W = 640;
const H = 200;
const PAD = { l: 64, r: 12, t: 12, b: 26 };

function niceTicks(min: number, max: number, n = 4) {
  const span = max - min || 1;
  const step0 = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
  return out;
}

const short = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1, style: "currency", currency: "BRL" }).format(cents / 100);

/** Saldo projetado (série única): linha 2px, área suave, crosshair + tooltip. */
export function ForecastChart({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ticks, x, y, path, area, minIdx } = useMemo(() => {
    const vals = days.map((d) => d.saldo);
    const lo = Math.min(0, ...vals);
    const hi = Math.max(...vals);
    const ticks = niceTicks(lo, hi);
    const yMin = ticks[0];
    const yMax = ticks[ticks.length - 1];
    const x = (i: number) => PAD.l + (i / Math.max(1, days.length - 1)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - PAD.t - PAD.b);
    const pts = days.map((d, i) => `${x(i).toFixed(1)},${y(d.saldo).toFixed(1)}`);
    const path = `M${pts.join("L")}`;
    const area = `${path}L${x(days.length - 1)},${y(yMin)}L${x(0)},${y(yMin)}Z`;
    const minIdx = vals.indexOf(Math.min(...vals));
    return { ticks, x, y, path, area, minIdx };
  }, [days]);

  const h = hover !== null ? days[hover] : null;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label="Saldo projetado nos próximos 21 dias"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (days.length - 1));
          setHover(Math.max(0, Math.min(days.length - 1, i)));
        }}
      >
        <defs>
          <linearGradient id="fc" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--faint)" : "var(--border)"} strokeDasharray={t === 0 ? "" : "3 3"} />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" className="fill-[var(--faint)] text-[10px]">
              {short(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) =>
          i % 7 === 0 || i === days.length - 1 ? (
            <text key={d.date} x={x(i)} y={H - 8} textAnchor="middle" className="fill-[var(--faint)] text-[10px]">
              {i === 0 ? "hoje" : fmtDate(d.date).slice(0, 5)}
            </text>
          ) : null,
        )}
        <path d={area} fill="url(#fc)" />
        <path d={path} fill="none" stroke="var(--brand)" strokeWidth={2} strokeLinejoin="round" />
        <circle cx={x(minIdx)} cy={y(days[minIdx].saldo)} r={4} fill="var(--surface)" stroke="var(--brand)" strokeWidth={2} />
        <text x={x(minIdx)} y={y(days[minIdx].saldo) + 18} textAnchor="middle" className="fill-[var(--muted)] text-[10px] font-medium">
          mínimo {short(days[minIdx].saldo)}
        </text>
        {h && hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--faint)" />
            <circle cx={x(hover)} cy={y(h.saldo)} r={4} fill="var(--brand)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-md"
          style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > days.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
        >
          <div className="font-medium">{hover === 0 ? "Hoje" : fmtDate(h.date)}</div>
          <div className="num mt-1 flex justify-between gap-4 text-muted">
            Saldo <span className="font-semibold text-ink">{brl(h.saldo)}</span>
          </div>
          {h.entradas > 0 && <div className="num flex justify-between gap-4 text-muted">Entradas <span>{brl(h.entradas)}</span></div>}
          {h.saidas > 0 && <div className="num flex justify-between gap-4 text-muted">Saídas <span>−{brl(h.saidas)}</span></div>}
        </div>
      )}
    </div>
  );
}

"use client";

import { Activity, BarChart3, FileText, Inbox, Landmark, LayoutDashboard, ShoppingCart, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cx } from "./ui";

const NAV = [
  { href: "/hoje", label: "Hoje", icon: LayoutDashboard },
  { href: "/inbox", label: "Inbox", icon: Inbox, badge: "inbox" },
  { href: "/vendas", label: "Vendas", icon: ShoppingCart },
  { href: "/financeiro", label: "Financeiro", icon: Landmark },
  { href: "/fiscal", label: "Fiscal", icon: FileText },
  { href: "/cadastros", label: "Cadastros", icon: Users },
  { href: "/relatorios", label: "Relatórios", icon: BarChart3 },
] as const;

export function Sidebar({ inboxCount, footer }: { inboxCount: ReactNode; footer?: ReactNode }) {
  const path = usePathname();
  const link = (href: string, label: string, Icon: typeof Inbox, badge?: ReactNode) => {
    const active = path === href || path.startsWith(href + "/");
    return (
      <Link
        key={href}
        href={href}
        className={cx(
          "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm",
          active ? "bg-brand-soft font-medium text-brand" : "text-muted hover:bg-surface-2 hover:text-ink",
        )}
      >
        <Icon className="size-4" />
        <span className="flex-1">{label}</span>
        {badge}
      </Link>
    );
  };
  return (
    <nav className="flex h-full w-56 shrink-0 flex-col border-r border-line bg-surface px-3 py-4">
      <Link href="/hoje" className="mb-6 flex items-center gap-2 px-2">
        <div className="grid size-7 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white">O</div>
        <div>
          <div className="text-sm leading-tight font-semibold">Orbe</div>
          <div className="text-[10px] leading-tight text-faint">ERP AI-first</div>
        </div>
      </Link>
      <div className="space-y-0.5">{NAV.map((n) => link(n.href, n.label, n.icon, "badge" in n ? inboxCount : undefined))}</div>
      <div className="mt-6 mb-1 px-2.5 text-[10px] font-medium tracking-wider text-faint uppercase">Agentes</div>
      {link("/atividade", "Atividade", Activity)}
      <div className="mt-auto">{footer}</div>
    </nav>
  );
}

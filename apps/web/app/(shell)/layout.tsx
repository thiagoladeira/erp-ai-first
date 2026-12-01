import { connection } from "next/server";
import { Suspense } from "react";
import { ActionProvider } from "@/components/action-provider";
import { CommandBar } from "@/components/command-palette";
import { Copilot } from "@/components/copilot";
import { ResetButton } from "@/components/reset-button";
import { Sidebar } from "@/components/sidebar";
import { getDb } from "@/lib/db";
import { fmtDateLong, today } from "@/lib/core/dates";
import { company, listInbox } from "@/lib/core/repo";

async function InboxCount() {
  await connection();
  const n = listInbox(getDb()).length;
  return n ? <span className="rounded-full bg-neg px-1.5 text-[10px] font-semibold text-white">{n}</span> : null;
}

async function CompanyInfo() {
  await connection();
  const c = company(getDb());
  return (
    <div className="text-right leading-tight">
      <div className="text-sm font-medium">{c.trade_name}</div>
      <div className="text-[11px] text-faint">
        {c.regime} · {fmtDateLong(today())}
      </div>
    </div>
  );
}

export default function ShellLayout({ children }: LayoutProps<"/">) {
  return (
    <ActionProvider>
      <div className="flex h-full">
        <Sidebar
          inboxCount={
            <Suspense fallback={null}>
              <InboxCount />
            </Suspense>
          }
          footer={<ResetButton />}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-4 border-b border-line bg-surface px-6 py-2.5">
            <CommandBar />
            <Suspense fallback={null}>
              <CompanyInfo />
            </Suspense>
          </header>
          <main className="flex-1 overflow-y-auto px-6 py-6">{children}</main>
        </div>
        <Copilot />
      </div>
    </ActionProvider>
  );
}

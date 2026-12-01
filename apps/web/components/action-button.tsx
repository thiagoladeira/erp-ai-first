"use client";

import type { ReactNode } from "react";
import { useActions } from "./action-provider";
import { btn } from "./ui";

/** Botão de ação manual: abre o MESMO cartão de confirmação usado pelo Copiloto. */
export function ActionButton({
  action,
  input,
  children,
  variant = "small",
}: {
  action: string;
  input: unknown;
  children: ReactNode;
  variant?: keyof typeof btn;
}) {
  const { openAction } = useActions();
  return (
    <button className={btn[variant]} onClick={() => openAction(action, input)}>
      {children}
    </button>
  );
}

export function AskButton({ prompt, children, variant = "secondary" }: { prompt: string; children: ReactNode; variant?: keyof typeof btn }) {
  return (
    <button className={btn[variant]} onClick={() => window.dispatchEvent(new CustomEvent("copilot:ask", { detail: prompt }))}>
      {children}
    </button>
  );
}

"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { postJson, useActions } from "./action-provider";
import { btn } from "./ui";

export function ResetButton() {
  const { refresh, toast } = useActions();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={btn.ghost + " w-full justify-start text-xs"}
      disabled={busy}
      onClick={async () => {
        if (!confirm("Reiniciar a demonstração? Todos os dados voltam ao estado inicial.")) return;
        setBusy(true);
        await postJson("/api/reset", {});
        setBusy(false);
        toast("ok", "Demonstração reiniciada");
        refresh();
      }}
    >
      <RotateCcw className="size-3.5" /> Reiniciar demonstração
    </button>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Icon } from "@/lib/icons";
import { BuiltInScope } from "../settings-hotkeys";

/**
 * Gráficos → Atalhos de teclado (keyboard button or Shift+/): every command
 * of the charts, searchable, editable right here, and the shortcuts you
 * created. Same list as Configurações → Atalhos de teclado.
 */
export function ChartHotkeysSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={open}>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-3xl">
        <div className="flex flex-col gap-3 border-b px-5 pt-5 pb-4">
          <div className="flex items-center gap-2">
            <Icon className="size-5" name="IconKeyboard" />
            <SheetTitle className="font-semibold text-lg">
              Atalhos de teclado
            </SheetTitle>
          </div>
          <SheetDescription className="text-sm">
            Funcionam só na aba Gráficos. Clique numa tecla para trocar, use
            “Padrão” para voltar à original ou crie os seus.
          </SheetDescription>
          <div className="flex items-center gap-2 rounded-lg border px-2.5">
            <Icon
              className="size-4 text-muted-foreground"
              name="IconSearchMenu"
            />
            <input
              aria-label="Buscar atalho"
              className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar atalho (zoom, fibonacci, alerta…)"
              value={query}
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <BuiltInScope
            header={false}
            q={query.trim().toLowerCase()}
            scope="charts"
          />
        </div>
        <div className="border-t px-5 py-3 text-right">
          <Link
            className="text-muted-foreground text-xs hover:text-foreground"
            href="/configuracoes#atalhos-de-teclado"
          >
            Todos os atalhos do app em Configurações →
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}

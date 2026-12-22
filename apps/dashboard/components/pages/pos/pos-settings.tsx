"use client";

import { useState } from "react";
import { usePos } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { PosApiSettings } from "./pos-api";
import { type PosPerm, useCan } from "./pos-auth";
import { CompaniesSettings } from "./pos-company";
import { PosSettingsCard } from "./pos-general";
import { MaltaCompliance } from "./pos-malta";
import { PrintersCard } from "./pos-printers";
import { ReceiptDesigner } from "./pos-receipt-designer";
import { UsersCard } from "./pos-users";

type Section =
  | "users"
  | "companies"
  | "receipt"
  | "printers"
  | "general"
  | "malta"
  | "api";

const SECTIONS: { id: Section; label: string; perm: PosPerm }[] = [
  { id: "users", label: "Usuários", perm: "users" },
  { id: "companies", label: "Empresas", perm: "users" },
  { id: "receipt", label: "Recibo e fatura", perm: "settings" },
  { id: "printers", label: "Impressoras", perm: "settings" },
  { id: "general", label: "Pagamentos", perm: "settings" },
  { id: "malta", label: "Malta (MTCA)", perm: "settings" },
  { id: "api", label: "API", perm: "settings" },
];

export function SettingsView() {
  const data = usePos();
  const can = useCan();
  const sections = SECTIONS.filter((s) => can(s.perm));
  const [picked, setSection] = useState<Section | null>(null);
  const section = picked ?? sections[0]?.id ?? "printers";
  return (
    <div className="flex w-full flex-col gap-4 p-3 pb-8 sm:p-4 lg:p-6">
      <div className="flex max-w-full gap-1 self-start overflow-x-auto rounded-full bg-muted p-1 [scrollbar-width:none]">
        {sections.map((s) => (
          <button
            className={cn(
              "shrink-0 rounded-full px-3.5 py-1.5 text-sm",
              section === s.id
                ? "bg-background shadow-sm"
                : "text-muted-foreground"
            )}
            key={s.id}
            onClick={() => setSection(s.id)}
            type="button"
          >
            {s.label}
          </button>
        ))}
      </div>
      {section === "users" ? (
        <div className="w-full max-w-4xl">
          <UsersCard />
        </div>
      ) : null}
      {section === "companies" ? (
        <div className="w-full max-w-4xl">
          <CompaniesSettings />
        </div>
      ) : null}
      {section === "receipt" ? <ReceiptDesigner /> : null}
      {section === "malta" ? <MaltaCompliance /> : null}
      {section === "api" ? <PosApiSettings /> : null}
      {section === "printers" ? (
        <div className="w-full max-w-4xl">
          <PrintersCard />
        </div>
      ) : null}
      {section === "general" ? (
        <div className="w-full max-w-4xl">
          <PosSettingsCard settings={data.settings} />
        </div>
      ) : null}
    </div>
  );
}

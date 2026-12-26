"use client";

import Link from "next/link";
import { useState } from "react";
import { HrPage } from "@/components/pages/hr/hr-page";
import { ReservationsPage } from "@/components/pages/reservations/reservations-page";
import { TableoPage } from "@/components/pages/tableo-page";
import { ManageView } from "@/components/pages/pos/manage/manage-view";
import { PosGate } from "@/components/pages/pos/pos-auth";
import { WineMonitorView } from "@/components/pages/pos/pos-wine-monitor";
import { useCurrentCompany } from "@/lib/pos/store";
import { OpsPage } from "@/components/pages/ops/ops-page";
import { OverviewPage } from "@/components/pages/overview-page";
import { StaffReportPage } from "@/components/pages/staff-report-page";
import { Icon, type IconName } from "@/lib/icons";
import { cn } from "@/lib/utils";

/** POS opens its own full-screen page; the rest show inside the Dashboard. */
const VIEWS: {
  id: string;
  label: string;
  icon: IconName;
  href?: string;
  /** Only for bars that sell wine (Vinomad). */
  wine?: boolean;
}[] = [
  { id: "overview", label: "Visão geral", icon: "IconLayoutDashboard" },
  { id: "pos", label: "POS", icon: "IconCalculator", href: "/pos" },
  { id: "reservations", label: "Reservas", icon: "IconCalendar1" },
  { id: "tableo", label: "Tableo", icon: "IconCalendarClock" },
  { id: "staff", label: "Staff report", icon: "IconUserGroup" },
  { id: "hr", label: "Recursos Humanos", icon: "IconPeople" },
  { id: "ops", label: "Operações", icon: "IconArchive" },
  { id: "manage", label: "Gestão", icon: "IconArchive" },
  { id: "winemonitor", label: "Wine Monitor", icon: "IconBottle", wine: true },
];

const TAB =
  "flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm transition-colors";
const IDLE = "text-muted-foreground hover:bg-muted hover:text-foreground";

export default function Page() {
  const [picked, setView] = useState("overview");
  const bar = useCurrentCompany();
  const views = VIEWS.filter((v) => !v.wine || bar?.wine);
  // A bar without wine falls back to the overview
  const view = views.some((v) => v.id === picked) ? picked : "overview";
  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="flex w-max max-w-full gap-1 overflow-x-auto rounded-full border bg-card p-1">
        {views.map((v) =>
          v.href ? (
            <Link className={cn(TAB, IDLE)} href={v.href} key={v.id}>
              <Icon className="size-4" name={v.icon} />
              {v.label}
            </Link>
          ) : (
          <button
            className={cn(
              TAB,
              view === v.id ? "bg-foreground text-background" : IDLE
            )}
            key={v.id}
            onClick={() => setView(v.id)}
            type="button"
          >
            <Icon className="size-4" name={v.icon} />
            {v.label}
          </button>
          )
        )}
      </div>
      {view === "overview" ? <OverviewPage /> : null}
      {view === "reservations" ? <ReservationsPage /> : null}
      {view === "tableo" ? <TableoPage /> : null}
      {view === "staff" ? <StaffReportPage /> : null}
      {view === "hr" ? <HrPage /> : null}
      {view === "ops" ? <OpsPage /> : null}
      {view === "manage" ? (
        <PosGate>
          <ManageView />
        </PosGate>
      ) : null}
      {view === "winemonitor" ? (
        <PosGate>
          <WineMonitorView />
        </PosGate>
      ) : null}
    </div>
  );
}

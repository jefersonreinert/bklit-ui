import type { Metadata } from "next";
import { LightspeedReport } from "@/components/pages/report/lightspeed-report";

export const metadata: Metadata = {
  title: "Relatório de vendas",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <LightspeedReport />;
}

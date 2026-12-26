import type { Metadata } from "next";
import { RibsSite } from "@/components/pages/site/ribs-site";

export const metadata: Metadata = {
  title: { absolute: "Ribs House by The Brew — Slow-Cooked Ribs, Naxxar" },
  description: "Pork ribs marinated in house beer and slow-cooked for 12 hours, steaks, house beers and cocktails in Naxxar, Malta.",
};

export default function Page() {
  return <RibsSite />;
}

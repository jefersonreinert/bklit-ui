import type { Metadata } from "next";
import { BrewSite } from "@/components/pages/site/brew-site";

export const metadata: Metadata = {
  title: { absolute: "The Brew — Craft Brewery & Grill, Sliema" },
  description: "House beers, a grill, cocktails and a library of gins in Sliema, Malta.",
};

export default function Page() {
  return <BrewSite />;
}

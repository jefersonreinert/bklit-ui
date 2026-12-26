import "./globals.css";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/dashboard/app-shell";
import { ConvexSync } from "@/components/dashboard/convex-sync";
import { GoogleHandoff } from "@/components/dashboard/google-handoff";
import { NotesDesktopBridge } from "@/components/dashboard/notes-desktop-bridge";
import { PanelOnly } from "@/components/dashboard/panel-only";
import { UpdateChecker } from "@/components/dashboard/update-checker";
import { ThemeProvider } from "@/components/theme-provider";
import { TitleTooltips } from "@/components/title-tooltips";
import { PreferencesBoot } from "@/lib/preferences";
import { cn } from "@/lib/utils";

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  title: {
    default: "Casa Brasa — Dashboard",
    template: "%s · Casa Brasa",
  },
  description:
    "Dashboard de gestão do restaurante: finanças, recursos humanos, cardápio e documentos — construído com Bklit UI.",
  // Home Screen app: full screen, no Safari toolbars
  appleWebApp: {
    capable: true,
    title: "Casa Brasa",
    statusBarStyle: "black-translucent",
  },
  // The API serves the icon uploaded in Configurações (static build: default)
  icons: {
    apple:
      process.env.STATIC_EXPORT === "1"
        ? `${base}/icons/icon-180.png`
        : `${base}/api/brand/icon/?size=180`,
  },
  formatDetection: { telephone: false },
  // Older iOS versions still look for Apple's original tag
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // No automatic zoom when a field gets focus on the iPhone
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#141413",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      className={cn(GeistSans.variable, GeistMono.variable)}
      lang="pt-BR"
      suppressHydrationWarning
    >
      <body className="relative isolate">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          themes={["dark", "beige", "light"]}
        >
          <PreferencesBoot />
          <PanelOnly>
            <UpdateChecker />
            <ConvexSync />
            <NotesDesktopBridge />
            <GoogleHandoff />
          </PanelOnly>
          <TitleTooltips />
          <div
            aria-hidden="true"
            className="ambient-glow pointer-events-none fixed inset-0 -z-10"
          />
          <AppShell>{children}</AppShell>
        </ThemeProvider>
      </body>
    </html>
  );
}

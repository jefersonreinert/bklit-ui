"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/dashboard/error-screen";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  return (
    <html className="dark" lang="pt">
      <body>
        <ErrorScreen error={error} />
      </body>
    </html>
  );
}

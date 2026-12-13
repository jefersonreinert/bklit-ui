"use client";

import { ErrorScreen } from "@/components/dashboard/error-screen";

export default function PageError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorScreen {...props} />;
}

"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { applyRemotePine, setPinePusher } from "@/lib/markets/pine";

/**
 * Keeps the Pine scripts the same on every device: this device's edits go
 * to the server right away, the server's (other devices) come back and are
 * merged by date (lib/markets/pine.ts mergePine).
 */
export function PineSync() {
  const remote = useQuery(api.pinescripts.list);
  const save = useMutation(api.pinescripts.save);

  useEffect(() => {
    setPinePusher((row) => {
      save(row).catch(() => {
        // offline or signed out: the next merge sends it again
      });
    });
    return () => setPinePusher(null);
  }, [save]);

  useEffect(() => {
    if (remote) {
      applyRemotePine(remote);
    }
  }, [remote]);

  return null;
}

"use client";

import { useMutation, useQuery } from "convex/react";
import { Component, type ReactNode, useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { applyRemotePine, setPinePusher } from "@/lib/markets/pine";

/**
 * Keeps the Pine scripts the same on every device: this device's edits go
 * to the server right away, the server's (other devices) come back and are
 * merged by date (lib/markets/pine.ts mergePine). Without the panel token
 * the server answers null and the scripts stay on this device.
 */
function Sync() {
  const remote = useQuery(api.pinescripts.list);
  const save = useMutation(api.pinescripts.save);
  const online = Array.isArray(remote);

  useEffect(() => {
    if (!online) {
      return;
    }
    setPinePusher((row) => {
      save(row).catch(() => {
        // offline: the next merge sends it again
      });
    });
    return () => setPinePusher(null);
  }, [save, online]);

  useEffect(() => {
    if (remote) {
      applyRemotePine(remote);
    }
  }, [remote]);

  return null;
}

/** A sync failure must never take the chart down. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function PineSync() {
  return (
    <Guard>
      <Sync />
    </Guard>
  );
}

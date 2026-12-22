"use client";

import { useQueries } from "convex/react";
import {
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
  getFunctionName,
} from "convex/server";
import { useMemo, useRef } from "react";

/**
 * useQuery for live data that changes all the time (prices): a run that
 * fails (e.g. "Function execution timed out" while the local database is
 * busy with a build or a backup) keeps the last good value instead of
 * throwing the error onto the page. The next change brings fresh data.
 */
export function useSoftQuery<Q extends FunctionReference<"query">>(
  query: Q,
  args: FunctionArgs<Q> | "skip"
): FunctionReturnType<Q> | undefined {
  // The queries object must stay the same between renders (a new one
  // re-subscribes on every render); the key stands for the arguments.
  const key =
    args === "skip" ? "" : `${getFunctionName(query)}:${JSON.stringify(args)}`;
  const latest = useRef({ query, args });
  latest.current = { query, args };
  const queries = useMemo((): Parameters<typeof useQueries>[0] => {
    const { query: q, args: a } = latest.current;
    return key && a !== "skip" ? { value: { query: q, args: a } } : {};
  }, [key]);
  const res = useQueries(queries) as {
    value?: FunctionReturnType<Q> | Error;
  };
  // Different arguments: forget the old value
  const last = useRef<FunctionReturnType<Q> | undefined>(undefined);
  const lastKey = useRef(key);
  if (lastKey.current !== key) {
    lastKey.current = key;
    last.current = undefined;
  }
  const value = res.value;
  if (value instanceof Error) {
    return last.current;
  }
  if (value !== undefined) {
    last.current = value;
  }
  return value;
}

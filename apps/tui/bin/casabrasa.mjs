#!/usr/bin/env node
// `casabrasa`: runs the TypeScript sources through tsx (no build step).
import { register } from "tsx/esm/api";

register();
await import("../src/index.tsx");

#!/usr/bin/env node
// `notas`: the Casa Brasa notes from the terminal (needs the desktop app open).
import { register } from "tsx/esm/api";

register();
await import("../src/notas-cli.ts");

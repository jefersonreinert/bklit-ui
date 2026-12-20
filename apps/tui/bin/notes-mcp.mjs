#!/usr/bin/env node
// MCP server with the Casa Brasa notes tools (for Claude Code). stdout is the
// MCP channel: nothing else may print to it.
import { register } from "tsx/esm/api";

register();
await import("../src/notes-mcp.ts");

/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { render } from "ink";
import { App } from "./app.tsx";

// Full-screen: use the terminal's alternate screen, give it back on exit
const enter = "\x1b[?1049h\x1b[H\x1b[2J";
const leave = "\x1b[?1049l";

if (!process.stdout.isTTY) {
  console.error("O casabrasa precisa de um terminal interativo.");
  process.exit(1);
}

process.title = "Casa Brasa";
process.stdout.write(enter);
const restore = () => process.stdout.write(leave);
process.on("exit", restore);

const app = render(<App />, { exitOnCtrlC: false });
await app.waitUntilExit();
restore();
process.exit(0);

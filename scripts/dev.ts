import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children: ChildProcess[] = [];
let shuttingDown = false;

function shutdown(code = 0): void {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }

  setTimeout(() => process.exit(code), 300).unref();
}

function start(name: string, entry: string, args: string[] = []): ChildProcess {
  const child = spawn(process.execPath, [entry, ...args], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });

  child.on("error", (error: Error) => {
    console.error(`[tally] could not start ${name}:`, error);
    shutdown(1);
  });

  child.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
    if (shuttingDown) return;

    console.log(
      `[tally] ${name} stopped (${signal ?? `code ${code}`}). Closing the other process.`,
    );
    shutdown(code ?? 1);
  });

  children.push(child);
  return child;
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start("api", path.join(root, "server", "index.ts"));
start(
  "vite",
  path.join(root, "node_modules", "vite", "bin", "vite.js"),
  process.argv.slice(2),
);

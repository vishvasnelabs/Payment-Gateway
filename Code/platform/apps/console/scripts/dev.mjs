// One command, two processes: the BFF (holds the key) and Vite (serves the UI).
import { spawn } from "node:child_process";

const run = (cmd, args) => {
  const p = spawn(cmd, args, { stdio: "inherit", shell: false });
  p.on("exit", (code) => { if (code) process.exit(code ?? 1); });
  return p;
};

const hasKey = Boolean(process.env.PLATFORM_API_URL && process.env.PLATFORM_API_KEY);
console.log(`\n  Nelabs console — source=${hasKey ? "live" : "demo"}`);
console.log(`  open http://localhost:5273\n`);

run("npx", ["tsx", "server/index.ts"]);
setTimeout(() => run("npx", ["vite"]), 700);

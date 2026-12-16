// Starts the local AI model server (Ollama) in the background if it is installed and not
// already running, so `npm run dev` is the only command needed. Never fails the dev start.
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const host = process.env.OLLAMA_HOST || "http://localhost:11434";

async function running() {
  try {
    const r = await fetch(`${host}/api/version`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

function findOllama() {
  const local = path.join(homedir(), ".local", "bin", "ollama");
  if (existsSync(local)) return local;
  try {
    return execFileSync("which", ["ollama"], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

if (await running()) {
  console.log("Local AI model: already running.");
} else {
  const bin = findOllama();
  if (!bin) {
    console.log("Local AI model: Ollama not installed, skipping (Gemini or rules will explain).");
  } else {
    const child = spawn(bin, ["serve"], { detached: true, stdio: "ignore" });
    child.unref();
    for (let i = 0; i < 20 && !(await running()); i++) await new Promise((r) => setTimeout(r, 250));
    console.log((await running()) ? "Local AI model: started." : "Local AI model: could not start (Gemini or rules will explain).");
  }
}

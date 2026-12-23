#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("Usage: kiara-visualizer [snapshot.kiara.json] [--no-open]");
  process.exit(0);
}
const files = args.filter((arg) => !arg.startsWith("--"));
if (files.length > 1 || args.some((arg) => arg.startsWith("--") && arg !== "--no-open")) {
  console.error("Usage: kiara-visualizer [snapshot.kiara.json] [--no-open]");
  process.exit(1);
}

let snapshot;
if (files[0] !== undefined) {
  try {
    snapshot = await readFile(files[0], "utf8");
    JSON.parse(snapshot);
  } catch (error) {
    console.error(`Cannot read snapshot: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
const token = randomBytes(24).toString("hex");
const root = fileURLToPath(new URL("../dist/", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

const server = createServer(async (req, res) => {
  const address = server.address();
  if (address === null || typeof address === "string" ||
      req.headers.host !== `127.0.0.1:${address.port}` || req.method !== "GET") {
    res.writeHead(403).end("Forbidden");
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  const pathname = new URL(req.url ?? "/", `http://127.0.0.1:${address.port}`).pathname;
  if (pathname === `/__kiara_snapshot__/${token}` && snapshot !== undefined) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(snapshot);
    return;
  }
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  if (relative !== "index.html" && !/^assets\/[a-zA-Z0-9._-]+\.(js|css)$/.test(relative)) {
    res.writeHead(404).end("Not found");
    return;
  }
  try {
    const body = await readFile(path.join(root, relative));
    res.setHeader("Content-Type", types[path.extname(relative)] ?? "application/octet-stream");
    res.end(body);
  } catch (error) {
    console.error(`Cannot serve visualizer: ${error instanceof Error ? error.message : String(error)}`);
    res.writeHead(500).end("Visualizer asset unavailable");
  }
});

server.on("error", (error) => {
  console.error(`Cannot start visualizer: ${error.message}`);
  process.exitCode = 1;
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Cannot determine server address.");
  const url = `http://127.0.0.1:${address.port}/${snapshot === undefined ? "" : `#snapshot=${token}`}`;
  console.log(`Kiara Data Visualizer: ${url}\nPress Ctrl+C to stop.`);
  if (!args.includes("--no-open")) {
    const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "rundll32" : "xdg-open";
    const commandArgs = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
    const child = spawn(command, commandArgs, { stdio: "ignore" });
    child.on("error", (error) => console.error(`Could not open browser: ${error.message}. Open the URL above.`));
  }
});

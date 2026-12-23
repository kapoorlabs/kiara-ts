import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { test, expect } from "@playwright/test";

const root = process.cwd();
const distRoot = path.join(root, "apps", "kiara-visualizer", "dist");

function contentType(filePath: string): string {
  if (filePath.endsWith(".html")) {
    return "text/html; charset=utf-8";
  }
  if (filePath.endsWith(".js")) {
    return "text/javascript; charset=utf-8";
  }
  if (filePath.endsWith(".css")) {
    return "text/css; charset=utf-8";
  }
  if (filePath.endsWith(".json")) {
    return "application/json; charset=utf-8";
  }
  return "text/plain; charset=utf-8";
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requested = req.url ?? "/";
  const requestedUrl = new URL(requested, "http://127.0.0.1");
  const normalized = path
    .normalize(requestedUrl.pathname)
    .replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = path.join(distRoot, normalized === "/" ? "index.html" : normalized);

  try {
    const body = await readFile(filePath);
    res.statusCode = 200;
    res.setHeader("content-type", contentType(filePath));
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end("Not Found");
  }
}

async function startServer(baseUrl: { value: string }): Promise<ReturnType<typeof createServer>> {
  const server = createServer((req, res) => {
    void handleRequest(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Could not resolve HTTP test server address.");
  }
  baseUrl.value = `http://127.0.0.1:${address.port}`;
  return server;
}

test("visualizer renders the trie explorer shell and trie nodes", async ({ page }) => {
  const baseUrl = { value: "" };
  const server = await startServer(baseUrl);

  try {
    await page.goto(`${baseUrl.value}/`);

    await expect(page).toHaveTitle(/Kiara Data Visualizer/i);
    await expect(page.locator("h1.kdv-title")).toHaveText("Kiara Data Visualizer");
    await expect(page.locator(".kdv-store-name")).toHaveText("Sci-Fi Library");
    await expect(page.locator(".kdv-store-count")).toHaveText("· 16 rows");

    // Trie nodes are rendered as SVG circles; assert on DOM attachment, not visibility.
    await page.waitForFunction(() => document.querySelectorAll("svg circle").length > 0);
    const circleCount = await page.locator("svg circle").count();
    expect(circleCount).toBeGreaterThan(0);

    // Filters pane starts collapsed-list with no rows; stats show the full store.
    await expect(page.locator(".kdv-stat-chip").nth(0)).toHaveText(/16/);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
});

test("text filters preserve input case and update validation and matches", async ({ page }) => {
  const baseUrl = { value: "" };
  const server = await startServer(baseUrl);

  try {
    await page.goto(`${baseUrl.value}/`);
    await page.getByRole("button", { name: "Add condition" }).click();
    await page.getByLabel("Filter attribute").selectOption("themes");
    await page.getByLabel("Operator").selectOption("CONTAINS_EITHER");

    const input = page.getByLabel("Value");
    const error = page.locator(".kdv-filter-card .kdv-field-error");
    await expect(input).toHaveAttribute("autocapitalize", "off");
    await expect(input).toHaveAttribute("autocorrect", "off");
    await expect(input).toHaveAttribute("spellcheck", "false");
    await expect(error).toBeVisible();
    await input.pressSequentially("art");
    await expect(input).toHaveValue("art");
    await expect(error).toBeHidden();
    await expect(page.locator(".kdv-stat-chip").nth(1)).toHaveText(/1\s*matching/);
    await expect(page.locator(".kdv-node-key", { hasText: "Count Zero" })).toHaveCount(1);

    await input.fill("Art");
    await expect(input).toHaveValue("Art");
    await expect(page.locator(".kdv-stat-chip").nth(1)).toHaveText(/0\s*matching/);
    await input.fill("");
    await expect(error).toBeVisible();
    await input.fill("art");
    await expect(error).toBeHidden();
    await expect(page.locator(".kdv-stat-chip").nth(1)).toHaveText(/1\s*matching/);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
});

test("filtering by year updates stats and prunes the trie in real time", async ({ page }) => {
  const baseUrl = { value: "" };
  const server = await startServer(baseUrl);

  try {
    await page.goto(`${baseUrl.value}/`);
    await page.waitForFunction(() => document.querySelectorAll("svg circle").length > 0);

    await page.getByRole("button", { name: "Add condition" }).click();
    await page.getByLabel("Filter attribute").selectOption("year");
    await page.getByLabel("Operator").selectOption("EQUAL");
    await page.getByLabel("Value").fill("1984");

    // Debounced refresh (~200ms): the matching chip drops from 16 to 1 (Neuromancer).
    await expect
      .poll(async () => page.locator(".kdv-stat-chip").nth(1).innerText(), { timeout: 5_000 })
      .toMatch(/^\s*1\s/);
    await expect(page.locator(".kdv-stat-chip").nth(0)).toHaveText(/16/);

    // The trie pruned to the single matching branch: far fewer nodes than the full trie.
    await expect(page.locator("g.kdv-node")).toHaveCount(6);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
});

test("canvas fills the viewport and draws the trie top down", async ({ page }) => {
  const baseUrl = { value: "" };
  const server = await startServer(baseUrl);

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${baseUrl.value}/`);
    await expect(page.locator("g.kdv-node")).toHaveCount(61);

    const geometry = await page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>("svg.kdv-canvas")!;
      const canvas = svg.getBoundingClientRect();
      const nodes = [...document.querySelectorAll<SVGGElement>("g.kdv-node")];
      const root = nodes[0]!.getBoundingClientRect();
      const child = nodes[1]!.getBoundingClientRect();
      return {
        canvasBottom: canvas.bottom,
        canvasHeight: canvas.height,
        rootX: root.x + root.width / 2,
        canvasCenter: canvas.x + canvas.width / 2,
        rootY: root.y,
        childY: child.y,
        viewportHeight: window.innerHeight,
      };
    });

    expect(geometry.canvasBottom).toBeCloseTo(geometry.viewportHeight, 0);
    expect(geometry.canvasHeight).toBeGreaterThan(geometry.viewportHeight - 80);
    expect(geometry.rootX).toBeCloseTo(geometry.canvasCenter, 0);
    expect(geometry.childY).toBeGreaterThan(geometry.rootY);

    await page.getByRole("button", { name: "Fit trie to view" }).click();
    const bounds = await page.evaluate(() => {
      const canvas = document.querySelector("svg.kdv-canvas")!.getBoundingClientRect();
      const nodes = [...document.querySelectorAll("g.kdv-node")].map((node) =>
        node.getBoundingClientRect(),
      );
      return {
        left: Math.min(...nodes.map((node) => node.left)) - canvas.left,
        right: canvas.right - Math.max(...nodes.map((node) => node.right)),
      };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeGreaterThanOrEqual(0);

    await page.setViewportSize({ width: 1280, height: 600 });
    await expect.poll(() => page.locator("svg.kdv-canvas").evaluate(
      (svg) => svg.getBoundingClientRect().bottom,
    )).toBeCloseTo(600, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
});

test("labeled level guides follow the trie when panning, zooming and changing stores", async ({ page }) => {
  const baseUrl = { value: "" };
  const server = await startServer(baseUrl);

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${baseUrl.value}/`);
    const labels = page.locator(".kdv-level-label");
    await expect(labels).toHaveText(["genre", "author", "year", "title", "themes"]);
    await expect(page.locator(".kdv-legend")).toHaveCount(0);

    const alignment = () => page.evaluate(() => {
      const guide = document.querySelector(".kdv-level")!.getBoundingClientRect();
      const circles = [...document.querySelectorAll("g.kdv-node circle")];
      const root = circles[0]!.getBoundingClientRect();
      const child = circles[1]!.getBoundingClientRect();
      return {
        guideY: guide.top,
        midpoint: (root.top + root.height / 2 + child.top + child.height / 2) / 2,
      };
    });

    let positions = await alignment();
    expect(positions.guideY).toBeCloseTo(positions.midpoint, 0);

    await page.getByRole("button", { name: "Zoom in" }).click();
    positions = await alignment();
    expect(positions.guideY).toBeCloseTo(positions.midpoint, 0);
    const beforePan = positions.guideY;
    const canvas = (await page.locator("svg.kdv-canvas").boundingBox())!;
    await page.mouse.move(canvas.x + canvas.width - 30, canvas.y + 30);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width - 30, canvas.y + 80, { steps: 4 });
    await page.mouse.up();
    positions = await alignment();
    expect(positions.guideY - beforePan).toBeCloseTo(50, 0);
    expect(positions.guideY).toBeCloseTo(positions.midpoint, 0);

    await page.getByLabel("Sample dataset").selectOption("Mission Log");
    await expect(labels).toHaveText(["agency", "decade", "mission", "crew"]);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
});

test("local CLI opens the requested snapshot without exposing it without the token", async ({ page }, testInfo) => {
  const file = testInfo.outputPath("store.json");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({
    format: "kiara-visualizer-snapshot", version: 2, name: "My private store",
    normalizationProfile: "native",
    fields: [{ name: "title", kind: "text", caseInsensitive: true }],
    rows: [{ title: "Special item" }],
  }));
  const cli = spawn(process.execPath, ["apps/kiara-visualizer/bin/kiara-visualizer.mjs", file, "--no-open"]);
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let output = "";
      const timeout = setTimeout(() => reject(new Error("CLI did not start")), 10_000);
      cli.on("error", reject);
      cli.on("exit", (code) => reject(new Error(`CLI exited unexpectedly: ${code}`)));
      cli.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        const match = /http:\/\/127\.0\.0\.1:\d+\/#snapshot=[a-f0-9]+/.exec(output);
        if (match !== null) {
          clearTimeout(timeout);
          resolve(match[0]);
        }
      });

      cli.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    });
    const target = new URL(url);
    const token = new URLSearchParams(target.hash.slice(1)).get("snapshot")!;
    const denied = await page.request.get(`${target.origin}/__kiara_snapshot__/wrong-token`);
    expect(denied.status()).toBe(404);
    const loaded = await page.request.get(`${target.origin}/__kiara_snapshot__/${token}`);
    expect(loaded.status()).toBe(200);
    await page.goto(url);
    await expect(page.locator(".kdv-store-name")).toHaveText("My private store");
    await expect(page.locator(".kdv-node-key", { hasText: "special item" })).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
  } finally {
    cli.kill();
  }
});

test("snapshot import reports invalid data and supports export after a successful import", async ({ page }) => {
  const baseUrl = { value: "" };
  const server = await startServer(baseUrl);
  try {
    await page.goto(`${baseUrl.value}/`);
    const input = page.locator('input[type="file"]');
    await input.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await expect(page.getByRole("alert")).toContainText("Import failed");
    const snapshot = {
      format: "kiara-visualizer-snapshot", version: 2, name: "Imported",
      normalizationProfile: "native",
      fields: [{ name: "title", kind: "text" }],
      rows: [{ title: "art" }],
    };
    await input.setInputFiles({ name: "valid.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(snapshot)) });
    await expect(page.locator(".kdv-store-name")).toHaveText("Imported");
    await expect(page.getByRole("alert")).toBeHidden();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export snapshot" }).click();
    const download = await downloadPromise;
    const downloaded = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(downloaded).toEqual(snapshot);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
});
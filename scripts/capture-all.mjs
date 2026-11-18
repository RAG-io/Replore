import fs from "node:fs";
import path from "node:path";

async function cdpRequest(ws, method, params = {}, id = 1) {
  return new Promise((resolve, reject) => {
    const handler = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.id === id) {
          ws.removeEventListener("message", handler);
          if (msg.error) reject(new Error(msg.error.message));
          else resolve(msg.result);
        }
      } catch {
        // ignore
      }
    };
    ws.addEventListener("message", handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function takeScreenshot(url, width, height, isMobile, outputPath) {
  console.log(`Navigating to ${url} (${width}x${height})...`);
  const targetRes = await fetch("http://localhost:9222/json/new", { method: "PUT" });
  const target = await targetRes.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);

  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));

  let reqId = 1;
  await cdpRequest(ws, "Page.enable", {}, reqId++);
  await cdpRequest(ws, "Network.enable", {}, reqId++);
  await cdpRequest(
    ws,
    "Emulation.setDeviceMetricsOverride",
    {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: isMobile,
    },
    reqId++
  );

  const loadPromise = new Promise((resolve) => {
    const handler = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.method === "Page.loadEventFired") {
          ws.removeEventListener("message", handler);
          resolve();
        }
      } catch {
        // ignore
      }
    };
    ws.addEventListener("message", handler);
  });

  await cdpRequest(ws, "Page.navigate", { url }, reqId++);
  await loadPromise;

  // Allow client hydration and data rendering to complete
  await new Promise((r) => setTimeout(r, 3500));

  const screenshot = await cdpRequest(
    ws,
    "Page.captureScreenshot",
    { format: "png" },
    reqId++
  );

  const buffer = Buffer.from(screenshot.data, "base64");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buffer);
  console.log(`Saved screenshot: ${outputPath} (${buffer.length} bytes)`);

  ws.close();
  await fetch(`http://localhost:9222/json/close/${target.id}`).catch(() => {});
}

async function main() {
  const routes = [
    { name: "app", path: "/app" },
    { name: "chat", path: "/facebook/react/chat" },
    { name: "files", path: "/facebook/react/files" },
    { name: "settings", path: "/settings" },
    { name: "pricing", path: "/pricing" },
    { name: "about", path: "/about" },
    { name: "overview", path: "/facebook/react" },
    { name: "diagram", path: "/facebook/react/diagram" },
  ];

  const artifactDir =
    process.argv[2] || process.env.REPLORE_SCREENSHOT_ARTIFACT_DIR || "";
  if (artifactDir) fs.mkdirSync(artifactDir, { recursive: true });

  for (const r of routes) {
    // 1440px desktop
    const file1440 = `docs/screenshots/${r.name}_1440.png`;
    await takeScreenshot(`http://localhost:3000${r.path}`, 1440, 900, false, file1440);
    if (artifactDir) fs.copyFileSync(file1440, path.join(artifactDir, `${r.name}_1440.png`));

    // 390px mobile
    const file390 = `docs/screenshots/${r.name}_390.png`;
    await takeScreenshot(`http://localhost:3000${r.path}`, 390, 844, true, file390);
    if (artifactDir) fs.copyFileSync(file390, path.join(artifactDir, `${r.name}_390.png`));
  }

  console.log("All screenshots captured successfully!");
}

main().catch(console.error);

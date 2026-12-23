import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function bundle(entry) {
  const result = await build({
    entryPoints: [path.join(root, "src", entry)],
    bundle: true,
    format: "iife",
    globalName: "_contentScriptGlobal",
    footer: { js: "_contentScriptGlobal.default()" },
    write: false,
  });
  return result.outputFiles[0].text;
}

const [bootScript, patchScript, outputScript] = await Promise.all([
  bundle("boot-loader.ts"),
  bundle("osd-monkey-patch.ts"),
  bundle("output-thread.ts"),
]);

function createPage() {
  const listeners = new Map();
  const timers = [];
  const messages = [];
  const window = {
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    dispatchEvent(event) {
      for (const handler of listeners.get(event.type) ?? []) handler(event);
    },
    requestAnimationFrame() {},
  };
  class Viewer {
    handlers = new Map();
    addHandler(type, handler) {
      this.handlers.set(type, handler);
    }
    isOpen() {
      return true;
    }
  }
  const proxy = {
    contentWindow: { postMessage: (message) => messages.push(message) },
    style: { display: "", setProperty(name, value) { this[name] = value; } },
  };
  const context = {
    window,
    document: { getElementById: () => proxy },
    Event: class { constructor(type) { this.type = type; } },
    performance: { now: () => 1 },
    console,
    setTimeout: (callback) => timers.push(callback),
  };
  return { window, Viewer, context, timers, messages, proxy };
}

test("captures an existing page viewer before starting output", async () => {
  const page = createPage();
  page.window.OpenSeadragon = { Viewer: page.Viewer };
  page.window.viewer = new page.Viewer();
  runInNewContext(patchScript, page.context);
  runInNewContext(outputScript, page.context);
  await Promise.resolve();
  assert.equal(page.window.__OSD_VIEWER__, page.window.viewer);
  assert.equal(page.messages[0]?.type, "requestframe");
});

test("keeps the input iframe visible when the viewer enters full-page mode", () => {
  const page = createPage();
  const viewer = new page.Viewer();
  page.window.__OSD_VIEWER__ = viewer;
  runInNewContext(outputScript, page.context);
  assert.equal(page.proxy.style.display, "");

  page.proxy.style.display = "none";
  viewer.handlers.get("full-page")({ fullPage: true });
  assert.equal(page.proxy.style.display, "block");
  assert.equal(page.messages[0]?.type, "requestframe");

  page.proxy.style.display = "";
  viewer.handlers.get("full-page")({ fullPage: false });
  assert.equal(page.proxy.style.display, "");
});

test("starts output when a later viewer is captured", async () => {
  const page = createPage();
  runInNewContext(outputScript, page.context);
  runInNewContext(patchScript, page.context);
  assert.equal(page.messages.length, 0);
  const originalIsOpen = page.Viewer.prototype.isOpen;
  page.window.OpenSeadragon = { Viewer: page.Viewer };
  page.timers.shift()();
  const viewer = new page.Viewer();
  assert.equal(viewer.isOpen(), true);
  await Promise.resolve();
  assert.equal(page.window.__OSD_VIEWER__, viewer);
  assert.equal(page.Viewer.prototype.isOpen, originalIsOpen);
  assert.equal(page.messages[0]?.type, "requestframe");
});

test("enables content and resources on HTTP and HTTPS websites", async () => {
  const manifest = JSON.parse(await readFile(path.join(root, "public", "manifest.json"), "utf8"));
  assert.ok(manifest.content_scripts[0].matches.includes("*://*/*"));
  assert.ok(manifest.web_accessible_resources[0].matches.includes("*://*/*"));
});

test("starts input and output only after a viewer is detected", () => {
  const elements = [];
  let onViewerReady;
  const window = {
    addEventListener(type, handler, options) {
      assert.equal(type, "spacemouse:viewer-ready");
      assert.equal(options.once, true);
      onViewerReady = handler;
    },
  };
  const document = {
    getElementsByTagName: () => [{ appendChild: (element) => elements.push(element) }],
    createElement: (tag) => ({
      tag,
      style: {},
      setAttribute(name, value) { this[name] = value; },
    }),
  };
  const chrome = { runtime: { getURL: (file) => `extension:${file}` } };

  runInNewContext(bootScript, { window, document, chrome });
  assert.deepEqual(elements.map((element) => element.src), ["extension:osd-monkey-patch.js"]);
  onViewerReady();
  assert.deepEqual(elements.map((element) => element.src), [
    "extension:osd-monkey-patch.js",
    "extension:input-thread.html",
    "extension:output-thread.js",
  ]);
});

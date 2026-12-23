import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function bundle(entry, footer) {
  const result = await build({
    entryPoints: [path.join(root, "src", entry)],
    bundle: true,
    format: "iife",
    globalName: "_contentScriptGlobal",
    footer: footer ? { js: "_contentScriptGlobal.default()" } : undefined,
    write: false,
  });
  return result.outputFiles[0].text;
}

function messageTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    dispatch(type, event) {
      for (const handler of listeners.get(type) ?? []) handler(event);
    },
  };
}

test("button 5 toggles saved zoom once per press without changing rotation or fullscreen", async () => {
  const [inputScript, outputScript] = await Promise.all([
    bundle("input-thread.ts", false),
    bundle("output-thread.ts", true),
  ]);
  const parent = messageTarget();
  const input = messageTarget();
  const storageListeners = [];
  const changes = [];
  const frames = [];
  let storedConfig;
  let scan;
  let time = 0;
  let fullscreenCalls = 0;
  const performance = { now: () => ++time };

  input.parent = parent;
  parent.postMessage = (data) => frames.push(data);
  parent.requestAnimationFrame = () => {};
  parent.__OSD_VIEWER__ = {
    viewport: {},
    addHandler() {},
    setFullScreen: () => { fullscreenCalls++; },
  };

  const chrome = {
    storage: {
      sync: {
        get: async () => storedConfig ? { config_key_v1: storedConfig } : {},
        set: async ({ config_key_v1: config }) => {
          storedConfig = config;
          changes.push({ ...config });
          for (const listener of storageListeners) listener({ config_key_v1: { newValue: config } });
        },
        onChanged: { addListener: (listener) => storageListeners.push(listener) },
      },
    },
    runtime: { onMessage: { addListener() {} } },
  };
  const gamepad = {
    id: "SpaceMouse",
    axes: [0, 0, 1, 0, 0, 0],
    buttons: Array.from({ length: 27 }, () => ({ pressed: false })),
  };
  runInNewContext(inputScript, {
    window: input,
    chrome,
    navigator: { getGamepads: () => [gamepad] },
    performance,
    console,
    setInterval: (callback) => { scan = callback; },
  });
  await new Promise(setImmediate);

  const iframe = {
    contentWindow: { postMessage: (data) => input.dispatch("message", { source: parent, data }) },
  };
  runInNewContext(outputScript, {
    window: parent,
    document: { getElementById: () => iframe },
    performance,
    console,
  });

  const sendFrame = (button5, button26 = false) => {
    const buttons = Array(27).fill(false);
    buttons[5] = button5;
    buttons[26] = button26;
    parent.dispatch("message", {
      data: { type: "frame", status: 2, axes: [0, 0, 0, 0, 0, 0], buttons, timestamp: 1 },
    });
  };
  const sampleZoom = () => {
    scan();
    scan();
    iframe.contentWindow.postMessage({ type: "requestframe", timestamp: performance.now(), latency: 0 });
    return frames.at(-1).axes[2];
  };

  assert.ok(sampleZoom() > 0);
  parent.dispatch("message", {
    data: { type: "frame", status: 0, axes: [0, 0, 0, 0, 0, 0], buttons: [], timestamp: 1 },
  });
  sendFrame(true);
  sendFrame(true);
  assert.equal(changes.length, 1);
  assert.equal(storedConfig.zEnabled, false);
  assert.equal(storedConfig.rzEnabled, false);
  assert.equal(sampleZoom(), 0);

  sendFrame(false);
  sendFrame(true);
  assert.equal(changes.length, 2);
  assert.equal(storedConfig.zEnabled, true);
  assert.ok(sampleZoom() > 0);
  assert.equal(fullscreenCalls, 0);

  sendFrame(false);
  sendFrame(false, true);
  assert.equal(storedConfig.rzEnabled, true);
  assert.equal(storedConfig.zEnabled, true);
});

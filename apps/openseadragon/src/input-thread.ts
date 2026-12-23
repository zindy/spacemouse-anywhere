import { ConfigV1, getConfig, getMultiplier, onConfigChange, setConfig } from "./modules/config";
import { GamepadAxes, GamepadSnapshot, GamepadStatus, getGamepadSnapshot } from "./modules/device";
import {
  FrameBufferChange,
  getConsumedBuffer,
  getInitialBuffer,
  getInterpolatedFrame,
  getScanner,
  getUpdatedBuffer,
} from "./modules/kinetics";
import { getRollingAverager } from "./utils/get-rolling-avg";

export interface GamepadSnapshotBuffer {
  axes: GamepadAxes;
  status: GamepadStatus;
  buttons: boolean[];
  timestamp: number;
}

export interface PerfMetrics {
  avgBufferInterval: number;
  avgLatency: number;
  avgScanInterval: number;
}

export default async function main() {
  let buffer = getInitialBuffer();

  let bufferUpdater = (change: FrameBufferChange) => getUpdatedBuffer(buffer, change);

  let config = await getConfig();
  let multiplier = getMultiplier(config);

  console.log("[config] effective multiplier", multiplier);

  const scanFrame = getScanner<GamepadSnapshot>(
    (oldSnapshot, newSnapshot) => (buffer = bufferUpdater(getInterpolatedFrame(oldSnapshot, newSnapshot)))
  );

  let lastBufferRequest = performance.now();
  let lastScan = performance.now();

  let avgLatency = getRollingAverager(0.1);
  let avgBufferInterval = getRollingAverager(0.1);
  let avgScanInterval = getRollingAverager(0.04);

  const handleFrameRequest = (e: MessageEvent) => {
    if (e.source !== window.parent) return;
    if (!e.data || typeof e.data !== "object") return;

    if (e.data.type === "toggle-z-axis" || e.data.type === "toggle-rz-axis") {
      const axis = e.data.type === "toggle-z-axis" ? "zEnabled" : "rzEnabled";
      const previousEnabled = config[axis];
      config = { ...config, [axis]: !previousEnabled };
      multiplier = getMultiplier(config);
      void setConfig(config).catch((error) => {
        config = { ...config, [axis]: previousEnabled };
        multiplier = getMultiplier(config);
        console.error(`[config] failed to save ${axis} state`, error);
      });
      return;
    }

    if (e.data.type !== "requestframe") return;

    avgBufferInterval.next(e.data.timestamp - lastBufferRequest);
    lastBufferRequest = e.data.timestamp;

    avgLatency.next(e.data.latency);

    // In the rare case output thread can request value faster than the input
    // Such request can be safely ignored
    if (!buffer.interval) return;

    window.parent.postMessage(
      {
        type: "frame",
        axes: buffer.axes.map((axis, i) => axis * multiplier[i]),
        buttons: buffer.buttons,
        status: buffer.status,
        timestamp: performance.now(),
      },
      "*"
    );

    buffer = getConsumedBuffer(buffer);
  };

  window.addEventListener("message", handleFrameRequest);

  setInterval(() => {
    scanFrame(getGamepadSnapshot());
    avgScanInterval.next(performance.now() - lastScan);
    lastScan = performance.now();
  }, 0);

  chrome.runtime.onMessage.addListener((e, _sender, sendReponse) => {
    if (e === "requestperf") {
      sendReponse({
        avgBufferInterval: avgBufferInterval.value(),
        avgLatency: avgLatency.value(),
        avgScanInterval: avgScanInterval.value(),
      });
    }
  });

  onConfigChange((newValue) => {
    config = newValue;
    multiplier = getMultiplier(newValue);
    console.log("[config] effective multiplier", multiplier);
  });
}

main();

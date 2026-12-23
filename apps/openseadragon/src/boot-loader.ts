import { injectIframe } from "./utils/inject-iframe";
import { injectScript } from "./utils/inject-script";

export default async function main() {
  window.addEventListener("spacemouse:viewer-ready", () => {
    injectIframe(chrome.runtime.getURL("input-thread.html"));
    injectScript(chrome.runtime.getURL("output-thread.js"));
  }, { once: true });

  injectScript(chrome.runtime.getURL("osd-monkey-patch.js"));
}

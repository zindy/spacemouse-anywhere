// OpenSeadragon type declarations
// Code adapted from https://stackoverflow.com/a/67424184
declare global {
  interface Window {
    OpenSeadragon?: typeof import("openseadragon");
    viewer?: OpenSeadragon.Viewer;
    __OSD_VIEWER__?: OpenSeadragon.Viewer;
  }
}

export default function osdMonkeyPatch() {
  console.log('OpenSeadragon monkey-patch loaded');

  const captureViewer = (viewer: OpenSeadragon.Viewer) => {
    window.__OSD_VIEWER__ = viewer;
    window.dispatchEvent(new Event("spacemouse:viewer-ready"));
  };

  const waitForOSD = () => {
    if (window.OpenSeadragon && window.OpenSeadragon.Viewer) {
      if (window.viewer instanceof window.OpenSeadragon.Viewer) {
        captureViewer(window.viewer);
        return;
      }

      console.log('OpenSeadragon detected, setting up patch');

      const prototype = window.OpenSeadragon.Viewer.prototype;
      const originalIsOpen = prototype.isOpen;

      prototype.isOpen = function () {
        if (!window.__OSD_VIEWER__) {
          captureViewer(this);
          console.log('Captured OpenSeadragon viewer:', this);

          // Restore original after first capture
          prototype.isOpen = originalIsOpen;
        }

        return originalIsOpen.call(this);
      };
    } else {
      setTimeout(waitForOSD, 1000);
    }
  };
  
  waitForOSD();
}
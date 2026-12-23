declare const OpenSeadragon: typeof import("openseadragon");

import { Motion } from "./kinetics";

export function applyMotionToOpenSeadragon(viewer: OpenSeadragon.Viewer, motion: Motion, justPressed:boolean[]) {
  const viewport = viewer.viewport;
  if (!viewport) return;

  if (justPressed[8] == true) {
    const nextRotation = (Math.floor(viewport.getRotation() / 90) + 1) * 90;
    viewport.setRotation(nextRotation);
    viewport.applyConstraints(false);
    return;
  }

  // Home
  if (justPressed[1] == true) {
    console.log("1 was pressed...");
    viewport.goHome();
    return;
  }

  // button 1
  if (justPressed[12] == true) {
    const canvas = (viewer as any)._paperjsOverlayInfo?._canvas;
    //console.log("12 was pressed...", canvas.style['display']);
    if (canvas) {
      const isVisible = canvas.style['display'] == 'block' || canvas.style['display'] == ''
      canvas.style['display'] = isVisible ? 'none' : 'block';
    } else {
      console.warn('PaperJS overlay canvas not found.');
    }    
    return;
  }

  /*
  // Full screen
  if (justPressed[5] == true) {
    viewer.setFullScreen(!viewer.isFullPage());
    // Give focus to viewer canvas after fullscreen
    setTimeout(() => {
      const container = viewer.container;
      if (container) {
        console.log("refocussing...")
        container.focus?.(); // HTML element focus
      }
    }, 100); // Small delay to wait for fullscreen transition
    return;
  }
  */

  let hasMotion = false;

  // Pan
  if (motion.panX !== 0 || motion.panY !== 0) {
    const pan = viewport.getCenter();
    const zoom = viewport.getZoom();
    const panScale = 1 / zoom; // adjust this formula as needed
    //console.log("zoom factor", 1/zoom);

    // panX and panY might need flipping depending on your coordinate system
    const newPan = pan.plus(new OpenSeadragon.Point(motion.panX * panScale, motion.panY * panScale));
    viewport.panTo(newPan);
    hasMotion = true;
  }

  // Zoom
  if (motion.zoom !== 0) {
    const zoom = viewport.getZoom();
    // 1 + zoom is an assumed zoom factor — adjust if necessary
    const newZoom = Math.min(Math.max(0.5, zoom * (1 + motion.zoom)), 136.213);
    viewport.zoomTo(newZoom);
    hasMotion = true;
  }

  if (hasMotion) {
    const image = viewer.world.getItemAt(0);
    if (image) {
      const imageBounds = image.getBounds();
      const viewportBounds = viewport.getBoundsNoRotate();
      const center = viewport.getCenter();
      const clampAxis = (position: number, start: number, imageSize: number, viewportSize: number) => {
        const min = start + viewportSize / 2;
        const max = start + imageSize - viewportSize / 2;
        return min <= max ? Math.max(min, Math.min(max, position)) : start + imageSize / 2;
      };
      const constrainedCenter = new OpenSeadragon.Point(
        clampAxis(center.x, imageBounds.x, imageBounds.width, viewportBounds.width),
        clampAxis(center.y, imageBounds.y, imageBounds.height, viewportBounds.height),
      );

      if (constrainedCenter.x !== center.x || constrainedCenter.y !== center.y) {
        viewport.panTo(constrainedCenter);
      }
    }

    viewport.applyConstraints(false);
  }

  if (motion.rotateZ !== 0) {
    viewport.setRotation(viewport.getRotation() + motion.rotateZ);
    viewport.applyConstraints(false);
  }
}

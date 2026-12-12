// Converts an annotation crop rect into the coordinates `webContents.capturePage`
// expects. The guest reports the rect in CSS pixels, but capturePage takes
// device-independent pixels. With a guest zoom factor other than 1, one CSS pixel
// is `zoomFactor` DIPs, so the rect has to be scaled before the capture.

export interface CaptureRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function toCapturePageRect(cssRect: CaptureRect, zoomFactor: number): CaptureRect {
  const zoom = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  return {
    x: Math.max(0, Math.floor(cssRect.x * zoom)),
    y: Math.max(0, Math.floor(cssRect.y * zoom)),
    width: Math.max(1, Math.ceil(cssRect.width * zoom)),
    height: Math.max(1, Math.ceil(cssRect.height * zoom)),
  };
}

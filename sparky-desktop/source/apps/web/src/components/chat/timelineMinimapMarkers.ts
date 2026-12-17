export function syncTimelineMinimapMarkers(
  items: ReadonlyArray<{ readonly id: string; readonly rowIndex: number }>,
  strips: ReadonlyMap<string, HTMLSpanElement>,
  isRowInView: (rowIndex: number) => boolean,
): HTMLSpanElement | null {
  let firstInView: HTMLSpanElement | null = null;
  for (const item of items) {
    const strip = strips.get(item.id);
    if (!strip) continue;

    const inView = isRowInView(item.rowIndex);
    const marker = inView ? "true" : "false";
    if (strip.dataset.inView !== marker) strip.dataset.inView = marker;
    if (inView && firstInView === null) firstInView = strip;
  }
  return firstInView;
}

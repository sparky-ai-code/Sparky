import { describe, expect, it } from "vite-plus/test";

import { boundsOfElements, elementBounds } from "./whiteboardGeometry";

describe("whiteboard visual bounds", () => {
  it("preserves stroke extremes when neither endpoint has the extremum", () => {
    expect(
      elementBounds({
        id: "stroke",
        type: "stroke",
        tone: "ink",
        points: [
          { x: 2, y: 3 },
          { x: -22, y: 10 },
          { x: 11, y: -5 },
          { x: 4, y: 4 },
        ],
      }),
    ).toEqual({ x: -22, y: -5, width: 33, height: 15 });
  });

  it("unions the same bounds for mixed-element selections", () => {
    expect(
      boundsOfElements([
        { id: "rect", type: "rectangle", tone: "ink", x: -3, y: 5, width: 30, height: 4 },
        {
          id: "pen",
          type: "stroke",
          tone: "muted",
          points: [
            { x: 38, y: 10 },
            { x: 12, y: -7 },
          ],
        },
        {
          id: "arrow",
          type: "arrow",
          tone: "accent",
          start: { x: 1, y: 5 },
          end: { x: 27, y: 17 },
        },
      ]),
    ).toEqual({ x: -3, y: -7, width: 41, height: 24 });
    expect(boundsOfElements([])).toBeNull();
  });

  it("supports a long pen stroke without passing each point as an argument", () => {
    const points = Array.from({ length: 150_000 }, (_, x) => ({ x, y: -(x % 71) }));
    const [element] = [{ id: "long", type: "stroke", tone: "ink", points }] as const;
    expect(elementBounds(element)).toEqual({ x: 0, y: -70, width: 149_999, height: 70 });
  });
});

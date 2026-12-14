import { isValidElement, type ReactElement, type SVGProps } from "react";
import { describe, expect, it } from "vite-plus/test";

import { SparkyLogo } from "./SparkyLogo";
import { SplashScreen } from "./SplashScreen";

describe("SplashScreen", () => {
  it("uses the full artwork and accessible name from the boot screen", () => {
    const screen = SplashScreen() as ReactElement<{
      readonly children: ReactElement<{
        readonly children: ReactElement<SVGProps<SVGSVGElement>>;
      }>;
    }>;
    expect(isValidElement(screen)).toBe(true);

    const logo = screen.props.children.props.children;
    expect(logo.type).toBe(SparkyLogo);
    expect(logo.props).toMatchObject({
      rendition: "splash",
      role: "img",
      "aria-label": "Sparky",
      className: "size-16",
    });
  });
});

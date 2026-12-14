import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { SparkyLogo } from "./SparkyLogo";

describe("SparkyLogo", () => {
  it("keeps the compact full-color artwork in both themes without tinting or inlining it", () => {
    for (const color of ["black", "white"]) {
      const markup = renderToStaticMarkup(
        <SparkyLogo aria-hidden="true" className="size-7" color={color} />,
      );
      expect(markup).toContain('aria-hidden="true"');
      expect(markup).toContain('class="size-7"');
      expect(markup).toContain(`<image href="${import.meta.env.BASE_URL}sparky-logo-compact.png?`);
      expect(markup).not.toMatch(/<mask|currentColor|data:image/);
    }
  });

  it("uses the boot image for named loading surfaces", () => {
    const markup = renderToStaticMarkup(
      <SparkyLogo rendition="splash" aria-label="Sparky" role="img" />,
    );
    expect(markup).toContain('aria-label="Sparky"');
    expect(markup).toContain('role="img"');
    expect(markup).toContain(`<image href="${import.meta.env.BASE_URL}sparky-logo.png?`);
    expect(markup).not.toContain("rendition=");
  });
});

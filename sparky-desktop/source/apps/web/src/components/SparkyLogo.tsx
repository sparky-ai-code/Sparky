import type { SVGProps } from "react";

type SparkyLogoProps = SVGProps<SVGSVGElement> & {
  rendition?: "compact" | "splash";
};

// The compact export gives the white mark more space at 16–28 px. Larger
// loading surfaces share the boot image, even when mounted under /demo/.
export function SparkyLogo({ rendition = "compact", ...props }: SparkyLogoProps) {
  const file = rendition === "compact" ? "sparky-logo-compact.png" : "sparky-logo.png";
  return (
    <svg {...props} viewBox="0 0 100 100" fill="none">
      <image href={`${import.meta.env.BASE_URL}${file}?v=gold-1`} width="100" height="100" />
    </svg>
  );
}

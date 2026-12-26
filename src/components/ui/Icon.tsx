import React from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Relative sizes, so a screen not yet redesigned keeps its icons at the size
 * of its text. Redesigned screens use the token sizes (sm, md, lg).
 */
const SIZES = {
  xs: "0.75em",
  base: "1em",
  lg: "1.33em",
  "2x": "2em",
  "3x": "3em",
  "avatar-small": "var(--icon-avatar-small)",
  "avatar-mini": "var(--icon-avatar-mini)",
  sm: "var(--icon-sm)",
  md: "var(--icon-md)",
  "token-lg": "var(--icon-lg)",
} as const;

export type IconSize = keyof typeof SIZES;

type IconProps = {
  icon: LucideIcon;
  size?: IconSize;
  /** Shown as a tooltip and read as the icon's name; without it the icon is decorative. */
  title?: string;
  color?: string;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
};

const Icon: React.FC<IconProps> = ({ icon: Glyph, size = "base", title, color, className, style, testId }) => {
  const length = SIZES[size];
  const glyph = (
    <Glyph
      color={color ?? "currentColor"}
      className={className}
      data-testid={testId}
      // CSS, not attributes: SVG attributes cannot read custom properties.
      style={{
        width: length,
        height: length,
        strokeWidth: "var(--icon-stroke)",
        verticalAlign: "-0.125em",
        flexShrink: 0,
        ...style,
      }}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      role={title ? "img" : undefined}
    />
  );
  return title ? <span title={title}>{glyph}</span> : glyph;
};

export default Icon;

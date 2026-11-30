import React from "react";

export interface NestedRadiusProps extends React.HTMLAttributes<HTMLDivElement> {
  outer?: number;
  pad?: number;
  floor?: number;
  as?: React.ElementType;
  children?: React.ReactNode;
}

/**
 * Calculates concentric inner border radius according to:
 * inner radius = outer radius - distance (pad + border).
 *
 * Exception rules:
 * - When distance > ~half outer radius: clamp to floor (~half outer radius, min 6-8px).
 * - When distance >= outer radius: assign independent radius (8-12px).
 * - Inner corners never collapse to 0 or square.
 */
export function getNestedRadius(outer: number, pad: number, floor?: number): number {
  const halfOuter = Math.round(outer * 0.5);
  const minFloor =
    floor !== undefined
      ? floor
      : pad >= outer
        ? Math.min(12, Math.max(8, halfOuter))
        : Math.max(6, halfOuter);

  return Math.max(minFloor, outer - pad);
}

export function NestedRadius({
  outer = 20,
  pad = 10,
  floor,
  as: Component = "div",
  className = "",
  style,
  children,
  ...props
}: NestedRadiusProps) {
  const computedInner = getNestedRadius(outer, pad, floor);
  const computedFloor = floor ?? (pad >= outer ? Math.min(12, Math.max(8, Math.round(outer * 0.5))) : Math.max(6, Math.round(outer * 0.5)));

  const dynamicStyles: React.CSSProperties = {
    "--radius-outer": `${outer}px`,
    "--pad": `${pad}px`,
    "--radius-floor": `${computedFloor}px`,
    "--radius-inner": `${computedInner}px`,
    borderRadius: `${outer}px`,
    ...style,
  } as React.CSSProperties;

  return (
    <Component
      className={`nested-container ${className}`}
      style={dynamicStyles}
      {...props}
    >
      {children}
    </Component>
  );
}

export function NestedChild({
  as: Component = "div",
  className = "",
  style,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { as?: React.ElementType }) {
  return (
    <Component
      className={`nested-child ${className}`}
      style={style}
      {...props}
    >
      {children}
    </Component>
  );
}

NestedRadius.Child = NestedChild;

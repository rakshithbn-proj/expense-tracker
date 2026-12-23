"use client";

import { useEffect, useRef } from "react";

export type FigureName = keyof typeof import("./figure-set");

// Decoration only, so it is hidden from screen readers and loads after the page. It fills its parent's width at 5:4.
export function Figure({ name }: { name: FigureName }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stopped = false;
    let figure: { destroy(): void } | undefined;
    import("./figure-set").then((set) => {
      if (!stopped && ref.current) figure = set[name](ref.current);
    });
    return () => {
      stopped = true;
      figure?.destroy();
    };
  }, [name]);

  return <div ref={ref} aria-hidden className="aspect-[5/4]" />;
}

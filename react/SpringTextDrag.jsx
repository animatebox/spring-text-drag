"use client";

/**
 * AnimateBox.dev — Spring Text Drag (React)
 * https://animatebox.dev
 *
 * Elastic letter drag with spring falloff. Client component — mount on a heading.
 * © AnimateBox.dev — free / licensed use per product terms.
 */

import { useEffect, useMemo, useRef } from "react";
import { createSpringTextDrag } from "./spring-text-drag.js";
import "./SpringTextDrag.css";

function resolveCopy(text, children) {
  if (typeof text === "string") return text;
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) {
    return children
      .map((child) =>
        typeof child === "string" || typeof child === "number" ? String(child) : ""
      )
      .join("")
      .replace(/\s+/g, " ")
      .trim();
  }
  return "";
}

/**
 * @param {{
 *   children?: import("react").ReactNode,
 *   text?: string,
 *   color?: string,
 *   follow?: number,
 *   align?: "start" | "center" | "end" | "left" | "right",
 *   dragStiffness?: number,
 *   dragDamping?: number,
 *   dragMass?: number,
 *   releaseStiffness?: number,
 *   releaseDamping?: number,
 *   releaseMass?: number,
 *   className?: string,
 *   as?: keyof HTMLElementTagNameMap,
 * }} props
 */
export function SpringTextDrag({
  children,
  text,
  color,
  follow = 10,
  align = "center",
  dragStiffness = 520,
  dragDamping = 38,
  dragMass = 0.4,
  releaseStiffness = 240,
  releaseDamping = 13,
  releaseMass = 0.75,
  className = "",
  as: Tag = "h1",
}) {
  const rootRef = useRef(null);
  const copy = useMemo(() => resolveCopy(text, children), [text, children]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !copy) return undefined;

    const instance = createSpringTextDrag(root, {
      text: copy,
      color,
      follow,
      align,
      dragStiffness,
      dragDamping,
      dragMass,
      releaseStiffness,
      releaseDamping,
      releaseMass,
    });

    return () => {
      instance.destroy();
    };
  }, [
    copy,
    color,
    follow,
    align,
    dragStiffness,
    dragDamping,
    dragMass,
    releaseStiffness,
    releaseDamping,
    releaseMass,
  ]);

  const classes = ["ab-spring-text-drag", className].filter(Boolean).join(" ");

  return (
    <Tag ref={rootRef} className={classes}>
      {copy}
    </Tag>
  );
}

export default SpringTextDrag;

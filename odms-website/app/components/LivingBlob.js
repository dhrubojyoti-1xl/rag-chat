"use client";

import { useEffect, useRef } from "react";

/**
 * Living blob — organic shape that breathes, morphs, and reacts to cursor.
 * Purely decorative background element.
 */
export default function LivingBlob({
  className = "",
  size = 400,
  color = "rgba(99, 102, 241, 0.08)",
  speed = "slow",
  followCursor = true,
}) {
  const blobRef = useRef(null);
  const mouseRef = useRef({ x: 0, y: 0 });
  const posRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef(null);

  useEffect(() => {
    if (!followCursor) return;

    const handleMouseMove = (e) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });

    const animate = () => {
      // Lerp toward cursor position with heavy easing (0.02 = very delayed)
      posRef.current.x += (mouseRef.current.x - posRef.current.x) * 0.015;
      posRef.current.y += (mouseRef.current.y - posRef.current.y) * 0.015;

      if (blobRef.current) {
        const el = blobRef.current;
        const parentRect = el.parentElement?.getBoundingClientRect();
        if (parentRect) {
          const offsetX = (posRef.current.x - parentRect.left - parentRect.width / 2) * 0.05;
          const offsetY = (posRef.current.y - parentRect.top - parentRect.height / 2) * 0.05;
          el.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
        }
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [followCursor]);

  const animDuration = speed === "fast" ? "8s" : speed === "medium" ? "12s" : "16s";

  return (
    <div
      ref={blobRef}
      className={`pointer-events-none absolute ${className}`}
      style={{
        width: size,
        height: size,
        background: color,
        filter: "blur(80px)",
        borderRadius: "42% 58% 70% 30% / 45% 45% 55% 55%",
        animation: `blob-breathe ${animDuration} ease-in-out infinite`,
        willChange: "transform, border-radius",
        transition: "transform 0.3s ease-out",
      }}
    />
  );
}

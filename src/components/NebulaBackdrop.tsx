"use client";

import { useEffect } from "react";
import {
  loadNebulaBackground,
  type NebulaBackgroundHandle,
} from "@/lib/nebula-background.js";

interface NebulaBackdropProps {
  dim?: number;
}

export function NebulaBackdrop({ dim = 0.2 }: NebulaBackdropProps) {
  useEffect(() => {
    let active = true;
    let background: NebulaBackgroundHandle | null = null;

    loadNebulaBackground()
      .then((nebula) => {
        if (!active) return;

        background = nebula.create(document.body, {
          image: "/nebula.jpg",
          speed: 0.8,
          stars: 0.85,
          interaction: 0.8,
          parallax: 0.65,
          dim,
          focusY: 0.42,
          maxPixelRatio: 1.75,
          adaptive: true,
          respectReducedMotion: true,
          onFallback: (reason) => {
            console.error(`Nebula background fallback: ${reason}`);
          },
        });

        if (!background) {
          console.error("The nebula background could not be initialized.");
        }
      })
      .catch((error: unknown) => {
        console.error("Could not initialize the nebula background.", error);
      });

    return () => {
      active = false;
      background?.destroy();
    };
  }, [dim]);

  return null;
}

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
          dim,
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

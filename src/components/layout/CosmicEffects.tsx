"use client";

import { useEffect, useRef } from "react";

type NebulaBackgroundHandle = {
  destroy: () => void;
};

type NebulaBackgroundApi = {
  create: (
    target: HTMLElement,
    options: {
      image: string;
      speed: number;
      stars: number;
      interaction: number;
      parallax: number;
      dim: number;
      focusY: number;
      maxPixelRatio: number;
      adaptive: boolean;
      respectReducedMotion: boolean;
      onFallback: (reason: string) => void;
    },
  ) => NebulaBackgroundHandle | null;
};

declare global {
  interface Window {
    NebulaBackground?: NebulaBackgroundApi;
  }
}

export function CosmicEffects() {
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    let background: NebulaBackgroundHandle | null = null;

    const script = document.createElement("script");
    script.src = "/nebula-background.js";
    script.async = true;

    function updateProgress() {
      const scrollableHeight =
        root.scrollHeight - document.documentElement.clientHeight;
      const progress =
        scrollableHeight > 0 ? window.scrollY / scrollableHeight : 0;

      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${progress})`;
      }
    }

    function initializeBackground() {
      const nebula = window.NebulaBackground;
      if (!nebula) {
        console.error("The nebula background script loaded without its API.");
        return;
      }

      background = nebula.create(document.body, {
        image: "/nebula.jpg",
        speed: 0.8,
        stars: 0.85,
        interaction: 0.8,
        parallax: 0.65,
        dim: 0.22,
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
    }

    function handleScriptError() {
      console.error("Could not load the nebula background script.");
    }

    script.addEventListener("load", initializeBackground, { once: true });
    script.addEventListener("error", handleScriptError, { once: true });
    document.head.appendChild(script);

    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);

    return () => {
      script.removeEventListener("load", initializeBackground);
      script.removeEventListener("error", handleScriptError);
      script.remove();
      background?.destroy();
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, []);

  return (
    <div
      ref={progressRef}
      className="scroll-progress"
      aria-hidden="true"
    />
  );
}

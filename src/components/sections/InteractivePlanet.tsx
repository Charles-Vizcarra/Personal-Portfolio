"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createPlanet } from "@/lib/planet.js";

export function InteractivePlanet() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let active = true;

    try {
      const planet = createPlanet(mount, {
        onReady: () => {
          if (active) setIsReady(true);
        },
      });

      return () => {
        active = false;
        planet.dispose();
      };
    } catch (error) {
      console.error("Could not initialize the interactive planet.", error);
      return () => {
        active = false;
      };
    }
  }, []);

  return (
    <div className="absolute inset-0">
      <Image
        src="/purple-planet.png"
        alt=""
        fill
        priority
        sizes="(min-width: 1024px) 350px, 85vw"
        className={`translate-x-[4.5%] translate-y-[1%] scale-[1.42] object-cover object-[46%_51%] transition-opacity duration-700 ${
          isReady ? "opacity-0" : "opacity-100"
        }`}
      />
      <div ref={mountRef} className="absolute inset-0" />
    </div>
  );
}

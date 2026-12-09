export interface NebulaBackgroundOptions {
  image: string;
  volume?: number;
  depth?: number;
  focus?: number;
  speed?: number;
  distortion?: number;
  cloudWander?: number;
  stars?: number;
  starCount?: number | null;
  starDrift?: number;
  evade?: number;
  evadeRadius?: number;
  interaction?: number;
  parallax?: number;
  dim?: number;
  focusY?: number;
  maxPixelRatio?: number;
  adaptive?: boolean;
  respectReducedMotion?: boolean;
  zIndex?: number;
  onReady?: (() => void) | null;
  onFallback?: ((reason: string) => void) | null;
}

export interface NebulaBackgroundHandle {
  canvas: HTMLCanvasElement;
  pause: () => void;
  resume: () => void;
  setOptions: (options: Partial<NebulaBackgroundOptions>) => void;
  destroy: () => void;
}

export interface NebulaBackgroundApi {
  create: (
    target: HTMLElement | string,
    options: NebulaBackgroundOptions,
  ) => NebulaBackgroundHandle | null;
}

declare global {
  interface Window {
    NebulaBackground?: NebulaBackgroundApi;
  }
}

export function loadNebulaBackground(): Promise<NebulaBackgroundApi>;

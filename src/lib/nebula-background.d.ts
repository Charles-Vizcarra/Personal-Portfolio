export interface NebulaBackgroundOptions {
  image: string;
  speed?: number;
  stars?: number;
  interaction?: number;
  parallax?: number;
  dim?: number;
  focusY?: number;
  maxPixelRatio?: number;
  adaptive?: boolean;
  respectReducedMotion?: boolean;
  onReady?: () => void;
  onFallback?: (reason: string) => void;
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

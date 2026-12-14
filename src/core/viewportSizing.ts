export interface SafeCanvasSize {
  width: number;
  height: number;
  aspect: number;
  pixelRatio: number;
}

/**
 * Computes safe WebGL/2D canvas backing dimensions for mobile browsers
 * (including Opera Mobile on 360px devices like Huawei P Smart 2019 with DPR 3.0)
 * without forcing inflated minimum heights that break aspect ratio on zoom.
 */
export function computeSafeViewportCanvasSize(
  clientWidth: number,
  clientHeight: number,
  devicePixelRatio: number,
  isSoftwareGl: boolean,
  maxPixelRatio = 2,
  isMobileViewport = false
): SafeCanvasSize {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const effectiveMax = isMobileViewport ? Math.min(maxPixelRatio, 1.25) : maxPixelRatio;
  const pixelRatio = isSoftwareGl ? 1 : Math.min(safeDpr, effectiveMax);

  const rawW = Number.isFinite(clientWidth) ? Math.round(clientWidth) : 0;
  const rawH = Number.isFinite(clientHeight) ? Math.round(clientHeight) : 0;

  const width = Math.max(1, rawW > 0 ? rawW : 320);
  const height = Math.max(1, rawH > 0 ? rawH : Math.round((width * 9) / 16));

  return {
    width,
    height,
    aspect: width / height,
    pixelRatio,
  };
}

export interface ViewportRendererProfile {
  antialias: boolean;
  alpha: false;
  stencil: false;
  preserveDrawingBuffer: false;
  powerPreference: 'low-power' | 'high-performance';
  maxPixelRatio: number;
  useRoomEnvironment: boolean;
  enableShadows: boolean;
  useFilmicToneMapping: boolean;
  activeFrameIntervalMs: number;
  idleFrameIntervalMs: number;
}

/**
 * Returns WebGL renderer and scene settings calibrated for ARM Mali-G51 / Brave Mobile
 * (disables preserveDrawingBuffer tile readbacks, PMREM RoomEnvironment half-float shaders,
 * shadows, and 3x DPR oversampling on mobile GPUs while keeping synchronous snapshots working).
 */
export function getViewportRendererProfile(
  isSoftwareGl: boolean,
  isMobileGpu: boolean
): ViewportRendererProfile {
  return {
    antialias: !isSoftwareGl && !isMobileGpu,
    alpha: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: isMobileGpu ? 'low-power' : 'high-performance',
    maxPixelRatio: isMobileGpu ? 1 : 2,
    useRoomEnvironment: !isMobileGpu,
    enableShadows: !isSoftwareGl && !isMobileGpu,
    useFilmicToneMapping: !isMobileGpu,
    activeFrameIntervalMs: isSoftwareGl ? 0 : isMobileGpu ? 66 : 33,
    idleFrameIntervalMs: isSoftwareGl ? 0 : isMobileGpu ? 320 : 140,
  };
}

export function isMobileDeviceViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return window.innerWidth < 900 || coarsePointer;
}

/**
 * Prevents Android Brave dynamic address-bar animations and pinch-zoom micro-jitters
 * from constantly reallocating WebGL backbuffers and clearing the canvas mid-scroll.
 */
export function shouldSkipViewportResize(
  next: SafeCanvasSize,
  lastWidth: number,
  lastHeight: number,
  lastPixelRatio: number,
  isMobileGpu: boolean
): boolean {
  const dw = Math.abs(next.width - lastWidth);
  const dh = Math.abs(next.height - lastHeight);
  const dp = Math.abs(next.pixelRatio - lastPixelRatio);
  if (dp >= 0.05) return false;
  if (isMobileGpu && dw < 2 && dh < 12) return true;
  return dw < 2 && dh < 2;
}


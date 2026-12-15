export const ASSISTANT_POSITION_STORAGE_KEY = 'linaheim_assistant_head_pos';
export const LAUNCHER_SIZE = 48;
export const LAUNCHER_MARGIN = 16;
export const DRAG_THRESHOLD_PX = 6;

export function getDefaultLauncherPosition(viewportW, viewportH, margin = 20, size = LAUNCHER_SIZE) {
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1280;
  const safeH = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 720;
  return {
    x: Math.max(LAUNCHER_MARGIN, safeW - size - margin),
    y: Math.max(LAUNCHER_MARGIN, safeH - size - margin),
  };
}

export function clampLauncherPosition(
  pos,
  viewportW,
  viewportH,
  margin = LAUNCHER_MARGIN,
  size = LAUNCHER_SIZE
) {
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1280;
  const safeH = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 720;

  const maxX = Math.max(margin, safeW - size - margin);
  const maxY = Math.max(margin, safeH - size - margin);

  const rawX = Number(pos?.x);
  const rawY = Number(pos?.y);

  const x = Number.isFinite(rawX) ? Math.min(Math.max(rawX, margin), maxX) : maxX;
  const y = Number.isFinite(rawY) ? Math.min(Math.max(rawY, margin), maxY) : maxY;

  return { x: Math.round(x), y: Math.round(y) };
}

export function snapLauncherToEdge(
  pos,
  viewportW,
  viewportH,
  margin = LAUNCHER_MARGIN,
  size = LAUNCHER_SIZE
) {
  const clamped = clampLauncherPosition(pos, viewportW, viewportH, margin, size);
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1280;
  const centerX = clamped.x + size / 2;
  const snapX = centerX < safeW / 2 ? margin : Math.max(margin, safeW - size - margin);
  return { x: Math.round(snapX), y: clamped.y };
}

export function loadLauncherPosition(viewportW, viewportH, storage = null) {
  const fallback = getDefaultLauncherPosition(viewportW, viewportH);
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = store?.getItem?.(ASSISTANT_POSITION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.x !== 'number' ||
      typeof parsed.y !== 'number' ||
      !Number.isFinite(parsed.x) ||
      !Number.isFinite(parsed.y)
    ) {
      return fallback;
    }
    return clampLauncherPosition(parsed, viewportW, viewportH);
  } catch {
    return fallback;
  }
}

export function saveLauncherPosition(pos, storage = null) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return;
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem?.(
      ASSISTANT_POSITION_STORAGE_KEY,
      JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) })
    );
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

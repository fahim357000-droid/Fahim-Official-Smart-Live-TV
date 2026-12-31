/**
 * Spatial D-Pad Remote Navigation for Android TV, Smart TV & Google TV.
 * Enables smooth remote-control movement (Up / Down / Left / Right / OK / Back)
 * across every button, card, tab, and modal WITHOUT needing mouse mode.
 */

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

type Direction = 'up' | 'down' | 'left' | 'right';

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 4 && rect.height > 4;
}

function getNavigationRoot(): HTMLElement {
  const openDialogs = document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]');
  if (openDialogs.length > 0) {
    return openDialogs[openDialogs.length - 1];
  }
  return document.body;
}

function getFocusableCandidates(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.closest('[aria-hidden="true"]')) return false;
    return isElementVisible(el);
  });
}

function findNextElement(
  current: HTMLElement,
  candidates: HTMLElement[],
  dir: Direction,
): HTMLElement | null {
  const cr = current.getBoundingClientRect();
  const cx = cr.left + cr.width / 2;
  const cy = cr.top + cr.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2;
    const ey = r.top + r.height / 2;
    const dx = ex - cx;
    const dy = ey - cy;

    let primary = 0;
    let secondary = 0;
    let valid = false;

    if (dir === 'right') {
      valid = r.left >= cr.left + 8 && dx > 4;
      primary = Math.max(0, r.left - cr.right);
      if (primary === 0) primary = dx * 0.5;
      secondary = Math.abs(dy);
    } else if (dir === 'left') {
      valid = r.right <= cr.right - 8 && dx < -4;
      primary = Math.max(0, cr.left - r.right);
      if (primary === 0) primary = Math.abs(dx) * 0.5;
      secondary = Math.abs(dy);
    } else if (dir === 'down') {
      valid = r.top >= cr.top + 8 && dy > 4;
      primary = Math.max(0, r.top - cr.bottom);
      if (primary === 0) primary = dy * 0.5;
      secondary = Math.abs(dx);
    } else if (dir === 'up') {
      valid = r.bottom <= cr.bottom - 8 && dy < -4;
      primary = Math.max(0, cr.top - r.bottom);
      if (primary === 0) primary = Math.abs(dy) * 0.5;
      secondary = Math.abs(dx);
    }

    if (!valid) continue;

    // Strongly prefer elements aligned on the same row/column
    const score = primary + secondary * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function isSmartTvDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /SmartTV|SMART-TV|Tizen|Web0S|WebOS|AppleTV|Android TV|GoogleTV|BRAVIA|AFT|SHIELD|MIBOX|TV\b/i.test(
    navigator.userAgent,
  );
}

export function initTvSpatialNavigation(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  if (isSmartTvDevice()) {
    document.documentElement.dataset.tvMode = 'true';
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    const key = e.key;
    const isArrow =
      key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';

    if (!isArrow) return;

    // Skip when a video player fullscreen/TV-mode already handles arrow zapping
    if (e.defaultPrevented) return;
    if (document.fullscreenElement || document.documentElement.dataset.playerFullscreen === 'true') {
      return;
    }

    const active = document.activeElement as HTMLElement | null;
    const tag = active?.tagName?.toLowerCase() || '';

    // Let users move cursor horizontally inside text inputs/textareas normally
    if (tag === 'input' || tag === 'textarea') {
      const input = active as HTMLInputElement;
      const isTextLike =
        tag === 'textarea' ||
        ['text', 'search', 'email', 'tel', 'password', 'url', 'number'].includes(
          (input.type || 'text').toLowerCase(),
        );
      if (isTextLike && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        return;
      }
    }
    if (tag === 'select') return;

    const root = getNavigationRoot();
    const candidates = getFocusableCandidates(root);
    if (candidates.length === 0) return;

    // If nothing focused yet inside the active root, focus the first sensible item
    if (!active || active === document.body || !root.contains(active) || !isElementVisible(active)) {
      const initial =
        candidates.find((c) => c.dataset.tvAutofocus === 'true') ||
        candidates.find((c) => c.closest('main')) ||
        candidates[0];
      if (initial) {
        e.preventDefault();
        initial.focus({ preventScroll: true });
        initial.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        document.documentElement.dataset.tvNavActive = 'true';
      }
      return;
    }

    const dirMap: Record<string, Direction> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const next = findNextElement(active, candidates, dirMap[key]);
    if (next) {
      e.preventDefault();
      next.focus({ preventScroll: true });
      next.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      document.documentElement.dataset.tvNavActive = 'true';
    }
  };

  // Hide strong TV remote ring when user taps with touch/mouse on phone/PC
  const clearNavRingOnPointer = () => {
    delete document.documentElement.dataset.tvNavActive;
  };

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('pointerdown', clearNavRingOnPointer, { passive: true });

  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('pointerdown', clearNavRingOnPointer);
  };
}

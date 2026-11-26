import { useEffect, useRef } from 'react';

const MAX_RIPPLES = 4;
const RIPPLE_LIFETIME_MS = 620;

/** One lightweight, decorative pointer ripple layer shared by the whole app. */
export function LiquidMotionLayer() {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const timers = new Set<number>();
    const onPointerDown = (event: PointerEvent) => {
      if (reducedMotion.matches || document.visibilityState !== 'visible' || !event.isPrimary) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('button, a[href], [role="button"], [role="tab"]')) return;
      if (target.closest('[data-liquid-ripple="off"], input, textarea, select, [contenteditable="true"], canvas, .cm-editor, .excalidraw')) return;

      while (layer.childElementCount >= MAX_RIPPLES) layer.firstElementChild?.remove();
      const ripple = document.createElement('span');
      ripple.className = 'nexora-liquid-ripple';
      ripple.style.left = `${event.clientX}px`;
      ripple.style.top = `${event.clientY}px`;
      layer.appendChild(ripple);
      const timer = window.setTimeout(() => {
        ripple.remove();
        timers.delete(timer);
      }, RIPPLE_LIFETIME_MS);
      timers.add(timer);
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      timers.forEach(window.clearTimeout);
      layer.replaceChildren();
    };
  }, []);

  return <div ref={layerRef} className="nexora-liquid-ripple-layer" aria-hidden="true" />;
}

export interface MediaRect { left: number; top: number; width: number; height: number }
export interface ViewportRect { left: number; top: number; width: number; height: number }

/** Content box of video rendered with object-fit: contain, including letterboxing offsets. */
export function containedMediaRect(containerWidth: number, containerHeight: number, mediaWidth: number, mediaHeight: number): MediaRect {
  const safeMediaWidth = Math.max(1, mediaWidth); const safeMediaHeight = Math.max(1, mediaHeight);
  const scale = Math.min(Math.max(0, containerWidth) / safeMediaWidth, Math.max(0, containerHeight) / safeMediaHeight);
  const width = safeMediaWidth * scale; const height = safeMediaHeight * scale;
  return { left: (containerWidth - width) / 2, top: (containerHeight - height) / 2, width, height };
}

/** Convert client coordinates to normalized media coordinates; bars are not drawable. */
export function normalizedMediaPoint(clientX: number, clientY: number, viewport: ViewportRect, mediaWidth: number, mediaHeight: number): { x: number; y: number } | null {
  const content = containedMediaRect(viewport.width, viewport.height, mediaWidth, mediaHeight);
  if (!content.width || !content.height) return null;
  const x = (clientX - viewport.left - content.left) / content.width;
  const y = (clientY - viewport.top - content.top) / content.height;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

/** Reject stale snapshots and old presentation sessions after reconnect. */
export function shouldApplyAnnotationSnapshot(currentPresentationVersion: number, currentAnnotationVersion: number, incomingPresentationVersion: number, incomingAnnotationVersion: number): boolean {
  return incomingPresentationVersion > currentPresentationVersion
    || incomingPresentationVersion === currentPresentationVersion && incomingAnnotationVersion > currentAnnotationVersion;
}

export interface ValidatableAnnotation { id: unknown; tool: unknown; color: unknown; points: unknown }
export function isValidAnnotationSnapshot(value: unknown): value is ValidatableAnnotation[] {
  if (!Array.isArray(value) || value.length > 500 || new TextEncoder().encode(JSON.stringify(value)).length > 220_000) return false;
  return value.every((stroke) => stroke && typeof stroke.id === 'string' && stroke.id.length > 0 && stroke.id.length <= 80
    && ['pen', 'highlighter', 'eraser', 'arrow', 'rectangle', 'text', 'laser'].includes(String(stroke.tool))
    && typeof stroke.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(stroke.color)
    && Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.length <= 600
    && (stroke.tool !== 'text' || typeof stroke.text === 'string' && stroke.text.length > 0 && stroke.text.length <= 500)
    && stroke.points.every((point: any) => point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1));
}

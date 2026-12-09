/**
 * Shared geometry/style helpers used by more than one widget face.
 *
 * These used to be module-private functions inside the single-file renderer. Extracting them turned
 * out to be worthwhile on its own: they are pure and now directly testable.
 */
import React from 'react';

export function clampRadius(radius: number, w: number, h: number): number {
  return Math.max(0, Math.min(radius, w / 2, h / 2));
}

export function parseItemList(raw: string | undefined, fallback: string[]): string[] {
  const list = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : fallback;
}

export function buildFillStyle(bg: string, bgEnd?: string, angle = 135): React.CSSProperties {
  if (bgEnd && /^#[0-9a-fA-F]{6}$/.test(bgEnd.trim())) {
    return { background: `linear-gradient(${angle}deg, ${bg}, ${bgEnd.trim()})` };
  }
  return { backgroundColor: bg };
}

export function buildElevationShadow(elevation?: number, fallback?: string): string | undefined {
  const e = Number(elevation ?? 0);
  if (e <= 0) return fallback;
  const blur = Math.round(e * 2.4);
  const y = Math.max(1, Math.round(e * 0.75));
  const alpha = Math.min(0.32, 0.08 + e * 0.014).toFixed(2);
  return `0 ${y}px ${blur}px rgba(15, 23, 42, ${alpha})`;
}

export function buildBorderCss(width?: number, color?: string): string | undefined {
  const w = Number(width ?? 0);
  if (w <= 0) return undefined;
  return `${w}px solid ${color && color.trim() ? color : '#CBD5E1'}`;
}

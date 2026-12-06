export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapResult {
  x: number;
  y: number;
  guidesV: number[];
  guidesH: number[];
}

export function snapToGrid(value: number, grid: number): number {
  return grid > 0 ? Math.round(value / grid) * grid : Math.round(value);
}

function pts(a: number, len: number): [number, number, number] {
  return [a, a + len / 2, a + len];
}

function solve(
  a: number,
  len: number,
  targets: number[],
  grid: number,
  useGrid: boolean,
  useGuides: boolean,
  threshold: number,
): number {
  if (useGuides) {
    let best: number | null = null;
    for (const p of pts(a, len)) {
      for (const t of targets) {
        const d = t - p;
        if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) {
          best = d;
        }
      }
    }
    if (best !== null) return a + best;
  }
  return useGrid ? snapToGrid(a, grid) : Math.round(a);
}

export function snapMove(
  box: Rect,
  others: Rect[],
  grid: number,
  useGrid: boolean,
  useGuides: boolean,
  threshold: number,
): SnapResult {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const o of others) {
    xs.push(...pts(o.x, o.w));
    ys.push(...pts(o.y, o.h));
  }
  const x = solve(box.x, box.w, xs, grid, useGrid, useGuides, threshold);
  const y = solve(box.y, box.h, ys, grid, useGrid, useGuides, threshold);
  const guidesV: number[] = [];
  const guidesH: number[] = [];

  if (useGuides) {
    const seenV = new Set<number>();
    for (const p of pts(x, box.w)) {
      for (const t of xs) {
        if (Math.abs(t - p) < 0.6 && !seenV.has(t)) {
          seenV.add(t);
          guidesV.push(t);
        }
      }
    }
    const seenH = new Set<number>();
    for (const p of pts(y, box.h)) {
      for (const t of ys) {
        if (Math.abs(t - p) < 0.6 && !seenH.has(t)) {
          seenH.add(t);
          guidesH.push(t);
        }
      }
    }
  }

  return { x, y, guidesV, guidesH };
}

export function hitTestArea(rects: Rect[], area: Rect): number[] {
  const result: number[] = [];
  const ax2 = area.x + area.w;
  const ay2 = area.y + area.h;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (area.x < r.x + r.w && ax2 > r.x && area.y < r.y + r.h && ay2 > r.y) {
      result.push(i);
    }
  }
  return result;
}

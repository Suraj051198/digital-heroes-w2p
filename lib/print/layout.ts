/**
 * Text fitting for print placeholders: keep the largest font size in
 * [minPt, maxPt] that fits the box, tightening letter-spacing (tracking)
 * down to minTrackingPt before shrinking further. Single line.
 */

export type MeasureFn = (text: string, sizePt: number) => number;

export interface FitInput {
  text: string;
  measure: MeasureFn;
  boxWidthPt: number;
  boxHeightPt: number;
  minPt: number;
  maxPt: number;
  minTrackingPt: number; // <= 0
}

export interface FitResult {
  sizePt: number;
  trackingPt: number;
  /** true when even minPt with minimum tracking does not fit */
  overflow: boolean;
  widthPt: number;
}

const lineHeightFactor = 1.0; // cap + descender fit inside the box height at this factor

function widthAt(measure: MeasureFn, text: string, size: number, tracking: number): number {
  const gaps = Math.max(0, [...text].length - 1);
  return measure(text, size) + tracking * gaps;
}

function fitsAt(i: FitInput, size: number): boolean {
  if (size * lineHeightFactor > i.boxHeightPt) return false;
  return widthAt(i.measure, i.text, size, i.minTrackingPt) <= i.boxWidthPt;
}

export function fitText(input: FitInput): FitResult {
  const { text, measure, boxWidthPt, minPt, maxPt, minTrackingPt } = input;
  const gaps = Math.max(0, [...text].length - 1);

  // Largest size that can fit (with tracking allowed), via binary search.
  let size: number;
  let overflow = false;
  if (fitsAt(input, maxPt)) {
    size = maxPt;
  } else if (!fitsAt(input, minPt)) {
    size = minPt;
    overflow = true;
  } else {
    let lo = minPt;
    let hi = maxPt;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (fitsAt(input, mid)) lo = mid;
      else hi = mid;
    }
    size = Math.floor(lo * 10) / 10;
  }

  // Use only as much negative tracking as needed at that size.
  const natural = measure(text, size);
  let tracking = 0;
  if (natural > boxWidthPt && gaps > 0) {
    tracking = Math.max(minTrackingPt, (boxWidthPt - natural) / gaps);
  }
  const widthPt = widthAt(measure, text, size, tracking);
  if (widthPt > boxWidthPt + 0.01) overflow = true;

  return { sizePt: size, trackingPt: tracking, overflow, widthPt };
}

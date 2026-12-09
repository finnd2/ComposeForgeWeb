/**
 * The widget-face contract.
 *
 * A *face* is how one widget looks in the studio and in the preview. It is the second of the two
 * implementations of a widget's semantics (the first is the Kotlin emitter), and keeping them behind
 * an explicit interface is what makes the missing-renderer bug impossible to ship silently:
 * `renderers/index.ts` must have an entry for every catalog type, and a test enforces that.
 *
 * Faces receive only what they need — no `doc`, no controller — so they stay pure and testable.
 */
import type React from 'react';
import type { Element, ElementProps } from '../../core/model';

export interface WidgetFaceContext {
  element: Element;
  type: string;
  w: number;
  h: number;
  props: ElementProps;
  /** Text with `appState` interpolation already resolved. */
  text: string;
  subtitle: string;
  trailing: string;
  /** Interactive overrides from the preview runtime (fall back to props when undefined). */
  interactiveText?: string;
  interactiveChecked?: boolean;
  interactiveValue?: number;
  onTextChange?: (val: string) => void;
  onSliderChange?: (val: number) => void;
  onSelectIndex?: (idx: number) => void;
  preserveValue?: string;
  previewMode?: boolean;
  checked: boolean;
  value: number;
  rad: number;
  fillStyle: React.CSSProperties;
  customShadow?: string;
  customBorder?: string;
  baseOpacity: number;
  baseRotation: number;
  wrapVisual: (node: React.ReactNode) => React.ReactNode;
  resolveText: (value: string) => string;
  resolvedMediaSrc: string | null;
  imgError: boolean;
  setImgError: React.Dispatch<React.SetStateAction<boolean>>;
}

export type WidgetFace = (ctx: WidgetFaceContext) => React.ReactNode;

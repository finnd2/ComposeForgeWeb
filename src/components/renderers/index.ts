/**
 * Renderer registry: widget type -> face.
 *
 * **This file is the checklist.** `catalog --gaps` and the renderer-coverage test read it, so a new
 * widget type that is missing here fails the build instead of silently rendering the grey
 * "Plugin · type" fallback on the canvas.
 */
import type { WidgetFace } from './types';
import { TextFace } from './text';
import { ButtonFace } from './button';
import { OutlinedFace } from './outlined';
import { FabFace } from './fab';
import { IconbuttonFace } from './iconbutton';
import { ChipFace } from './chip';
import { BadgeFace } from './badge';
import { TopbarFace } from './topbar';
import { BottombarFace } from './bottombar';
import { RadiogroupFace } from './radiogroup';
import { ListitemFace } from './listitem';
import { ColumnFace } from './column';
import { TextfieldFace } from './textfield';
import { CardFace } from './card';
import { ImageFace } from './image';
import { SwitchFace } from './switch';
import { CheckboxFace } from './checkbox';
import { SliderFace } from './slider';
import { DividerFace } from './divider';
import { LazyListFace } from './lazy-list';
import { ComponentFace } from './component';
import { ProgressFace } from './progress';

/**
 * Types that have a face but are **not** palette widgets: `component` instances are resolved against
 * the project's component library and rendered by `WidgetRenderer` before the face lookup.
 */
export const STRUCTURAL_RENDERERS = ['component'] as const;

export const RENDERERS: Record<string, WidgetFace> = {
  'text': TextFace,
  'button': ButtonFace,
  'outlined': OutlinedFace,
  'fab': FabFace,
  'iconbutton': IconbuttonFace,
  'chip': ChipFace,
  'badge': BadgeFace,
  'topbar': TopbarFace,
  'bottombar': BottombarFace,
  'radiogroup': RadiogroupFace,
  'listitem': ListitemFace,
  'column': ColumnFace,
  'row': ColumnFace,
  'textfield': TextfieldFace,
  'card': CardFace,
  'image': ImageFace,
  'switch': SwitchFace,
  'checkbox': CheckboxFace,
  'slider': SliderFace,
  'divider': DividerFace,
  'lazy-list': LazyListFace,
  'component': ComponentFace,
  'progress': ProgressFace,
};

export type { WidgetFace, WidgetFaceContext } from './types';

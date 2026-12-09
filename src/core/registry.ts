/**
 * Public emitter surface.
 *
 * The implementation moved to `widgets/` (emitter primitives + widget catalog) and `blocks/`
 * (logic block catalog) so neither file grows into an unreviewable thousand-line module as the
 * catalog scales toward hundreds of blocks.
 *
 * Everything here is a re-export: importers — and therefore the golden snapshots — are unaffected.
 */

export {
  emptyFragment,
  kstr,
  kTextTemplate,
  kColor,
  kNum,
  kIdent,
  kConstName,
  kPascal,
  routeOf,
  safePackage,
} from './widgets/shared';

export type {
  BlockFragment,
  BlockDef,
  WidgetDef,
  EmitContextLike,
} from './widgets/shared';

export { WIDGET_DEFS, WIDGET_MAP, getWidgetDef } from './widgets/catalog';

export { BLOCK_DEFS, BLOCK_MAP } from './blocks/catalog';

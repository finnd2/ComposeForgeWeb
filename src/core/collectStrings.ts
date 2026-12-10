/**
 * Collecting a project's translatable strings *before* the emitters run.
 *
 * Why a separate pass: the registry is only complete once every screen has been generated, but
 * `strings.xml` is written by the export step — and a resource that is referenced but not declared is
 * the failure class the export gate already caught once (for identifiers, in P1.2). Collecting first and
 * letting the emitters only *look up* keys makes the reverse impossible: every reference is backed by a
 * declaration because both read the same registry.
 *
 * `collectProjectStrings` in `strings.ts` walks the document; this module adapts it to the exporter's
 * needs without importing the exporter (which would be a cycle).
 */
import type { Project } from './model';
import { StringsRegistry, collectProjectStrings } from './strings';

/**
 * The registry an export uses.
 *
 * The pre-pass declares every string in element order; the emitters then register the same keys again,
 * which is idempotent (same key, same value). The point is not to save work but to make sure a widget
 * that renders text through a path the pre-pass does not model still lands in the registry — the
 * emitter's own registration is the safety net.
 */
export function registryForExport(project: Project): StringsRegistry {
  return collectProjectStrings(project);
}

export { StringsRegistry };

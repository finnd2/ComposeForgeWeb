/**
 * Project schema versioning and forward migrations.
 *
 * Every persisted project carries `schemaVersion`. On load, `normalizeProject` runs the ordered
 * migration chain from the stored version up to `CURRENT_SCHEMA_VERSION` *before* the tolerant
 * normalisation pass, so shape changes have a defined, tested upgrade path instead of relying on
 * defensive defaults forever.
 *
 * Rules for adding a migration:
 *   1. Bump `CURRENT_SCHEMA_VERSION`.
 *   2. Append one entry to `MIGRATIONS` with `from` = previous version.
 *   3. Never edit a released migration — it already ran on real files.
 *   4. Add a fixture of the old shape plus a test asserting the migrated result.
 *
 * The migrations operate on plain `Record<string, unknown>` (pre-normalisation) on purpose: they
 * must not depend on the current TypeScript types, which describe only the newest shape.
 */

import { t } from '../i18n';

export const CURRENT_SCHEMA_VERSION = 4;

export type RawProject = Record<string, unknown>;

export interface MigrationResult {
  project: RawProject;
  /** Version the document was found at (0 = unversioned/legacy). */
  fromVersion: number;
  /** Every migration applied, in order, for diagnostics. */
  applied: number[];
  /** True when the stored version is newer than this build understands. */
  futureVersion: boolean;
}

interface Migration {
  /** Version this migration upgrades from; it produces `from + 1`. */
  from: number;
  id: string;
  describe: string;
  apply: (raw: RawProject) => RawProject;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * v0 → v1: version stamping.
 *
 * v0 is every file written before versioning existed (localStorage key, `.composeforge.json`
 * exports). The shape is already compatible, so this migration only records the version — its
 * purpose is to prove the *mechanism* end to end before a real shape change needs it.
 */
const v0ToV1: Migration = {
  from: 0,
  id: 'stamp-version',
  describe: 'Stamps a schema version onto unversioned legacy projects',
  apply: (raw) => ({ ...raw, schemaVersion: 1 }),
};

/**
 * v1 → v2: normalise element motion and screen transitions into the documented shape.
 *
 * Early builds let `animations` be partially serialised (a preset string instead of the full
 * struct, or a missing screen transition). `normalizeProject` already tolerates that, but doing it
 * here makes the upgrade explicit and testable, and keeps the normaliser from being the only thing
 * standing between an old file and data loss.
 */
const v1ToV2: Migration = {
  from: 1,
  id: 'motion-shape',
  describe: 'Normalises element animation and screen transition records',
  apply: (raw) => {
    const screens = asArray(raw.screens).map((screen) => {
      const rs = asRecord(screen);
      const elements = asArray(rs.elements).map((element) => {
        const re = asRecord(element);
        const anim = re.animations;
        const next: Record<string, unknown> = { ...re };
        if (anim !== undefined && (anim === null || typeof anim !== 'object')) {
          // A bare preset string (or junk) cannot be interpreted → drop so the normaliser applies
          // the documented default rather than silently inventing a half-filled struct.
          delete next.animations;
        }
        return next;
      });
      const nextScreen: Record<string, unknown> = { ...rs, elements };
      if (rs.transition !== undefined && (rs.transition === null || typeof rs.transition !== 'object')) {
        delete nextScreen.transition;
      }
      return nextScreen;
    });
    return { ...raw, screens, schemaVersion: 2 };
  },
};

/**
 * v2 → v3: introduce widget bindings.
 *
 * Binding is additive — an unbound widget keeps its previous behaviour exactly (`bind: ''` means
 * local state), so this migration exists mainly to *stamp* the version and to give the upgrade a
 * tested, named step. Recorded because a migration that does nothing is still a promise that files
 * claiming v3 are v3.
 */
const v2ToV3: Migration = {
  from: 2,
  id: 'widget-binding',
  describe: 'Adds the two-way binding fields to elements (unbound by default)',
  apply: (raw) => {
    const screens = asArray(raw.screens).map((screen) => {
      const rs = asRecord(screen);
      const elements = asArray(rs.elements).map((element) => {
        const re = asRecord(element);
        const props = asRecord(re.props);
        return {
          ...re,
          props: {
            ...props,
            bind: typeof props.bind === 'string' ? props.bind : '',
            bindSaveable: props.bindSaveable !== false,
          },
        };
      });
      return { ...rs, elements };
    });
    return { ...raw, screens, schemaVersion: 3 };
  },
};

/**
 * v3 → v4: components.
 *
 * Additive again: a project without components keeps working untouched, so the migration only stamps
 * the version and the `components` array. Exists because instances resolve masters *by id*, and a file
 * that claims v4 must be guaranteed to have the field rather than relying on the normaliser.
 */
const v3ToV4: Migration = {
  from: 3,
  id: 'components',
  describe: 'Adds the reusable component library (empty for existing projects)',
  apply: (raw) => ({
    ...raw,
    components: Array.isArray(raw.components) ? raw.components : [],
    schemaVersion: 4,
  }),
};

const MIGRATIONS: Migration[] = [v0ToV1, v1ToV2, v2ToV3, v3ToV4];

export const MIGRATION_SUMMARY: ReadonlyArray<{ from: number; to: number; id: string; describe: string }> =
  MIGRATIONS.map((m) => ({ from: m.from, to: m.from + 1, id: m.id, describe: m.describe }));

/** Reads a stored version defensively; anything unparseable is treated as legacy (0). */
export function readSchemaVersion(raw: RawProject): number {
  const value = raw.schemaVersion;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value);
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number.parseInt(value, 10);
  return 0;
}

/**
 * Applies every migration needed to bring `raw` up to `CURRENT_SCHEMA_VERSION`.
 * A project from a *newer* build is returned untouched and flagged — it must never be silently
 * downgraded, or opening a new file in an old build would destroy data.
 */
export function migrateProject(raw: RawProject, targetVersion = CURRENT_SCHEMA_VERSION): MigrationResult {
  const fromVersion = readSchemaVersion(raw);

  if (fromVersion > targetVersion) {
    return { project: raw, fromVersion, applied: [], futureVersion: true };
  }

  let current: RawProject = raw;
  const applied: number[] = [];

  for (let version = fromVersion; version < targetVersion; version += 1) {
    const migration = MIGRATIONS.find((m) => m.from === version);
    if (!migration) {
      // A gap means this build cannot upgrade that version. Stop rather than guess — an
      // incompletely migrated document must not claim a version it does not have.
      break;
    }
    current = migration.apply(current);
    applied.push(version + 1);
  }

  // Stamp the highest version actually reached, never the requested target. Claiming a version
  // we did not migrate to would skip migrations on the next load.
  const reachedVersion = applied.length > 0 ? applied[applied.length - 1] : fromVersion;
  if (applied.length > 0) {
    current = { ...current, schemaVersion: reachedVersion };
  }

  return { project: current, fromVersion, applied, futureVersion: false };
}

/**
 * Human-readable one-liner for the status bar / diagnostics.
 * Uses the i18n catalog so the message follows the studio language.
 */
export function describeMigration(result: MigrationResult): string {
  if (result.futureVersion) {
    return t('migration.future', { from: result.fromVersion });
  }
  if (result.applied.length === 0) return '';
  return t('migration.applied', {
    from: result.fromVersion,
    to: result.applied[result.applied.length - 1],
  });
}

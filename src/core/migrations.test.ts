import { describe, it, expect } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATION_SUMMARY,
  describeMigration,
  migrateProject,
  readSchemaVersion,
} from './migrations';
import { createEmptyProject, normalizeProject } from './model';
import { createDemoProject } from './demo';

/** A v0 file as older builds actually wrote it: no version, partly-shaped motion. */
function legacyV0File() {
  return {
    name: 'Altprojekt',
    packageName: 'com.example.legacy',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_a',
    screens: [
      {
        id: 'scr_a',
        name: 'A',
        bg: '#FFFFFF',
        // `animations` was serialised as a bare preset string by an early build
        elements: [{ id: 'el_1', type: 'text', name: 'Titel', x: 0, y: 0, w: 100, h: 30, animations: 'fade' }],
        // transition missing entirely
      },
    ],
    connections: [],
    sharedState: [],
    plugins: { enabled: [], custom: [] },
    extensions: {},
  } as Record<string, unknown>;
}

describe('schema versioning', () => {
  it('treats an unversioned document as legacy v0', () => {
    expect(readSchemaVersion({})).toBe(0);
    expect(readSchemaVersion({ schemaVersion: '2' })).toBe(2);
    expect(readSchemaVersion({ schemaVersion: -1 })).toBe(0);
    expect(readSchemaVersion({ schemaVersion: 'not-a-number' })).toBe(0);
  });

  it('migrates a legacy file up to the current version', () => {
    const result = migrateProject(legacyV0File());
    expect(result.futureVersion).toBe(false);
    expect(result.fromVersion).toBe(0);
    expect(result.project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    // Every migration between 0 and current ran, in order
    expect(result.applied).toEqual(
      Array.from({ length: CURRENT_SCHEMA_VERSION }, (_, i) => i + 1),
    );
  });

  it('drops an uninterpretable motion record so the documented default applies', () => {
    const result = migrateProject(legacyV0File());
    const screen = (result.project.screens as Array<Record<string, unknown>>)[0];
    const element = (screen.elements as Array<Record<string, unknown>>)[0];
    expect(element.animations).toBeUndefined();
    expect(screen.transition).toBeUndefined();
  });

  it('is a no-op for a document already at the current version', () => {
    const result = migrateProject({ ...legacyV0File(), schemaVersion: CURRENT_SCHEMA_VERSION });
    expect(result.applied).toEqual([]);
    expect(result.project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('never downgrades a document from a newer build', () => {
    const future = { ...legacyV0File(), schemaVersion: CURRENT_SCHEMA_VERSION + 5 };
    const result = migrateProject(future);
    expect(result.futureVersion).toBe(true);
    expect(result.applied).toEqual([]);
    expect(result.project).toBe(future); // untouched, same reference
    expect(describeMigration(result)).toMatch(/newer version/i);
  });

  it('stops at a gap instead of claiming a version it did not reach', () => {
    const result = migrateProject({}, MIGRATION_SUMMARY.length + 10);
    expect(result.applied).toEqual(
      Array.from({ length: CURRENT_SCHEMA_VERSION }, (_, i) => i + 1),
    );
    // Only the versions actually migrated are claimed, never the unreachable target
    expect(result.project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.project.schemaVersion).not.toBe(MIGRATION_SUMMARY.length + 10);
  });

  it('describes the migration for the status bar', () => {
    const result = migrateProject(legacyV0File());
    // Derived from the constant: a hardcoded target version rots on every schema bump.
    expect(describeMigration(result)).toContain(`0 → ${CURRENT_SCHEMA_VERSION}`);
  });
});

describe('normalizeProject after migration', () => {
  it('always stamps the current version', () => {
    const project = normalizeProject(legacyV0File());
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('reports migration facts to the caller once', () => {
    const seen: number[] = [];
    normalizeProject(legacyV0File(), { onMigration: (r) => seen.push(r.fromVersion) });
    expect(seen).toEqual([0]);
  });

  it('produces a usable project from a legacy file', () => {
    const project = normalizeProject(legacyV0File());
    expect(project.screens).toHaveLength(1);
    expect(project.screens[0].elements[0].id).toBe('el_1');
    // default motion is restored by the normaliser, not the migration
    expect(project.screens[0].elements[0].animations?.enter.preset).toBe('none');
  });

  it('round-trips a current project without loss', () => {
    const original = createDemoProject();
    const roundTripped = normalizeProject(JSON.parse(JSON.stringify(original)));
    expect(roundTripped.schemaVersion).toBe(original.schemaVersion);
    expect(roundTripped.screens.length).toBe(original.screens.length);
    expect(roundTripped.name).toBe(original.name);
    expect(JSON.stringify(roundTripped)).toBe(JSON.stringify(original));
  });

  it('stamps new projects from createEmptyProject', () => {
    expect(createEmptyProject().schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});

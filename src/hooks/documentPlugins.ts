/**
 * Plugin enable/disable and the custom-plugin list.
 *
 * Small, but the invariants are easy to break and invisible in the UI:
 *
 *   - removing a custom manifest must also drop its id from `enabled`, or the project carries an
 *     enabled plugin that no longer exists;
 *   - adding a manifest enables it — the alternative is a user who installed a plugin and sees
 *     nothing happen;
 *   - re-adding a manifest replaces it rather than duplicating the id.
 */
import type { PluginManifest } from '../core/plugins';
import type { Project } from '../core/model';

/** Idempotent: enabling an enabled plugin (or disabling a disabled one) leaves the list identical. */
export function setPluginEnabled(project: Project, pluginId: string, enabled: boolean): void {
  const current = project.plugins.enabled;
  const has = current.includes(pluginId);
  if (enabled && !has) project.plugins.enabled = [...current, pluginId];
  if (!enabled && has) project.plugins.enabled = current.filter((id) => id !== pluginId);
}

/** Adds or replaces a custom manifest, and enables it. Replacing keeps a single entry per id. */
export function upsertCustomPlugin(project: Project, manifest: PluginManifest): void {
  project.plugins.custom = [...project.plugins.custom.filter((c) => c.id !== manifest.id), manifest];
  if (!project.plugins.enabled.includes(manifest.id)) project.plugins.enabled.push(manifest.id);
}

export function removeCustomPluginFrom(project: Project, pluginId: string): void {
  project.plugins.custom = project.plugins.custom.filter((c) => c.id !== pluginId);
  project.plugins.enabled = project.plugins.enabled.filter((id) => id !== pluginId);
}

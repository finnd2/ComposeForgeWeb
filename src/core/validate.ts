/**
 * Project validation.
 *
 * Runs in dev and before every export. Its job is to catch states the editor should not have been
 * able to produce — dangling references, duplicate ids, blocks pointing at deleted things — so a
 * project that cannot compile or navigate is never silently shipped.
 *
 * Split into `error` (would break the generated app or corrupt the document) and `warning`
 * (suspicious but legal, e.g. an element outside the device bounds).
 */

import {
  allElements,
  isStackContainer,
  type Project,
  type Screen,
} from './model';
import { BLOCK_MAP, kIdent } from './registry';
import { getEnabledPluginBlocks } from './plugins';
import { conditionIdentifiers, isValidCondition } from './visibility';
import { resolveBinding } from './bindings';
import { findComponent } from './model';

export type ValidationSeverity = 'error' | 'warning';

export type ValidationCode =
  | 'duplicate-id'
  | 'missing-screen'
  | 'start-screen-missing'
  | 'empty-state-name'
  | 'duplicate-state-name'
  | 'invalid-state-initial'
  | 'dangling-connection'
  | 'connection-target-missing'
  | 'block-target-missing'
  | 'block-unknown-type'
  | 'block-unknown-state'
  | 'block-op-type-mismatch'
  | 'invalid-visible-when'
  | 'unknown-state-in-condition'
  | 'element-out-of-bounds'
  | 'container-cycle'
  | 'invalid-package-name'
  | 'invalid-binding'
  | 'component-missing'
  | 'component-cycle'
  | 'empty-block-set';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: ValidationCode;
  message: string;
  /** Where the problem is, for jumping to it in the UI. */
  screenId?: string;
  elementId?: string;
  blockId?: string;
  connectionId?: string;
}

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/** Blocks that address another element and therefore need a resolvable target. */
const ELEMENT_TARGET_BLOCKS = new Set(['toggle', 'show', 'hide', 'setText', 'validate_input']);
/** Blocks that address a shared state variable. */
const STATE_TARGET_BLOCKS = new Set(['set_state', 'mutate_state']);

export interface ValidateOptions {
  /** Health check for an expression; injectable so validation stays testable and DOM-free. */
  isExpressionValid?: (expr: string) => boolean;
}

export function validateProject(project: Project, options: ValidateOptions = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const isExpressionValid = options.isExpressionValid ?? isValidCondition;

  // ── identity ───────────────────────────────────────────────────────────────
  const seenIds = new Map<string, string>();
  const dup = (id: string, where: string) => {
    if (seenIds.has(id)) {
      issues.push({
        severity: 'error',
        code: 'duplicate-id',
        message: `Id "${id}" is used more than once (${seenIds.get(id)} and ${where})`,
      });
    } else {
      seenIds.set(id, where);
    }
  };

  for (const screen of project.screens) dup(screen.id, `screen "${screen.name}"`);
  for (const el of allElements(project)) dup(el.id, `element "${el.name}"`);
  for (const conn of project.connections) dup(conn.id, 'connection');
  for (const sv of project.sharedState) dup(sv.id, `state "${sv.name}"`);

  // ── project-level ──────────────────────────────────────────────────────────
  if (project.screens.length === 0) {
    issues.push({
      severity: 'error',
      code: 'missing-screen',
      message: 'The project has no screens.',
    });
  }

  if (!project.screens.some((s) => s.id === project.startScreen)) {
    issues.push({
      severity: 'error',
      code: 'start-screen-missing',
      message: `The start screen "${project.startScreen}" does not exist.`,
    });
  }

  if (!PACKAGE_RE.test(project.packageName)) {
    issues.push({
      severity: 'error',
      code: 'invalid-package-name',
      message: `"${project.packageName}" is not a valid Android package name (expected e.g. com.example.app).`,
    });
  }

  // ── shared state ──────────────────────────────────────────────────────────
  const stateNames = new Set<string>();
  // Conditions reference `appState.<ident>`, so compare against the *sanitised* names.
  const declaredStateNames = new Set(project.sharedState.map((sv) => kIdent(sv.name)));
  for (const sv of project.sharedState) {
    if (!sv.name.trim()) {
      issues.push({
        severity: 'error',
        code: 'empty-state-name',
        message: 'A shared state variable has no name.',
      });
      continue;
    }
    if (!IDENT_RE.test(sv.name)) {
      issues.push({
        severity: 'warning',
        code: 'empty-state-name',
        message: `State name "${sv.name}" is not a valid Kotlin identifier and will be rewritten.`,
      });
    }
    if (stateNames.has(sv.name)) {
      issues.push({
        severity: 'error',
        code: 'duplicate-state-name',
        message: `Shared state "${sv.name}" is declared twice — this produces conflicting declarations.`,
      });
    }
    stateNames.add(sv.name);

    if (sv.initial.trim() === '') {
      issues.push({
        severity: 'warning',
        code: 'invalid-state-initial',
        message: `State "${sv.name}" has no initial value; a default will be used.`,
      });
    } else if (sv.type === 'Int' && !/^-?\d+$/.test(sv.initial.trim())) {
      issues.push({
        severity: 'error',
        code: 'invalid-state-initial',
        message: `State "${sv.name}" is Int but its initial value "${sv.initial}" is not an integer.`,
      });
    } else if (sv.type === 'Float' && !/^-?\d+(\.\d+)?f?$/.test(sv.initial.trim())) {
      issues.push({
        severity: 'error',
        code: 'invalid-state-initial',
        message: `State "${sv.name}" is Float but its initial value "${sv.initial}" is not a number.`,
      });
    } else if (sv.type === 'Boolean' && !/^(true|false)$/.test(sv.initial.trim())) {
      issues.push({
        severity: 'error',
        code: 'invalid-state-initial',
        message: `State "${sv.name}" is Boolean but its initial value "${sv.initial}" is not true/false.`,
      });
    }
  }

  // ── elements & blocks ────────────────────────────────────────────────────
  const elementIds = new Set(allElements(project).map((e) => e.id));
  const pluginBlocks = new Set(getEnabledPluginBlocks(project.plugins).map((b) => b.type));

  for (const screen of project.screens) {
    for (const el of screen.elements) {
      // geometry: an element entirely outside the device is almost always a mistake
      if (
        el.x + el.w <= 0
        || el.y + el.h <= 0
        || el.x >= project.device.w
        || el.y >= project.device.h
      ) {
        issues.push({
          severity: 'warning',
          code: 'element-out-of-bounds',
          message: `"${el.name}" lies outside the ${project.device.w}×${project.device.h} device area and will not be visible.`,
          screenId: screen.id,
          elementId: el.id,
        });
      }

      if (el.visibleWhen && el.visibleWhen.trim() && !isExpressionValid(el.visibleWhen)) {
        issues.push({
          severity: 'error',
          code: 'invalid-visible-when',
          message: `The visibility condition "${el.visibleWhen}" on "${el.name}" cannot be parsed.`,
          screenId: screen.id,
          elementId: el.id,
        });
      } else if (el.visibleWhen && el.visibleWhen.trim()) {
        // A condition that reads a name the project never declared cannot compile: Kotlin would see
        // `appState.<name>` on an AppState without that property. Catching it here names the element.
        for (const name of conditionIdentifiers(el.visibleWhen)) {
          if (declaredStateNames.has(kIdent(name))) continue;
          issues.push({
            severity: 'error',
            code: 'unknown-state-in-condition',
            message: `The visibility condition on "${el.name}" reads "${name}", which is not a declared shared state.`,
            screenId: screen.id,
            elementId: el.id,
          });
        }
      }

      // Binding problems are errors, not warnings: a text field bound to a Boolean compiles fine and
      // then misbehaves at runtime, which is the most expensive kind of bug to find.
      for (const problem of resolveBinding(el, project).problems) {
        issues.push({
          severity: 'error',
          code: 'invalid-binding',
          message: problem,
          screenId: screen.id,
          elementId: el.id,
        });
      }
      if (el.type === 'component') {
        const componentId = String(el.props.componentId ?? '');
        if (!componentId) {
          issues.push({
            severity: 'error',
            code: 'component-missing',
            message: `"${el.name}" is a component instance without a template; assign one.`,
            screenId: screen.id,
            elementId: el.id,
          });
        } else if (!findComponent(project, componentId)) {
          issues.push({
            severity: 'error',
            code: 'component-missing',
            message: `"${el.name}" points at a component template that no longer exists.`,
            screenId: screen.id,
            elementId: el.id,
          });
        }
      }

      for (const block of el.blocks) {
        if (!block.enabled) continue;
        if (block.kind === 'custom') continue;

        const known = BLOCK_MAP[block.type] || pluginBlocks.has(block.type);
        if (!known) {
          issues.push({
            severity: 'error',
            code: 'block-unknown-type',
            message: `"${el.name}" uses block type "${block.type}", which no longer exists (was a plugin disabled?).`,
            screenId: screen.id,
            elementId: el.id,
            blockId: block.id,
          });
          continue;
        }

        if (ELEMENT_TARGET_BLOCKS.has(block.type)) {
          const target = block.params.targetEl ?? '';
          if (target && !elementIds.has(target)) {
            issues.push({
              severity: 'error',
              code: 'block-target-missing',
              message: `Block "${block.type}" on "${el.name}" targets an element that no longer exists.`,
              screenId: screen.id,
              elementId: el.id,
              blockId: block.id,
            });
          }
        }

        if (STATE_TARGET_BLOCKS.has(block.type)) {
          const name = (block.params.name ?? '').trim();
          if (name && !stateNames.has(name)) {
            issues.push({
              severity: 'warning',
              code: 'block-unknown-state',
              message: `Block "${block.type}" on "${el.name}" writes to state "${name}", which is not declared in this project.`,
              screenId: screen.id,
              elementId: el.id,
              blockId: block.id,
            });
          }
          // `mutate_state` with `op: toggle` emits `appState.x = !appState.x`. For an Int or String
          // that is a Kotlin compile error, and the preview used to "helpfully" turn the value into a
          // Boolean — so the studio showed a toggle that the app could never compile.
          if (block.type === 'mutate_state' && (block.params.op ?? 'increment') === 'toggle') {
            const decl = project.sharedState.find((sv) => kIdent(sv.name) === kIdent(name));
            if (decl && decl.type !== 'Boolean') {
              issues.push({
                severity: 'error',
                code: 'block-op-type-mismatch',
                message: `Block "mutate_state" on "${el.name}" toggles "${decl.name}", which is ${decl.type}. Toggle needs Boolean — use +1/-1 or clear instead.`,
                screenId: screen.id,
                elementId: el.id,
                blockId: block.id,
              });
            }
          }
        }
      }
    }

    // container geometry: a container that contains itself is impossible to lay out
    for (const container of screen.elements.filter((e) => isStackContainer(e.type))) {
      if (
        container.x >= container.x + container.w
        || container.y >= container.y + container.h
        || container.w <= 0
        || container.h <= 0
      ) {
        issues.push({
          severity: 'error',
          code: 'container-cycle',
          message: `Container "${container.name}" has a non-positive size.`,
          screenId: screen.id,
          elementId: container.id,
        });
      }
    }
  }

  // ── connections ──────────────────────────────────────────────────────────
  const screenIds = new Set(project.screens.map((s) => s.id));
  for (const conn of project.connections) {
    if (!elementIds.has(conn.from)) {
      issues.push({
        severity: 'error',
        code: 'dangling-connection',
        message: `A connection starts at an element that no longer exists.`,
        connectionId: conn.id,
      });
      continue;
    }
    if (conn.action === 'navigate' || conn.action === 'navigateAndClear') {
      if (!conn.targetScreen || !screenIds.has(conn.targetScreen)) {
        issues.push({
          severity: 'error',
          code: 'connection-target-missing',
          message: `A navigation connection has no valid target screen.`,
          connectionId: conn.id,
        });
      }
    } else if (conn.action !== 'popBackStack') {
      if (!conn.targetEl || !elementIds.has(conn.targetEl)) {
        issues.push({
          severity: 'error',
          code: 'connection-target-missing',
          message: `A "${conn.action}" connection has no valid target element.`,
          connectionId: conn.id,
        });
      }
    }
  }

  // ── Component library ────────────────────────────────────────────────────────────────
  // A component whose master contains a component instance would emit a composable that calls itself.
  // Nested components are a legitimate future feature; silently emitting infinite recursion is not.
  for (const def of project.components) {
    for (const inner of def.elements) {
      if (inner.type === 'component') {
        issues.push({
          severity: 'error',
          code: 'component-cycle',
          message: `Component "${def.name}" contains another component; nesting is not supported yet and would recurse at runtime.`,
        });
      }
    }
  }

  return issues;
}

export function validationErrors(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'error');
}

/** Compact report for the export gate / diagnostics. */
export function formatValidationIssues(issues: ValidationIssue[], limit = 15): string {
  if (issues.length === 0) return '';
  const lines = issues
    .slice(0, limit)
    .map((i) => `  ${i.severity === 'error' ? '✗' : '!'} [${i.code}] ${i.message}`);
  if (issues.length > limit) lines.push(`  … and ${issues.length - limit} more`);
  return lines.join('\n');
}

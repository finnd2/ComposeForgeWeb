/**
 * The `// [Block] …` comment above emitted Kotlin.
 *
 * One function per block kind, because this comment is the export's primary review surface: it is how
 * a reader of the generated file maps a line of Kotlin back to the element and block that produced it.
 * An explicit `block.comment` always wins — the author's words are more useful than a generated label.
 */
import { findElement, findScreen, type Block, type Element, type Project } from './model';
import { BLOCK_MAP } from './registry';
import { commentLine } from './kotlinText';

export function blockComment(block: Block, el: Element, project: Project): string {
  if (block.comment.trim()) return commentLine(block.comment);
  if (block.type === 'widget') return commentLine(`[Widget] ${el.name} (${el.type})`);
  if (block.auto && block.params.autoKind === 'actionId') {
    return commentLine(`[Action] ${el.actionId || 'kein Action-ID'}`);
  }
  if (block.auto && block.params.connectionId) {
    const conn = project.connections.find((c) => c.id === block.params.connectionId);
    if (conn) {
      if (conn.action === 'popBackStack') {
        return commentLine('[Verbindung] Zurück (popBackStack)');
      }
      let target = '?';
      if (conn.action === 'navigate' || conn.action === 'navigateAndClear') {
        target = findScreen(project, conn.targetScreen || '')?.name ?? '?';
      } else {
        target = findElement(project, conn.targetEl || '')?.name ?? '?';
      }
      const labels: Record<string, string> = {
        navigate: 'Navigation',
        popBackStack: 'Zurück',
        navigateAndClear: 'Navigation & Stack leeren',
        toggle: 'Sichtbarkeit umschalten',
        show: 'Einblenden',
        hide: 'Ausblenden',
        setText: 'Text setzen',
      };
      return commentLine(`[Verbindung] ${labels[conn.action] ?? conn.action} → ${target}`);
    }
  }
  if (block.kind === 'custom') {
    const first = block.code.split(/\r?\n/).find((l) => l.trim())?.trim() ?? block.slot;
    return commentLine(`[Custom] ${first.slice(0, 60)}`);
  }
  if (BLOCK_MAP[block.type]) {
    return commentLine(`[${BLOCK_MAP[block.type].label}]`);
  }
  return commentLine(`[${block.type}]`);
}


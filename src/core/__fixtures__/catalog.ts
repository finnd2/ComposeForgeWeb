/**
 * Fixture builders for golden-file tests.
 *
 * The catalogs are derived from `WIDGET_DEFS` / `BLOCK_DEFS`, so **a new widget or block cannot be
 * added without a fixture appearing automatically** — which means it cannot be added without its
 * emitted Kotlin being reviewed in a snapshot diff.
 */
import {
  BASE_PROPS,
  createBlock,
  createEmptyProject,
  ensureProjectBlocks,
  type Block,
  type Element,
  type ElementProps,
  type Project,
} from '../model';
import { BLOCK_DEFS, WIDGET_DEFS, WIDGET_MAP } from '../registry';
import { createDefaultMotion } from '../motion';

export function fixtureElement(
  type: string,
  id: string,
  overrides: Partial<Element> = {},
  props: Partial<ElementProps> = {},
): Element {
  const def = WIDGET_MAP[type];
  return {
    id,
    type,
    name: overrides.name ?? def?.label ?? type,
    x: overrides.x ?? 16,
    y: overrides.y ?? 16,
    w: overrides.w ?? def?.w ?? 200,
    h: overrides.h ?? def?.h ?? 48,
    actionId: overrides.actionId ?? '',
    props: { ...BASE_PROPS, ...(def?.props ?? {}), ...props },
    scaleMode: overrides.scaleMode ?? 'inherit',
    blocks: overrides.blocks ?? [],
    visibleWhen: overrides.visibleWhen,
    animations: overrides.animations ?? createDefaultMotion(),
  };
}

/** A project with shared state and two screens, so navigation blocks have real targets. */
export function fixtureBaseProject(): Project {
  const project = createEmptyProject();
  project.name = 'Fixture';
  project.packageName = 'com.example.fixture';
  project.sharedState = [
    { id: 'sv_str', name: 'title', type: 'String', initial: '"Start"' },
    { id: 'sv_int', name: 'counter', type: 'Int', initial: '3' },
    { id: 'sv_bool', name: 'isOn', type: 'Boolean', initial: 'false' },
  ];
  project.screens[0].id = 'scr_main';
  project.screens[0].name = 'Main';
  project.screens.push({
    id: 'scr_detail',
    name: 'Detail',
    bg: '#FFFFFF',
    elements: [],
    statusBarsPadding: null,
    scrollable: false,
  });
  project.startScreen = 'scr_main';
  return project;
}

/**
 * One screen containing exactly one instance of every registered widget.
 * Layout is a simple grid so container membership does not accidentally claim children.
 */
export function buildWidgetCatalogProject(): Project {
  const project = fixtureBaseProject();
  const elements: Element[] = [];

  WIDGET_DEFS.forEach((def, index) => {
    const id = `w_${def.type}`;
    const isContainer = def.type === 'column' || def.type === 'row';
    elements.push(
      fixtureElement(
        def.type,
        id,
        {
          name: def.label,
          x: 8 + (index % 3) * 118,
          y: 8 + Math.floor(index / 3) * 180,
          w: isContainer ? 100 : def.w,
          h: isContainer ? 80 : def.h,
          actionId: def.event === 'click' ? `act_${def.type}` : '',
        },
        // Give text-ish widgets real content so string escaping is exercised.
        def.acceptsText ? { text: `Wert für ${def.label}` } : {},
      ),
    );
  });

  project.screens[0].elements = elements;
  ensureProjectBlocks(project);
  return project;
}

/** Params that make each built-in block actually emit something. */
function paramsFor(blockType: string, project: Project, hostId: string): Record<string, string> {
  const otherElement = project.screens[0].elements.find((e) => e.id !== hostId);
  switch (blockType) {
    case 'navigate':
    case 'navigateAndClear':
      return { targetScreen: 'scr_detail' };
    case 'toggle':
    case 'show':
    case 'hide':
    case 'setText':
      return { targetEl: otherElement?.id ?? '', text: 'Hallo „Welt“ ${appState.title}' };
    case 'set_state':
      return { name: 'title', value: '"neu"' };
    case 'mutate_state':
      return { name: 'counter', op: 'increment', amount: '2' };
    case 'dispatch':
      return { actionId: 'do_thing', payload: '' };
    case 'log':
      return { message: 'Fixture-Log' };
    case 'toast':
      return { message: 'Gespeichert' };
    case 'show_dialog':
      return { title: 'Sicher?', message: 'Wirklich löschen?', confirmText: 'Ja', cancelText: 'Nein' };
    case 'show_snackbar':
      return { message: 'Erledigt' };
    case 'validate_input':
      return { targetEl: 'w_textfield', rule: 'email', errorMessage: 'Bitte E-Mail prüfen.' };
    case 'http_get':
      return {
        url: 'https://api.example.com/status',
        targetState: 'title',
        jsonField: 'status.text',
        fallback: 'offline',
      };
    default:
      return {};
  }
}

/**
 * One screen per block type: a Button hosts the block, plus a textfield + second element so
 * cross-element blocks resolve. Snapshots therefore cover every block's emitted Kotlin.
 */
export function buildBlockCatalogProjects(): Array<{ type: string; project: Project }> {
  return BLOCK_DEFS.filter((def) => def.type !== 'widget').map((def) => {
    const project = fixtureBaseProject();
    const host = fixtureElement('button', 'host_btn', { name: 'Host', actionId: 'host_action' });
    const field = fixtureElement('textfield', 'w_textfield', { name: 'E-Mail' });
    const label = fixtureElement('text', 'w_label', { name: 'Label' }, { text: 'Start' });

    const block: Block = createBlock(def.type, {
      params: { ...def.defaults, ...paramsFor(def.type, project, host.id) },
    });
    host.blocks = [createBlock('widget', { id: 'auto_widget', kind: 'prefab', auto: true }), block];

    project.screens[0].elements = [host, field, label];
    ensureProjectBlocks(project);
    return { type: def.type, project };
  });
}

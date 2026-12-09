/**
 * Large-project fixture: **50 screens / 5 000 elements**.
 *
 * Used by the P0-G measurement (§7.3 of `docs/P0_HOTFIX_PLAN.md`) to record how the studio behaves at
 * a size a real design system reaches quickly. Deliberately built from the real catalogs and the real
 * `createEmptyProject()` / `cloneProject()` paths, so the fixture cannot drift away from the model.
 *
 * Keep it out of component tests: 5 000 elements is cheap to *build* (~10 ms) but expensive to render.
 */
import {
  BASE_PROPS,
  createBlock,
  createEmptyProject,
  type Connection,
  type Project,
  type Screen,
} from '../model';
import { WIDGET_DEFS } from '../registry';

export const SCALE_SCREENS = 50;
export const SCALE_ELEMENTS_PER_SCREEN = 100;
export const SCALE_ELEMENT_COUNT = SCALE_SCREENS * SCALE_ELEMENTS_PER_SCREEN;

/**
 * Builds the fixture project. Every element type cycles through the real widget catalog (`WIDGET_DEFS`),
 * so all emitters are exercised — including containers, which get one logic block each.
 */
export function buildScaleProject(
  screens = SCALE_SCREENS,
  elementsPerScreen = SCALE_ELEMENTS_PER_SCREEN,
): Project {
  const base = createEmptyProject();
  const types = WIDGET_DEFS.map((w) => w.type);
  const out: Screen[] = [];
  const connections: Connection[] = [];

  for (let s = 0; s < screens; s++) {
    const screenId = `screen_${s}`;
    const elements = Array.from({ length: elementsPerScreen }, (_, i) => {
      const type = types[i % types.length];
      const def = WIDGET_DEFS[i % WIDGET_DEFS.length];
      // 10 x 10 grid across the default 360x720 device: every element stays inside the frame, so the
      // fixture is a *valid* project (zero validation issues) and the measurement is not skewed by
      // out-of-bounds warnings.
      const columns = 10;
      const cellW = 36;
      const cellH = 72;
      return {
        id: `el_${s}_${i}`,
        type,
        name: `${def.label} ${i}`,
        x: (i % columns) * cellW,
        y: Math.floor(i / columns) * cellH,
        w: cellW - 4,
        h: cellH - 4,
        actionId: '',
        props: { ...BASE_PROPS, ...def.props },
        scaleMode: 'inherit' as const,
        blocks: [createBlock('set_state', { id: `blk_${s}_${i}`, params: { name: `s_ready_${s}`, value: '"true"' } })],
        visibleWhen: i % 10 === 0 ? `s_ready_${s}` : undefined,
      };
    });

    out.push({
      id: screenId,
      name: `Screen ${s}`,
      bg: base.theme.background,
      elements,
      statusBarsPadding: null,
      scrollable: s % 2 === 0,
      transition: base.screens[0].transition,
    });

    connections.push({
      id: `conn_${s}`,
      from: `el_${s}_0`,
      action: 'navigate',
      targetScreen: `screen_${(s + 1) % screens}`,
    });
  }

  return {
    ...base,
    name: 'Scale Fixture',
    startScreen: out[0].id,
    screens: out,
    connections,
    sharedState: Array.from({ length: screens }, (_, s) => ({
      id: `sv_${s}`,
      name: `s_ready_${s}`,
      type: 'String' as const,
      initial: 'false',
    })),
  };
}

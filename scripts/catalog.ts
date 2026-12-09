/**
 * `catalog` — the widget/block catalog as a queryable table.
 *
 * The completeness columns are the reason this exists. With four registration points and only two of
 * them type-checked, "did I add the widget everywhere?" used to be answered by opening three files.
 * Now it is a command, and `--gaps` reduces it to the holes.
 */
import {
  blockCompleteness,
  c,
  checksPassed,
  table,
  widgetCompleteness,
} from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  root: string;
  jiti: any;
}

export default async function catalog({ flags, root, jiti }: Args): Promise<number> {
  const json = Boolean(flags.json);
  const gapsOnly = Boolean(flags.gaps);
  const category = typeof flags.category === 'string' ? flags.category : null;
  const what = typeof flags.what === 'string' ? flags.what : 'widgets';

  const widgets = await widgetCompleteness(jiti, root);
  const blocks = what === 'blocks' || what === 'all' ? await blockCompleteness(jiti, root) : [];
  const includeWidgets = what !== 'blocks';

  const filteredWidgets = (includeWidgets ? widgets : [])
    .filter((w) => !category || w.category === category)
    .filter((w) => !gapsOnly || !checksPassed(w));

  const missingBlocks = blocks.filter((b) => !Object.values(b.checks).every(Boolean));

  if (json) {
    console.log(
      JSON.stringify(
        {
          widgets: filteredWidgets,
          blocks: gapsOnly ? missingBlocks : blocks,
          summary: {
            widgets: widgets.length,
            widgetsIncomplete: widgets.filter((w) => !checksPassed(w)).length,
            blocks: blocks.length,
            blocksIncomplete: missingBlocks.length,
            categories: Array.from(new Set(widgets.map((w) => w.category))),
          },
        },
        null,
        2,
      ),
    );
    return 0;
  }

  const tick = (ok: boolean) => (ok ? c.green('✔') : c.red('✘'));

  if (includeWidgets) {
    console.log('');
    console.log(c.bold(`Widgets (${filteredWidgets.length}${gapsOnly ? ' with gaps' : ''})`));
    if (filteredWidgets.length === 0) {
      console.log(c.dim('  none — every widget has all registration points.'));
    } else {
      console.log(
        table(
          ['type', 'label', 'category', 'size', 'event', 'emit', 'render', 'labels', 'fixture'],
          filteredWidgets.map((w) => [
            w.type,
            w.label,
            w.category,
            w.size,
            w.event,
            tick(w.checks.emitter),
            tick(w.checks.renderer),
            tick(w.checks.labels),
            tick(w.checks.fixture),
          ]),
        ),
      );
      const labelGaps = filteredWidgets.filter((w) => w.missingLabels.length > 0);
      if (labelGaps.length > 0) {
        console.log('');
        console.log(c.dim('  missing field labels:'));
        for (const w of labelGaps) {
          console.log(c.dim(`    ${w.type}: ${w.missingLabels.join(', ')}`));
        }
      }
    }
  }

  if (what === 'blocks' || what === 'all') {
    const list = gapsOnly ? missingBlocks : blocks;
    console.log('');
    console.log(c.bold(`Logic blocks (${list.length}${gapsOnly ? ' with gaps' : ''})`));
    if (list.length === 0) {
      console.log(c.dim('  none — every block has an emitter.'));
    } else {
      console.log(
        table(
          ['type', 'label', 'category', 'eventOnly', 'emit'],
          list.map((b) => [b.type, b.label, b.category, b.eventOnly ? 'yes' : '—', tick(b.checks.emit)]),
        ),
      );
    }
  }

  const incomplete = widgets.filter((w) => !checksPassed(w)).length;
  console.log('');
  console.log(
    incomplete === 0 && missingBlocks.length === 0
      ? c.green('Catalog complete: every entry has all registration points.')
      : c.yellow(
          `${incomplete} widget(s) and ${missingBlocks.length} block(s) have gaps. ` +
            'Run `node scripts/run.mjs new-widget <type>` for the checklist a new entry must satisfy.',
        ),
  );
  console.log('');

  return incomplete === 0 ? 0 : 1;
}

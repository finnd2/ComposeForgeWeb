/**
 * Media collection for the export.
 *
 * The rules here are about *files*, which the golden files cannot check: a golden records the file
 * list and its base64 length, not whether two elements sharing an image produced one drawable or two,
 * or whether a name starting with a digit slipped through into an unresolvable resource reference.
 */
import { describe, it, expect } from 'vitest';
import { collectMedia, resourceName } from './exportMedia';
import { createEmptyProject, type Element, type Project } from './model';
import { createDefaultMotion } from './motion';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';

function projectWith(sources: Array<Partial<Element['props']> & { name?: string }>): Project {
  const project = createEmptyProject();
  project.screens[0].elements = sources.map((props, i) => ({
    id: `el${i}`,
    type: 'image',
    name: props.name ?? `Bild ${i}`,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    actionId: '',
    props: { src: props.src, srcName: props.srcName },
    scaleMode: 'inherit',
    blocks: [],
    animations: createDefaultMotion(),
  }));
  return project;
}

describe('resourceName', () => {
  it('lowercases and replaces illegal characters', () => {
    expect(resourceName('Mein Bild', new Set())).toBe('mein_bild');
  });

  it('collapses the runs that illegal characters leave behind', () => {
    // `(1)` sanitises to `__1`: the parentheses each become an underscore. Ugly but legal, and the
    // underscore run is harmless — asserting it documents the exact behaviour rather than an
    // idealised version of it.
    expect(resourceName('Mein Bild (1)', new Set())).toBe('mein_bild__1');
  });

  it('prefixes a name that starts with a digit — Android forbids it', () => {
    expect(resourceName('2fa-icon', new Set())).toBe('img_2fa_icon');
  });

  it('falls back for a name with nothing usable left', () => {
    expect(resourceName('***', new Set())).toBe('image');
  });

  it('appends a counter when the name is taken', () => {
    const used = new Set<string>();
    expect(resourceName('photo', used)).toBe('photo');
    expect(resourceName('photo', used)).toBe('photo_2');
    expect(resourceName('photo', used)).toBe('photo_3');
  });

  it('two different names that sanitise to the same base do not collide', () => {
    const used = new Set<string>();
    const a = resourceName('a b', used);
    const b = resourceName('a-b', used);
    expect(a).not.toBe(b);
  });
});

describe('collectMedia', () => {
  it('writes one drawable per element', () => {
    const { media, files } = collectMedia(projectWith([{ src: PNG, srcName: 'foto.png' }]), {});
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('app/src/main/res/drawable-nodpi/foto.png');
    expect(media.el0).toBe('foto');
  });

  it('writes one file when two elements share the same image', () => {
    // A shared image emitted twice bloats the APK and can collide on the resource name.
    const { media, files } = collectMedia(
      projectWith([
        { src: PNG, srcName: 'a.png' },
        { src: PNG, srcName: 'b.png' },
      ]),
      {},
    );
    expect(files).toHaveLength(1);
    expect(media.el0).toBe(media.el1);
  });

  it('keeps different images apart even with the same file name', () => {
    const other = PNG.replace('iVBORw0KGgoAAAANSUhEUg==', 'AAAABBBBCCCC');
    const { media, files } = collectMedia(
      projectWith([
        { src: PNG, srcName: 'photo.png' },
        { src: other, srcName: 'photo.png' },
      ]),
      {},
    );
    expect(files).toHaveLength(2);
    expect(media.el0).not.toBe(media.el1);
    expect(new Set(files.map((f) => f.path)).size).toBe(2);
  });

  it('resolves an IndexedDB reference through the supplied bytes', () => {
    const { media, files } = collectMedia(projectWith([{ src: 'idb://abc', srcName: 'x.png' }]), {
      'idb://abc': PNG,
    });
    expect(files).toHaveLength(1);
    expect(media.el0).toBe('x');
  });

  it('skips an IndexedDB reference with no bytes instead of emitting a broken drawable', () => {
    const { media, files } = collectMedia(projectWith([{ src: 'idb://missing' }]), {});
    expect(files).toHaveLength(0);
    expect(media.el0).toBeUndefined();
  });

  it('ignores elements without an image', () => {
    const { files } = collectMedia(projectWith([{ src: '' }, { src: 'https://example.com/x.png' }]), {});
    expect(files).toHaveLength(0);
  });

  it('uses jpg for a jpeg payload', () => {
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQ';
    const { files } = collectMedia(projectWith([{ src: jpeg, srcName: 'foto.jpeg' }]), {});
    expect(files[0].path.endsWith('.jpg')).toBe(true);
  });

  it('rejects a data URL whose mime type is not an image we support', () => {
    const { files } = collectMedia(projectWith([{ src: 'data:image/svg+xml;base64,AAAA' }]), {});
    expect(files).toHaveLength(0);
  });
});

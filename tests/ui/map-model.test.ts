import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/graph';
import { addChoice, deletePassage, updatePassage } from '../../src/core/ops';
import { MapModel } from '../../src/ui/pages/map/mapModel';
import { largeStory } from '../helpers/large';
import { sampleStory } from '../helpers/story';

function issueMap(story: Parameters<typeof analyze>[0]) {
  const m = new Map<string, number>();
  for (const i of analyze(story).issues) if (i.passageId) m.set(i.passageId, (m.get(i.passageId) ?? 0) + 1);
  return m;
}

describe('MapModel', () => {
  it('builds nodes and edges for every passage and linked choice', () => {
    const { story, ids } = sampleStory();
    const m = new MapModel();
    const nodes = m.buildNodes(story, ids.left, new Map());
    expect(nodes).toHaveLength(4);
    expect(nodes.find((n) => n.id === ids.left)).toMatchObject({ selected: true, data: { isEnding: true } });
    expect(nodes.find((n) => n.id === ids.start)!.data.isStart).toBe(true);
    const edges = m.buildEdges(story);
    expect(edges).toHaveLength(4);
    expect(edges.filter((e) => e.className === 'edge-logic')).toHaveLength(2);
  });

  it('reuses node objects for unchanged passages (so React skips them)', () => {
    const { story, ids } = sampleStory();
    const m = new MapModel();
    const a = m.buildNodes(story, null, new Map());
    const edited = updatePassage(story, ids.left, { body: 'new text' });
    const b = m.buildNodes(edited, null, new Map());
    const same = b.filter((n, i) => n === a[i]).map((n) => n.id);
    expect(same.sort()).toEqual([ids.start, ids.right, ids.bridge].sort());
    expect(b.find((n) => n.id === ids.left)!.data.preview).toBe('new text');
  });

  it('rebuilds a node when selection, start or issue count changes', () => {
    const { story, ids } = sampleStory();
    const m = new MapModel();
    const a = m.buildNodes(story, null, new Map());
    const b = m.buildNodes(story, ids.right, new Map([[ids.left, 1]]));
    expect(b.find((n) => n.id === ids.right)).not.toBe(a.find((n) => n.id === ids.right));
    expect(b.find((n) => n.id === ids.left)!.data.issues).toBe(1);
    expect(b.find((n) => n.id === ids.bridge)).toBe(a.find((n) => n.id === ids.bridge));
  });

  it('drops edges whose target was deleted, and adds new ones', () => {
    const { story, ids } = sampleStory();
    const m = new MapModel();
    m.buildEdges(story);
    expect(m.buildEdges(deletePassage(story, ids.bridge))).toHaveLength(3);
    const [withNew] = addChoice(story, ids.left, { label: 'Again', target: ids.start });
    expect(m.buildEdges(withNew)).toHaveLength(5);
  });

  it('keeps a keystroke cheap on a 2,000-passage story', () => {
    const story = largeStory();
    const m = new MapModel();
    const issues = issueMap(story);
    m.buildNodes(story, null, issues);
    m.buildEdges(story);
    const id = Object.keys(story.passages)[1000]!;
    const t0 = performance.now();
    let s = story;
    for (let i = 0; i < 20; i++) {
      s = updatePassage(s, id, { body: `typing ${i}` });
      m.buildNodes(s, id, issues);
      m.buildEdges(s);
    }
    const perKeystroke = (performance.now() - t0) / 20;
    if (process.env.BRANCHLOOM_PERF_LOG)
      console.warn(`[perf] map rebuild per keystroke (2,000 passages): ${perKeystroke.toFixed(2)} ms`);
    expect(perKeystroke).toBeLessThan(16);
  });
});

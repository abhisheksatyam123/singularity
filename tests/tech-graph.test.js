// Protects campaign and skirmish research map layouts: every tech placed once inside its era band with forward-pointing links.
// Covers techGraph.js, civRtsEras.js and campaignResearch.js.
import { expect, test } from 'bun:test';
import { CIV_ERAS, CIV_TECHS } from '../js/config/civ/civRtsEras.js';
import { campaignTechs } from '../js/config/civ/campaignResearch.js';
import { layoutTechGraph } from '../js/ui/hud/civ/modals/techGraph.js';

for (const [mode, techs] of [['campaign', campaignTechs], ['skirmish', CIV_TECHS]]) {
  test(mode + ' research map places every technology once with all links pointing forward', () => {
    const { nodes, edges, bands } = layoutTechGraph(techs, CIV_ERAS);
    expect(nodes.size).toBe(techs.length);
    expect(bands.map(b => b.era)).toEqual(CIV_ERAS);
    for (const band of bands) {
      for (const tech of band.group) {
        const node = nodes.get(tech.id);
        expect(Math.abs(node.x - band.x)).toBeLessThan(band.w / 2);
        expect(Math.abs(node.y)).toBeLessThan(band.h / 2);
        const parents = edges.filter(e => e.to === node).map(e => e.from.tech.id);
        expect(parents).toEqual(tech.prereqs);
      }
    }
    for (const { from, to } of edges) expect(from.x).toBeLessThan(to.x);
    const core = nodes.get('singularity_core');
    const sources = edges.filter(e => e.to === core).map(e => e.from);
    expect(new Set(sources.map(n => n.x)).size).toBe(1);
    expect(new Set(sources.map(n => n.y)).size).toBe(sources.length);
  });
}

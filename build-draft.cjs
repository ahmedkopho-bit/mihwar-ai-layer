'use strict';
// Builds a wardrobe draft with Mihwar's own engine (the same modules the site loads),
// so what the layer hands over is a design his tool already understands.

let engine = null;
function load() {
  if (engine) return engine;
  global.window = global;
  require('./01-site.js');
  require('./02-survey.js');
  require('./03-furniture.js');
  const M = globalThis.MihwarParametricFurniture;
  if (!M) throw new Error('engine unavailable');
  engine = M;
  return engine;
}

// A plain room the unit can stand on: three metres by two, 2.8 m high.
function room() {
  return {
    format: 'step-tool-survey-v1',
    room: { p: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 2000 }, { x: 0, y: 2000 }], h: 2800, mode: 'rect' },
    features: [],
  };
}

const DOOR = { none: 'none', hinged: 'hinged', sliding: 'sliding', glass: 'glass', mirror: 'mirror', 'sliding-glass': 'sliding-glass', 'aluminum-glass': 'aluminum-glass' };

// params: {width, height, depth, door:{type, leaves}} in millimetres.
function buildDraft(params, title) {
  const M = load();
  const u = params && params.unit ? params.unit : params;
  const width = Math.round(u.width), height = Math.round(u.height), depth = Math.round(u.depth || 600);
  const leaves = Math.max(0, Math.min(8, Math.round((u.door && u.door.leaves) || 0)));
  const type = DOOR[(u.door && u.door.type) || 'hinged'] || 'hinged';

  const design = M.empty(room());
  const unit = M.addUnit(design, {
    id: 'u1',
    wall: 'W1',
    type: 'straight',
    width,
    depth,
    height,
    along: 100,
    side: 'left',
  });
  // The unit came back with its default door; apply what the chat actually asked for.
  unit.units[0].door = leaves ? { type, leaves } : { type: 'none', leaves: 0 };
  unit.units[0].name = (title || 'دولاب').slice(0, 60);

  // derive() is the same pass the editor runs. Its warnings are advisory (the editor shows
  // them and still saves), so they travel with the result instead of blocking the build.
  const result = M.derive(unit);
  return {
    draft: unit,
    parts: result.parts.length,
    warnings: result.warnings.map((w) => ({ code: w.code, unit: w.unit, blocking: !!w.blocking })),
  };
}

module.exports = { buildDraft, room, load };

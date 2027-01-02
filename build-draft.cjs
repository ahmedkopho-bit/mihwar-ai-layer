'use strict';
// Builds a draft in the exact document his server stores: `step-tool-design-v1`.
// The server's validator accepts wardrobe|tv|bedroom|niche with
// o:{W,H,D,T,bk,cols,shelves,doors,gap,plinth} and parts:[{name,kind,x0,y0,z0,dx,dy,dz}].
// Millimetres throughout; x is width, y is height, z is depth.

const T = 18;      // panel thickness
const BK = 6;      // back thickness
const GAP = 3;     // door gap

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// What each kind may be, and what it defaults to when he does not say.
const KINDS = {
  wardrobe: { w: [300, 8000], h: [500, 3200], d: [200, 900], plinth: 100, shelves: 3, maxDoors: 2 },
  tv:       { w: [600, 4000], h: [250, 1400], d: [200, 800], plinth: 60,  shelves: 2, maxDoors: 2 },
  bedroom:  { w: [900, 2400], h: [300, 1800], d: [1800, 2400], plinth: 80, shelves: 0, maxDoors: 0 },
  niche:    { w: [250, 2600], h: [400, 3200], d: [120, 700], plinth: 0,   shelves: 4, maxDoors: 0 },
};

function buildDraft(params) {
  const u = (params && params.unit) || params || {};
  const kind = KINDS[u.kind] ? u.kind : 'wardrobe';
  const k = KINDS[kind];
  const warnings = [];
  const pick = (name, value, fallback, range) => {
    const raw = Number(value);
    if (!Number.isFinite(raw) || raw <= 0) return fallback;
    const v = Math.round(clamp(raw, range[0], range[1]));
    if (v !== Math.round(raw)) warnings.push(name + ' اتظبط على ' + v + ' مم لأنه خارج حدود الأداة.');
    return v;
  };

  const W = pick('العرض', u.width, kind === 'bedroom' ? 1600 : 1200, k.w);
  const H = pick('الارتفاع', u.height, kind === 'bedroom' ? 1000 : kind === 'tv' ? 500 : 2400, k.h);
  const D = pick('العمق', u.depth, kind === 'bedroom' ? 2000 : kind === 'niche' ? 300 : 600, k.d);
  const plinth = k.plinth;
  const leaves = kind === 'bedroom' || kind === 'niche' ? 0 : clamp(Math.round((u.door && u.door.leaves) || 0), 0, 8);
  const shelves = k.shelves;

  const parts = [];
  const push = (name, kindOfPart, x0, y0, z0, dx, dy, dz, extra) =>
    parts.push({ name, kind: kindOfPart, x0: Math.round(x0), y0: Math.round(y0), z0: Math.round(z0), dx: Math.round(dx), dy: Math.round(dy), dz: Math.round(dz), ...(extra || {}) });

  if (kind === 'bedroom') {
    // Bed frame: base, two sides, headboard, footboard.
    push('قاعدة السرير', 'carcass', 0, plinth, 0, W, T, D);
    push('جانب أيمن', 'carcass', 0, plinth, 0, T, H - plinth, D);
    push('جانب أيسر', 'carcass', W - T, plinth, 0, T, H - plinth, D);
    push('لوح الرأس', 'carcass', 0, 0, 0, W, H, T);
    push('لوح القدم', 'carcass', 0, plinth, D - T, W, Math.min(400, H - plinth), T);
  } else {
    // Carcass: sides, top, bottom, plinth, back.
    push('جانب أيمن', 'carcass', 0, plinth, 0, T, H - plinth, D);
    push('جانب أيسر', 'carcass', W - T, plinth, 0, T, H - plinth, D);
    push('سقف', 'carcass', 0, H - T, 0, W, T, D);
    push('قاعدة', 'carcass', 0, plinth, 0, W, T, D);
    if (plinth > 0) push('بطن', 'carcass', 0, 0, 0, W, plinth, D);
    push('ضهر', 'back', 0, plinth, 0, W, H - plinth, BK);
    const inner = W - 2 * T;
    const top = H - T, bottom = plinth + T;
    for (let i = 1; i <= shelves; i++) {
      const y = bottom + ((top - bottom) * i) / (shelves + 1);
      push('رف ' + i, 'carcass', T, Math.round(y), BK, inner, T, D - BK);
    }
    if (leaves > 0) {
      const doorH = top - bottom - 2;
      const doorW = (W - (leaves - 1) * GAP) / leaves;
      for (let i = 0; i < leaves; i++) {
        push('ضلفة ' + (i + 1), 'door', i * (doorW + GAP), bottom + 1, D - T, doorW, doorH, T, { band: '1L' });
      }
    }
  }

  const draft = {
    format: 'step-tool-design-v1',
    o: { W, H, D, T, bk: BK, cols: Math.max(1, Math.min(12, leaves || 1)), shelves, doors: Math.min(leaves, k.maxDoors), gap: GAP, plinth },
    parts,
  };

  return { draft, parts: parts.length, warnings };
}

module.exports = { buildDraft, KINDS };

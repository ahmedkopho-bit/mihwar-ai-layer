'use strict';
// Builds a wardrobe in the exact document his server stores: `step-tool-design-v1`.
// The server's validator (furniture.cjs) accepts only wardrobe|tv|bedroom|niche, with
// o:{W,H,D,T,bk,cols,shelves,doors,gap,plinth} and parts:[{name,kind,x0,y0,z0,dx,dy,dz}].
// Millimetres throughout; x is width, y is height, z is depth.

const T = 18;      // panel thickness
const BK = 6;      // back thickness
const GAP = 3;     // door gap

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function buildDraft(params) {
  const u = params && params.unit ? params.unit : params;
  const W = clamp(Math.round(u.width), 300, 8000);
  const H = clamp(Math.round(u.height), 500, 3200);
  const D = clamp(Math.round(u.depth || 600), 200, 900);
  const plinth = 100;
  const leaves = clamp(Math.round((u.door && u.door.leaves) || 0), 0, 12);
  const shelves = clamp(3, 0, 12);

  const parts = [];
  const push = (name, kind, x0, y0, z0, dx, dy, dz, extra) =>
    parts.push({ name, kind, x0: Math.round(x0), y0: Math.round(y0), z0: Math.round(z0), dx: Math.round(dx), dy: Math.round(dy), dz: Math.round(dz), ...(extra || {}) });

  // carcass: two sides, top, bottom, plinth
  push('جانب أيمن', 'carcass', 0, plinth, 0, T, H - plinth, D);
  push('جانب أيسر', 'carcass', W - T, plinth, 0, T, H - plinth, D);
  push('سقف', 'carcass', 0, H - T, 0, W, T, D);
  push('قاعدة', 'carcass', 0, plinth, 0, W, T, D);
  push('بطن', 'carcass', 0, 0, 0, W, plinth, D);
  // back
  push('ضهر', 'back', 0, plinth, 0, W, H - plinth, BK);
  // fixed shelves across the interior
  const inner = W - 2 * T;
  const top = H - T, bottom = plinth + T;
  for (let i = 1; i <= shelves; i++) {
    const y = bottom + ((top - bottom) * i) / (shelves + 1);
    push('رف ' + i, 'carcass', T, Math.round(y), BK, inner, T, D - BK);
  }
  // doors
  if (leaves > 0) {
    const doorH = top - bottom - 2;
    const doorW = (W - (leaves - 1) * GAP) / leaves;
    for (let i = 0; i < leaves; i++) {
      push('ضلفة ' + (i + 1), 'door', i * (doorW + GAP), bottom + 1, D - T, doorW, doorH, T, { band: '1L' });
    }
  }

  const draft = {
    format: 'step-tool-design-v1',
    o: { W, H, D, T, bk: BK, cols: Math.max(1, Math.min(12, leaves || 1)), shelves, doors: Math.min(leaves, 2), gap: GAP, plinth },
    parts,
  };

  return { draft, parts: parts.length, warnings: [] };
}

module.exports = { buildDraft };

// Pigments. The same blocks are re-inked as the day turns, the way publishers reprinted a design
// in new colourways: the classic Prussian-blue impression by day, an evening glow, a moonlit
// night, an aizuri-e (blues alone) for the hour before dawn, and a rosy dawn after "Fine Wind,
// Clear Morning". A storm lays a slate wash over whichever hour it finds.

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

// Order matches the P_* constants in shaders/common.js.
const ORDER = ['deep', 'mid', 'pale', 'foam', 'sky', 'dusk', 'cloud', 'ink', 'fuji', 'wood', 'wood2', 'cloth', 'skin', 'far', 'sun', 'red'];

/** Hours of the day. `hold` is the stretch of the cycle (0..1) where the hour stands unmixed. */
export const HOURS = [
  {
    key: 'day', name: 'Kanagawa', note: 'broad day', hold: [0.0, 0.26],
    deep: '#1b2d55', mid: '#3d6c9f', pale: '#b3cacd', foam: '#f2ead7', sky: '#ecdcb8', dusk: '#7b766f',
    cloud: '#efe5cc', ink: '#17223f', fuji: '#3b4b68', wood: '#dfc793', wood2: '#e2b294', cloth: '#2b4877',
    skin: '#e6cfab', far: '#1e3158', sun: '#c8432c', red: '#b9402c', paper: '#ecdfc3',
  },
  {
    key: 'dusk', name: 'Evening Glow', note: 'the sun goes down behind the sea', hold: [0.34, 0.41],
    deep: '#1f2550', mid: '#4d5f97', pale: '#d6b9ab', foam: '#f7dcb4', sky: '#ecc98f', dusk: '#a25a63',
    cloud: '#f6dcab', ink: '#191d38', fuji: '#3c3559', wood: '#dcb078', wood2: '#de9a78', cloth: '#2c4170',
    skin: '#e9c79c', far: '#2b2d5a', sun: '#d2432a', red: '#b9402c', paper: '#eedcba',
  },
  {
    key: 'night', name: 'Moonlit Sea', note: 'night, and a full moon', hold: [0.5, 0.67],
    deep: '#0c1530', mid: '#213a6c', pale: '#5a779f', foam: '#b4c3d6', sky: '#121d40', dusk: '#34497a',
    cloud: '#566e9a', ink: '#050814', fuji: '#182549', wood: '#7f8b97', wood2: '#84828f', cloth: '#1d3260',
    skin: '#bdb9aa', far: '#0e1836', sun: '#f3eed6', red: '#8c3a3a', paper: '#c6cdcd',
  },
  {
    key: 'blue', name: 'Aizuri', note: 'the blue hour, printed in blues alone', hold: [0.735, 0.775],
    deep: '#16305f', mid: '#3d70ad', pale: '#a9c6da', foam: '#eef2f0', sky: '#d3e1ec', dusk: '#5a8bc2',
    cloud: '#eef3f5', ink: '#122650', fuji: '#2f5590', wood: '#9fb7d2', wood2: '#8ba8ca', cloth: '#24467f',
    skin: '#e4e8e4', far: '#1a3566', sun: '#f1f1e6', red: '#7d6f96', paper: '#e9eeec',
  },
  {
    key: 'dawn', name: 'Red Fuji', note: 'fine wind, clear morning', hold: [0.83, 0.905],
    deep: '#27305b', mid: '#5a6f9f', pale: '#e0c0b8', foam: '#f9dcc4', sky: '#f0d9b4', dusk: '#d88f6f',
    cloud: '#f6ead0', ink: '#1b2440', fuji: '#b5503a', wood: '#e6b98a', wood2: '#eba084', cloth: '#2b4877',
    skin: '#ecd2ac', far: '#213660', sun: '#cf3b25', red: '#b9402c', paper: '#f0e1c4',
  },
];

/** The storm wash: slate sky, a black Fuji, heavier water. */
const STORM = {
  deep: '#111d38', mid: '#2e4d70', pale: '#8da1aa', foam: '#d3d5cc', sky: '#8f9499', dusk: '#3b424e',
  cloud: '#b7b9b3', ink: '#0d1326', fuji: '#252b3b', wood: '#b9ab8a', wood2: '#b99a88', cloth: '#22375d',
  skin: '#c9b89b', far: '#17243d', sun: '#8f9499', red: '#8f3a30', paper: '#dcd6c4',
};

export const HAIR = hex('#1b2233');

export function editionColors(e) {
  const out = ORDER.map((k) => hex(e[k]));
  out.paper = hex(e.paper);
  return out;
}

/** Blend two pigment lists. */
export function mixColors(a, b, t, out = null) {
  const o = out || a.map(() => [0, 0, 0]);
  for (let i = 0; i < a.length; i++) for (let k = 0; k < 3; k++) o[i][k] = a[i][k] + (b[i][k] - a[i][k]) * t;
  o.paper = o.paper || [0, 0, 0];
  for (let k = 0; k < 3; k++) o.paper[k] = a.paper[k] + (b.paper[k] - a.paper[k]) * t;
  return o;
}

const SETS = HOURS.map(editionColors);
const STORM_SET = editionColors(STORM);
const scratch = editionColors(HOURS[0]);
const result = editionColors(HOURS[0]);

/**
 * Where a point of the day cycle (0..1) falls: the two hours it lies between and how far along
 * the change it is. { a, b, t } with indices into HOURS.
 */
export function hourBlend(hour) {
  const h = hour - Math.floor(hour);
  const n = HOURS.length;
  for (let i = 0; i < n; i++) {
    const cur = HOURS[i], next = HOURS[(i + 1) % n];
    const end = cur.hold[1];
    const nextStart = next.hold[0] + (i === n - 1 ? 1 : 0);
    if (h >= cur.hold[0] && h <= end) return { a: i, b: i, t: 0 };
    if (h > end && h < nextStart) {
      const t = (h - end) / (nextStart - end);
      return { a: i, b: (i + 1) % n, t: t * t * (3 - 2 * t) };
    }
  }
  return { a: 0, b: 0, t: 0 };
}

/** How much of hour `key` is present at cycle position `hour` (0..1). */
export function hourAmount(hour, key) {
  const { a, b, t } = hourBlend(hour);
  return (HOURS[a].key === key ? 1 - t : 0) + (HOURS[b].key === key && b !== a ? t : 0);
}

/** The pigments for a moment of the day and a strength of storm. The result is reused. */
export function skyColors(hour, storm = 0) {
  const { a, b, t } = hourBlend(hour);
  mixColors(SETS[a], SETS[b], t, scratch);
  // a storm takes most of the colour out of the day but leaves the night dark
  return mixColors(scratch, STORM_SET, storm * 0.86, result);
}

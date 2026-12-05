// The album: thirty-six views to be found, after Hokusai's own series. Nothing here is a task.
// Pulling a print (E) looks at what is in front of the helmsman and files the sheet under the
// rarest view it shows that is not yet in the album.

const KEY = 'living-great-wave.album';

/**
 * Each view: id, title, a hint for the empty page, and a test on the scene.
 * Listed from the rarest sight to the commonest; the first match not yet found wins.
 *
 * Scene: { hour, storm, rain, flash, fuji, sun, moon, wave, waveBig, waves, hollow, surfing,
 *          ride, crest, birds, fish, among, catchTotal, boats, torii, toriiNear, gate, helm }
 */
export const VIEWS36 = [
  { id: 'rainstorm', title: 'Rainstorm Beneath the Summit', hint: 'Lightning, and Fuji standing in it.', test: (s) => s.fuji && s.flash },
  { id: 'stormride', title: 'Riding Out the Storm', hint: 'A great wave ridden in the rain.', test: (s) => s.surfing && s.storm },
  { id: 'nightride', title: 'A Ride by Moonlight', hint: 'A great wave ridden at night.', test: (s) => s.surfing && s.hour === 'night' },
  { id: 'longride', title: 'The Long Ride', hint: 'Stay on one wave for twenty breaths.', test: (s) => s.surfing && s.ride > 20 },
  { id: 'gate', title: 'Passing the Gate', hint: 'Row between the pillars of a torii.', test: (s) => s.gate },
  { id: 'toriifuji', title: 'Fuji Through the Gate', hint: 'The mountain framed by a torii.', test: (s) => s.toriiNear && s.fuji },
  { id: 'toriinight', title: 'The Gate at Night', hint: 'A torii under the moon.', test: (s) => s.torii && s.hour === 'night' },
  { id: 'hold', title: 'A Full Hold', hint: 'Thirty-six bonito aboard.', test: (s) => s.catchTotal >= 36 },
  { id: 'firstcatch', title: 'The First Bonito of the Season', hint: 'Lie among a shoal until a fish leaps aboard.', test: (s) => s.among && s.catchTotal >= 1 },
  { id: 'moonplovers', title: 'Plovers Under the Moon', hint: 'The birds, at night.', test: (s) => s.birds && s.hour === 'night' },
  { id: 'ploversfuji', title: 'Plovers and the Mountain', hint: 'A flock between you and Fuji.', test: (s) => s.birds && s.fuji },
  { id: 'hollow', title: 'In the Hollow of the Wave', hint: 'Under the lip, looking up.', test: (s) => s.hollow && s.waveBig },
  { id: 'kanagawa', title: 'Under the Wave off Kanagawa', hint: 'Fuji, small beneath a great wave.', test: (s) => s.fuji && s.waveBig && !s.storm },
  { id: 'redfuji', title: 'Fine Wind, Clear Morning', hint: 'Fuji turned red by the dawn.', test: (s) => s.fuji && s.hour === 'dawn' },
  { id: 'moonfuji', title: 'Fuji by Moonlight', hint: 'The mountain and the full moon together.', test: (s) => s.fuji && s.moon },
  { id: 'sunrise', title: 'The Sun Comes Up from the Sea', hint: 'The red sun of morning.', test: (s) => s.sun && s.hour === 'dawn' },
  { id: 'sunset', title: 'Evening Glow', hint: 'The red sun going down.', test: (s) => s.sun && s.hour === 'dusk' },
  { id: 'aizuri', title: 'The Blue Hour', hint: 'Fuji in the hour printed in blues alone.', test: (s) => s.fuji && s.hour === 'blue' },
  { id: 'boatswave', title: 'Boats Beneath the Wave', hint: 'Fishermen in the trough of a great wave.', test: (s) => s.boats && s.waveBig },
  { id: 'dawnboats', title: 'Boats at Daybreak', hint: 'Fishermen at dawn.', test: (s) => s.boats && s.hour === 'dawn' },
  { id: 'stormwave', title: 'The Wave in the Storm', hint: 'A great wave close by, in the rain.', test: (s) => s.storm && s.waveBig },
  { id: 'lightning', title: 'Lightning over the Sea', hint: 'Catch the stroke itself.', test: (s) => s.flash },
  { id: 'ride', title: 'Riding the Great Wave', hint: 'Turn with a great wave and let it carry you.', test: (s) => s.surfing },
  { id: 'crest', title: 'From the Crest', hint: 'The view from the top of a great wave.', test: (s) => s.crest },
  { id: 'bonito', title: 'Bonito Leaping', hint: 'Fish in the air.', test: (s) => s.fish },
  { id: 'plovers', title: 'Plovers over the Waves', hint: 'Find the birds.', test: (s) => s.birds },
  { id: 'moonwave', title: 'The Moon and the Wave', hint: 'A great wave under the full moon.', test: (s) => s.moon && s.wave },
  { id: 'duskwave', title: 'The Wave at Evening', hint: 'A great wave close by, at dusk.', test: (s) => s.hour === 'dusk' && s.waveBig },
  { id: 'bluewave', title: 'The Wave in Blue', hint: 'A great wave in the blue hour.', test: (s) => s.hour === 'blue' && s.waveBig },
  { id: 'sea', title: 'The Great Wave', hint: 'A great wave close by, or three in one sheet.', test: (s) => s.waveBig || s.waves >= 3 },
  { id: 'boats', title: 'Fast Boats', hint: 'Come alongside the fishermen.', test: (s) => s.boats },
  { id: 'torii', title: 'A Torii in the Open Sea', hint: 'Something red stands on the horizon.', test: (s) => s.torii },
  { id: 'shower', title: 'Sudden Shower', hint: 'Rain on the sea.', test: (s) => s.rain },
  { id: 'night', title: 'Stars over the Swell', hint: 'The night sea.', test: (s) => s.hour === 'night' && !s.storm },
  { id: 'helm', title: 'At the Helm', hint: 'Fuji over the bow.', test: (s) => s.helm && s.fuji },
  { id: 'open', title: 'The Open Sea', hint: 'Any sheet at all.', test: () => true },
];

export class Album {
  constructor() {
    this.found = {};   // id -> { when, img }
    this.bestRide = 0;
    this.catchTotal = 0;
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || '{}');
      if (d && d.found) this.found = d.found;
      const log = JSON.parse(localStorage.getItem(KEY + '.log') || '{}');
      this.bestRide = log.bestRide || 0;
      this.catchTotal = log.catchTotal || 0;
    } catch { /* private mode, or a damaged entry: start a fresh album */ }
  }

  /** The small running tallies, kept apart from the pictures so they are cheap to write. */
  saveLog() {
    try { localStorage.setItem(KEY + '.log', JSON.stringify({ bestRide: this.bestRide, catchTotal: this.catchTotal })); } catch { /* private mode */ }
  }

  save() {
    this.saveLog();
    try {
      localStorage.setItem(KEY, JSON.stringify({ found: this.found }));
    } catch {
      // out of room: keep the titles, drop the oldest pictures
      const ids = Object.keys(this.found).sort((a, b) => this.found[a].when - this.found[b].when);
      for (const id of ids.slice(0, Math.ceil(ids.length / 2))) this.found[id].img = null;
      try { localStorage.setItem(KEY, JSON.stringify({ found: this.found })); } catch { /* give up quietly */ }
    }
  }

  get count() { return Object.keys(this.found).length; }

  /** Which view does this scene belong under? Prefers one not yet in the album. */
  classify(scene) {
    let seen = null;
    for (const v of VIEWS36) {
      if (!v.test(scene)) continue;
      if (!this.found[v.id]) return { view: v, fresh: true };
      if (!seen) seen = v;
    }
    return { view: seen || VIEWS36[VIEWS36.length - 1], fresh: false };
  }

  add(view, img) {
    this.found[view.id] = { when: Date.now(), img };
    this.save();
  }
}

/**
 * Compose a finished sheet from the canvas: the picture, a title slip and the red seal.
 * Returns a 2D canvas `width` pixels wide.
 */
export function composeSheet(source, title, number, width) {
  const w = width, h = Math.round((width * source.height) / source.width);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(source, 0, 0, w, h);
  const u = w / 1280;
  const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
  const small = `Living Great Wave  ·  view ${number} of 36`;
  g.font = `${Math.round(13 * u)}px ${serif}`;
  const sub = g.measureText(small).width;
  g.font = `500 ${Math.round(25 * u)}px ${serif}`;
  // (the slip is cut to its longer line: under a short title the smaller one ran out of it)
  const tw = Math.max(g.measureText(title).width, sub);
  const pad = 15 * u, bx = 30 * u, bh = 68 * u, by = h - bh - 30 * u, bw = tw + pad * 2;
  g.fillStyle = '#efe3c8';
  g.fillRect(bx, by, bw, bh);
  g.strokeStyle = '#17223f';
  g.lineWidth = 1.6 * u;
  g.strokeRect(bx + 3.5 * u, by + 3.5 * u, bw - 7 * u, bh - 7 * u);
  g.fillStyle = '#17223f';
  g.textBaseline = 'alphabetic';
  g.fillText(title, bx + pad, by + 32 * u);
  g.font = `${Math.round(13 * u)}px ${serif}`;
  g.fillStyle = '#4a5672';
  g.fillText(small, bx + pad, by + 53 * u);
  // the seal
  const sx = bx + bw + 9 * u, sw = 30 * u;
  g.fillStyle = '#b23a2c';
  g.fillRect(sx, by + bh - sw * 2.05, sw, sw * 2.05);
  g.fillStyle = '#efe3c8';
  g.font = `${Math.round(21 * u)}px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Songti SC", serif`;
  g.textAlign = 'center';
  g.fillText('生', sx + sw / 2, by + bh - sw * 1.2);
  g.fillText('浪', sx + sw / 2, by + bh - sw * 0.22);
  return c;
}

// The story: "Under the Wave".
//
// A short tale in one sitting, in full colour throughout, with the light and the weather setting
// each scene's mood. The main quest runs about nine minutes: the father's last day (a memory, at
// dawn, with weather coming), the village in broad day, the painter's offer, the first great wave
// held still for one breath while the old man looks at it, then, when the player is ready, the
// ride under a wave's lip in the evening glow, and the moment that turns back into Hokusai's print
// on the wall. Between the first wave and the ride the village has four side stories (about ten
// minutes in all), each built on one of the game's systems: the bonito, a race through the great
// waves, a squall at a far gate, and a print.
//
// A step is an async function that waits on the world: `say` (a conversation the player steps
// through), `bark` (a line spoken in passing), `until` (a condition), `wait`, `choose`, `veil`.
// Each step saves on entry. This file also draws the coast's people and Gonza's boat.

import { clamp, damp, m4, smoothstep } from './math.js';
import { basis, waterPose, DRAFT } from './boat.js';
import { VILLAGE, PLACES, landLocal, shoreLine, world } from './shore.js';
import { crestOff, HERO, setCellOverride, clearCellOverrides } from './waves.js';

const KEY = 'living-great-wave.story';
const STOP = Symbol('stop');
const $ = (id) => document.getElementById(id);

/** Who speaks: a name, a seal for the name slip, and a koto note for the voice. */
export const CAST = {
  father: { name: 'Jinbei', seal: '父', note: 3 },
  tome: { name: 'Tome', seal: '留', note: 0 },
  kichi: { name: 'Kichi', seal: '吉', note: 7 },
  otoku: { name: 'Otoku', seal: '徳', note: 5 },
  gonza: { name: 'Gonza', seal: '権', note: 2 },
  iitsu: { name: 'Iitsu', seal: '為', note: 4 },
  oei: { name: 'Oei', seal: '栄', note: 9 },
  sen: { name: 'Sen', seal: '千', note: 11 },
};

/** Every line of the tale. */
const LINES = {
  // ---- the main quest
  father1: [['father', 'Your hands today, not mine. Bring her bow to the wave.']],
  father2: [['father', 'Don’t look at the top of it. Look where it’s going.']],
  father3: [['father', 'Hold her. Hold—']],
  veil: [
    'He gave me the helm that day.',
    'The sea gave back the boat, and all of us but him.',
    'Spring. The boat is mine now, and so is what he owed on it.',
  ],
  wake: [
    ['tome', 'Otoku wants a word at the market before we go anywhere.'],
    ['kichi', 'She’ll want money. We’ve got a boat, and a helmsman who won’t go past the point.'],
    ['tome', 'Mind your oar, Kichi.'],
  ],
  market: [
    ['otoku', 'Jinbei’s child. Three ryō your father owed me on that hull. The debt didn’t drown with him.'],
    ['gonza', 'Sell it to me, Otoku. I’ll keep the crew. Not the helmsman.'],
    ['iitsu', 'You. With the boat. How far out do you go?'],
    ['oei', 'He means good morning. My father wants to hire a boat.'],
    ['iitsu', 'Sixty-five years I have drawn water. Dead, all of it. A wave drawn by a man standing on a beach.'],
    ['iitsu', 'I want to see one close. From under it, if it can be done.'],
    ['oei', 'The publisher has paid for a sea. Three ryō, for a boat that will go.'],
    ['tome', 'No. We lost Jinbei to those waves.'],
  ],
  choice: ['Three ryō clears the boat. We go.', 'Why under one? Draw it from the point.'],
  why: [
    ['iitsu', 'From the point it is a shape. I have drawn the shape. I do not know what it is doing.'],
    ['oei', 'He’ll go with you or without you. Without you he drowns, and I finish the series myself.'],
  ],
  accept: [
    ['tome', '…It’s your boat. It was his. I’ll row it. I won’t pretend to like it.'],
    ['iitsu', 'Good. Past the point, then. Out there the water is still alive.'],
  ],
  aboard: [
    ['iitsu', 'Slower. No, faster. Don’t ask me, I’m looking.'],
    ['oei', 'He talks the whole way. You stop hearing it after a year or two.'],
  ],
  line: [['iitsu', 'Seventy years I have drawn water lying still. Look at it. Not one line of it lies still.']],
  there: [
    ['tome', 'There. That’s as far as we came, that day.'],
    ['iitsu', 'Hold her here.'],
    ['iitsu', 'That is not a shape. Look at it. It is a hand.'],
    ['iitsu', 'It reaches, and the fingers close. Every one of them is moving.'],
    ['oei', 'Father, your brush—'],
    ['iitsu', 'No brush. Not yet. Hold it, hold it there…'],
  ],
  held: [
    ['iitsu', 'Did you see? For one breath it stood still, and it was still running. That is the thing to draw.'],
    ['iitsu', 'Not the water. The weight in it. Take me in, before it leaves me.'],
  ],
  veilHome: ['They rowed him home. He drew the whole way, and threw every sheet over the side.'],
  ashore: [
    ['oei', 'We’ll be on the quay. Come for him when you’re ready to ride one of those.'],
    ['iitsu', 'From the end it is a hand. From its face it will be something else. The face, this time!'],
    ['tome', 'While they’re ashore. There’s a gate past the west point. Your father poured a cup there every spring.'],
    ['tome', 'He’d want it poured this year. If you’ve a mind to.'],
  ],
  depart: [
    ['iitsu', 'Ready? This time we do not come back until it is done.'],
    ['oei', 'Finish your business ashore first, if you have any. You won’t be coming back to it.'],
  ],
  departChoice: ['We go.', 'Not yet.'],
  notYet: [['oei', 'Then don’t be long. He gets worse when he waits.']],
  go: [['iitsu', 'The face. Put me on the face of one, and keep me there.']],
  rideHint: [['tome', 'Let one catch her, then turn her with it. Bow the way it runs!']],
  // tips when a wave goes by, or a ride is lost; another wave is on its way as they are said
  tipEnd1: [['tome', 'Not the face. Off the end of it, where it curls, and let it come to you. There’s another making up.']],
  tipEnd2: [['iitsu', 'Another one! Wait at the mark. It comes faster than we row.']],
  tipEnd3: [['tome', 'Sit at the mark and hold her there. It’ll find us.']],
  tipFace1: [['iitsu', 'Again! Bow east, the way it runs, and row as it lifts her. Here comes another.']],
  tipFace2: [['tome', 'Don’t fight it. Along the face, not up it. Bow east. Another’s coming.']],
  tipFace3: [['iitsu', 'Wait at the mark, bow east, and row when it lifts you. One more!']],
  riding: [['iitsu', 'Yes. YES. Hold her there!']],
  under: [
    ['iitsu', '…There. Under it.'],
    ['oei', 'Father, it’s coming down on us!'],
    ['iitsu', 'Not yet. Look how it hangs: all that weight, and it waits for us. And the mountain, so small beneath it.'],
    ['iitsu', 'That is the picture. Hold her under it. Like that. Just like that.'],
  ],
  // ---- side stories
  otokuOffer: [
    ['otoku', 'Rowing about anyway? Then bring me the morning’s bonito. Eight. The plovers will show you where.'],
    ['otoku', 'Fresh, mind. Edo pays for fresh.'],
  ],
  otokuWait: [['otoku', 'Eight, I said. The plovers, just past the point.']],
  otokuRun1: [['tome', 'They’ve turned! Watch the birds, and put your back into it.']],
  otokuRun2: [['tome', 'Off again! Bonito never wait to be paid for. Shift, and row!']],
  otokuFull: [['kichi', 'Eight. That’s Otoku’s order. Back to the quay before they turn.']],
  otokuDone: [
    ['otoku', 'Eight. Fresh enough. Two bu off the debt.'],
    ['otoku', 'Your father brought me the first bonito every year. I’d stopped expecting it.'],
  ],
  gonzaOffer: [
    ['gonza', 'The painter’s new boat. Race me. Out through the gate beyond the east point.'],
    ['gonza', 'First through it takes a bu off the other. Unless you’re scared of the point.'],
  ],
  gonzaChoice: ['You’re on.', 'Not now.'],
  gonzaAgain: [['gonza', 'Back for another beating?']],
  gonzaWin: [['gonza', '…Hm. You row like him. Don’t let it go to your head.']],
  gonzaAhead: [['gonza', 'Is that all? Your father rowed harder asleep!']],
  gonzaBehind: [['gonza', 'Hoi! Wait. WAIT, you little!']],
  raceNear: [['tome', 'There’s the gate! Everything you’ve got!']],
  gonzaLose: [['gonza', 'Too slow, Jinbei’s child! Come and try me again at the quay.']],
  gonzaDone: [['gonza', 'Don’t look at me like that. I said you row like him. That’s all you’re getting.']],
  tomeStorm: [['kichi', 'Sky’s coming down on us. Tome, are you sure about this?'], ['tome', 'Row.']],
  tomeCup: [
    ['tome', 'Here. Pour it over the side. That’s it.'],
    ['tome', 'He gave you the helm that day because his hands were going. Not because he was sure of you.'],
    ['tome', 'He was sure of the wave. He was wrong about the wave. He wasn’t wrong about you.'],
    ['kichi', '…I’ll row harder on the way back.'],
  ],
  senOffer: [
    ['sen', 'Is it true the old man draws pictures? Can you make a picture?'],
    ['sen', 'Make me a great wave! A big one, close. Close enough to be scared!'],
  ],
  senWait: [['sen', 'A big one! Close!']],
  senHave: [['kichi', 'Sen’ll have nightmares about that one.']],
  senDone: [
    ['sen', 'That’s it! That’s a real one! Were you under it?'],
    ['sen', 'I’m going to show everyone. I’m going to say you weren’t scared.'],
  ],
  // ---- asides: a word with someone when nothing needs saying
  asideOtoku: [['otoku', 'Fish first. Talk after.']],
  asideOtoku2: [['otoku', 'You’ve a painter waiting, and I’ve a market to run.']],
  asideGonza: [['gonza', 'Landed mine at first light. The early boat gets the Edo price.']],
  asideGonza2: [['gonza', 'Under a wave, for a picture. When you’re all drowned I’ll still want that hull.']],
  asideIitsu: [['iitsu', 'You’re in my light.'], ['oei', 'Don’t mind him. Nobody can.']],
  asideSen: [['sen', 'My father says the big waves eat boats. Do they?']],
  // ---- the epilogue: the village in the endless sea, once the print is made
  epiOtoku: [
    ['otoku', 'The boat’s clear, helmsman. Edo is buying the old man’s wave faster than my bonito.'],
    ['otoku', 'Bring me fish anyway. Somebody has to eat.'],
  ],
  epiGonza: [
    ['gonza', 'Seen the print? That’s my boat in the trough. The fast one.'],
    ['gonza', '…Fine. Yours is the one under the wave. Don’t tell anyone I said so.'],
  ],
  epiSen: [['sen', 'I put your picture up next to his. Mine’s better. Mine has you in it.']],
  epiIitsu: [
    ['iitsu', 'Thirty-six views of the mountain, the publisher wants now. Thirty-six!'],
    ['oei', 'He means thank you. The sea is yours whenever you want it. He’ll want it again.'],
  ],
};

// The light of each scene (points of the day cycle, see palette.js): the prologue's dawn, the
// village's morning, the open sea at midday, the afternoon ashore, the late day of the ride.
const DAWN = 0.865, MORNING = 0.06, NOON = 0.14, AFTERNOON = 0.2, LATE = 0.25;

const STEPS = ['prologue', 'wake', 'toMarket', 'toSea', 'ashore', 'ride', 'finale', 'told'];
const CATCH = 8;
/** Otoku's shoal turns and runs when this many are aboard, from one ground to the next. */
const SHOAL_RUNS = [3, 6];
const GROUNDS = [[PLACES.shoal.x, PLACES.shoal.z], [-206, -356], [-122, -388]];

/** The four side stories: who gives each, and what the list says at each state. */
const QUESTS = {
  otoku: { giver: 'otoku', title: 'Otoku’s order', active: (q) => `${q.n} of ${CATCH} bonito · follow the plovers`, ready: 'take the bonito to Otoku' },
  gonza: { giver: 'gonza', title: 'Gonza’s wager', active: () => 'first through the gate beyond the east point', ready: '' },
  tome: { giver: null, title: 'Jinbei’s cup', active: () => 'row through the gate beyond the west point', ready: '' },
  sen: { giver: 'sen', title: 'A picture for Sen', active: () => 'E pulls a print: a great wave, close', ready: 'bring the print to Sen on the jetty' },
};

// Gonza's course for the race, in the village's frame: off the quay, out past the east point, and
// through the gate.
const COURSE = [[157, 97], [205, 35], [322, -300], [PLACES.eastGate.x, PLACES.eastGate.z], [376, -630]];
const GONZA_SPEED = 10.6;

export class Story {
  /**
   * hooks: { boat, sea, life, weather, audio, place(x, z, heading), look(yaw, pitch),
   *          caption(title, sub, hold), finale() }
   */
  constructor(hooks) {
    this.h = hooks;
    this.active = false;
    this.step = null;
    this.gen = 0;
    this.clock = 0;
    this.waiters = [];
    this.debt = 12;            // in bu; four bu to the ryō
    this.held = null;          // { t, x, y, glow } while a moment is held still
    this.gloom = 0;            // weather gathering over the prologue's dawn
    this.aboard = false;       // the painter and his daughter are in the boat
    this.noGate = false;       // the great wave does not ease for the boat
    this.line = null;          // the line on screen: { who, text, shown, auto, hold, done }
    this.choices = null;
    this.talking = false;      // a conversation the player must step through
    this.lookAt = null;        // world point the camera should turn toward
    this.target = null;        // { x, y, z, label } for the main marker
    this.prompt = null;        // the person in reach
    this.talked = null;
    this.wantTalk = null;
    this.flags = {};
    this.faces = {};
    this.matrix = m4.identity();
    this.veilOn = false;
    this.quietUntil = 0;
    this.endCard = 0;
    this.zoom = 0;             // 0..1: how far the eye has closed in on a speaker
    this.closeFov = 30;
    this.slow = false;         // the sea slows almost to a stop for a moment that matters
    this.timeScale = 1;
    this.seek = false;         // the marker follows a great wave the boat should face
    this.gazeH = null;
    this.cam = null;
    this.gazing = false;
    this.gaze = null;
    this.speech = 0;
    this.holdBoat = false;     // the oars rest (a race about to start)
    this.quests = {};          // id -> { state: 'open' | 'active' | 'ready' | 'done' | 'lost', n }
    this.race = null;          // { t, s, done, winner }
    this.gonzaAt = 0;          // where Gonza's boat is along his course (metres), when not tied up
    this.storm = 0;            // the squall at the west gate
    this.nextBolt = 0;
    this.played = 0;           // seconds of the tale, for the last card
    this.epilogue = false;     // the endless sea after the tale: the village has a word about the print
    this.saved = this.load();
    // the coast's two gates stand in every mode
    this.h.life.fixedTorii = [PLACES.eastGate, PLACES.westGate].map((g, i) => {
      const w = world(g.x, g.z);
      return { key: `gate${i}`, x: w[0], z: w[1] };
    });
  }

  // ---- saving
  load() {
    try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d && STEPS.includes(d.step) ? d : null; } catch { return null; }
  }
  save() {
    this.saved = { step: this.step, debt: this.debt, quests: this.quests, played: this.played };
    try { localStorage.setItem(KEY, JSON.stringify(this.saved)); } catch { /* private mode */ }
  }
  forget() { this.saved = null; try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
  /** Is there a tale to pick up (beyond its opening, and not yet told)? */
  get resumable() { return !!this.saved && this.saved.step !== 'prologue' && this.saved.step !== 'told'; }
  /** Has the whole tale been told? (Then the endless sea is open.) */
  get told() { return !!this.saved && this.saved.step === 'told'; }
  /** For the last card: minutes taken and side stories finished. */
  get summary() {
    const s = this.saved || {};
    const q = s.quests || {};
    return { minutes: Math.max(1, Math.round((s.played || 0) / 60)), done: Object.values(q).filter((x) => x.state === 'done').length, of: Object.keys(QUESTS).length };
  }

  // ---- running
  /** Begin at a step (fresh from the painting), or pick up the saved one. */
  start(step = null) {
    this.stop();
    const from = step || (this.saved ? this.saved.step : 'prologue');
    const pick = !step && this.saved;
    this.debt = pick ? this.saved.debt : from === 'ashore' || from === 'ride' ? 12 : 12;
    this.played = pick ? this.saved.played || 0 : 0;
    this.quests = pick ? JSON.parse(JSON.stringify(this.saved.quests || {})) : {};
    this.active = true;
    this.fresh = true;
    this.flags = {};
    this.aboard = from === 'toSea' || from === 'ride' || from === 'finale';
    document.body.classList.add('story');
    this.purse();
    this.listQuests();
    this.run(from);
  }
  /** The endless sea, once the tale is told: the people of the coast can be spoken to again. */
  startEpilogue() {
    this.stop();
    this.epilogue = true;
  }
  stop() {
    this.epilogue = false;
    this.gen++;
    for (const w of this.waiters) w.reject(STOP);
    this.waiters.length = 0;
    this.active = false;
    this.line = null; this.choices = null; this.talking = false; this.lookAt = null; this.target = null; this.prompt = null;
    this.noGate = false; this.held = null; this.aboard = false; this.gloom = 0;
    if (this.h.sea.boost) this.h.sea.boost = null;
    this.gazing = false; this.gaze = null; this.zoom = 0; this.slow = false; this.timeScale = 1; this.seek = false; this.gazeH = null;
    this.holdBoat = false; this.race = null; this.gonzaAt = 0; this.storm = 0;
    this.seek = false; this.lockH = null; this.lockCell = null;
    this.cinema = null; this.cinemaK = 0; this.pinBoat = false; this.pinUp = 0; this.pinHeading = null; this.dusk = 0; this.cup = null;
    clearCellOverrides();
    this.h.life.extra = this.h.life.extra.filter((s) => !String(s.key).startsWith('story'));
    document.body.classList.remove('story', 'talking', 'moment', 'racing');
    for (const id of ['talk', 'goal', 'mark', 'prompt', 'veil', 'quests', 'race']) $(id).classList.remove('show');
    $('marks').textContent = '';
  }
  async run(step) {
    const gen = this.gen;
    try {
      while (step && step !== 'told' && gen === this.gen) {
        this.step = step;
        if (step !== 'prologue') this.save();
        const next = await this[step]();
        this.fresh = false;
        step = next;
      }
    } catch (e) { if (e !== STOP) throw e; }
  }

  drop(w) { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); }

  // ---- things a step can wait on
  until(cond) {
    return new Promise((resolve, reject) => { this.waiters.push({ cond, resolve, reject }); });
  }
  wait(sec) { const end = this.clock + sec; return this.until(() => this.clock >= end); }
  /** A conversation: the boat is held and each line waits for the player. */
  async say(key) {
    // one conversation at a time: a word started a moment ago finishes first
    if (this.talking) await this.until(() => !this.talking);
    this.speech++;
    const passing = this.line;
    if (passing) { this.line = null; passing.done(); }
    this.talking = true;
    document.body.classList.add('talking');
    for (const [who, text] of LINES[key]) await this.show(who, text, false);
    this.hideLine();
    this.talking = false;
    document.body.classList.remove('talking');
    this.lookAt = null;
    this.quietUntil = this.clock + 0.6;
  }
  /** Just after a conversation the key that ended it does nothing else. */
  get justSpoke() { return this.clock < this.quietUntil; }
  /** Lines spoken under way: they pass by themselves and nothing is held. */
  async bark(key, stale = 9) {
    if (this.flags[key]) return;
    this.flags[key] = true;
    // a remark waits for a gap in the talk, but not for ever: past its moment it goes unsaid
    const t0 = this.clock;
    const free = () => !this.line && !this.talking && !this.veilOn;
    await this.until(() => free() || this.clock - t0 > stale || this.gazing);
    if (!free() || this.gazing) return;
    const mine = ++this.speech;
    for (const [who, text] of LINES[key]) {
      await this.show(who, text, true);
      if (this.speech !== mine) return;
    }
    this.hideLine();
  }
  /** Say something in passing once a condition on the world comes true. */
  when(cond, key) { this.until(cond).then(() => this.bark(key)).catch((e) => { if (e !== STOP) console.error(e); }); }
  /** A remark in passing, fired and forgotten. */
  remark(key, stale = 9) { this.aside(() => this.bark(key, stale)); }
  /** Run a side conversation without holding up the step that is waiting. */
  aside(fn) { fn().catch((e) => { if (e !== STOP) console.error(e); }); }
  show(who, text, auto) {
    const c = CAST[who];
    $('talk-name').textContent = c.name;
    $('talk-seal').textContent = c.seal;
    $('talk-text').textContent = '';
    $('talk-choices').textContent = '';
    $('talk').classList.add('show');
    $('talk').classList.toggle('auto', auto);
    $('talk').classList.add('typing');
    this.h.audio.event('talk', { note: c.note });
    this.lookAt = this.whereIs(who) || (this.gazing ? this.gaze : null);
    return new Promise((resolve, reject) => {
      const w = { cond: () => false, resolve, reject };
      this.waiters.push(w);
      this.line = { who, text, shown: 0, auto, hold: 1.5 + text.length * 0.052, done: () => { this.drop(w); resolve(); } };
    });
  }
  hideLine() { this.line = null; $('talk').classList.remove('show'); }
  async choose(options, who = null) {
    this.talking = true;
    this.lookAt = who ? this.whereIs(who) : this.lookAt;
    document.body.classList.add('talking');
    $('talk-name').textContent = 'You';
    $('talk-seal').textContent = '舵';
    $('talk-text').textContent = '';
    $('talk').classList.remove('typing');
    const box = $('talk-choices');
    box.textContent = '';
    $('talk').classList.add('show');
    $('talk').classList.remove('auto');
    const picked = await new Promise((resolve, reject) => {
      const w = { cond: () => false, resolve, reject };
      this.waiters.push(w);
      this.choices = { options, resolve: (i) => { this.drop(w); resolve(i); } };
      options.forEach((text, i) => {
        const b = document.createElement('button');
        b.innerHTML = `<i>${i + 1}</i>`;
        b.append(text);
        b.addEventListener('click', () => this.pick(i));
        box.appendChild(b);
      });
    });
    this.choices = null;
    box.textContent = '';
    $('talk').classList.remove('show');
    this.talking = false;
    this.lookAt = null;
    this.quietUntil = this.clock + 0.6;
    document.body.classList.remove('talking');
    return picked;
  }
  /** Paper drawn across the picture, a few lines of text on it, and the world changed behind. */
  async veil(texts, change) {
    const el = $('veil'), tx = $('veil-text');
    tx.textContent = '';
    tx.classList.remove('show');
    el.classList.add('show');
    this.veilOn = true;
    await this.wait(1.3);
    if (change) change();
    for (const t of texts) {
      tx.textContent = t;
      tx.classList.add('show');
      this.veilSkip = false;
      const end = this.clock + 2.2 + t.length * 0.05;
      await this.until(() => this.clock >= end || this.veilSkip);
      tx.classList.remove('show');
      await this.wait(0.7);
    }
    el.classList.remove('show');
    this.veilOn = false;
    await this.wait(0.9);
  }

  /** What the sound of it needs to know. */
  heard() {
    const r = this.race;
    return {
      talking: this.talking || this.veilOn,
      held: !!this.held || this.gazing,
      seek: this.seek && this.lockH && !this.talking && this.lz() < -380 ? this.measure(this.lockH).dx : null,
      race: r && !r.done && r.t > 0 ? clamp((r.you || 0) / this.gateS, 0, 1) : null,
    };
  }

  // ---- input
  /** E, Space, Enter or a click while someone is speaking. */
  advance() {
    if (this.veilOn) { this.veilSkip = true; return true; }
    const l = this.line;
    if (!l || l.auto) return false;
    if (l.shown < l.text.length) { l.shown = l.text.length; $('talk-text').textContent = l.text; $('talk').classList.remove('typing'); return true; }
    this.line = null;
    l.done();
    return true;
  }
  pick(i) {
    if (!this.choices || i < 0 || i >= this.choices.options.length) return false;
    this.choices.resolve(i);
    return true;
  }
  /** E with someone in reach. */
  interact() {
    if (!this.prompt || this.talking || this.veilOn || (this.line && !this.line.auto)) return false;
    const id = this.prompt.id;
    // (anyone of the party a scene is waiting on will do: the painter or his daughter, say)
    const party = { iitsu: ['iitsu', 'oei'], otoku: ['otoku', 'gonza', 'iitsu', 'oei'] }[this.wantTalk] || [this.wantTalk];
    if (this.wantTalk && party.includes(id)) { this.talked = this.wantTalk; return true; }
    if (this.questTalk(id)) return true;
    const key = this.asideFor(id);
    if (key) { this.aside(() => this.say(key)); return true; }
    return false;
  }
  asideFor(id) {
    if (this.epilogue) return { otoku: 'epiOtoku', gonza: 'epiGonza', sen: 'epiSen', iitsu: 'epiIitsu', oei: 'epiIitsu' }[id] || null;
    if (id === 'otoku') return this.step === 'toMarket' ? 'asideOtoku' : 'asideOtoku2';
    if (id === 'gonza') return this.step === 'toMarket' ? 'asideGonza' : 'asideGonza2';
    if (id === 'iitsu' || id === 'oei') return 'asideIitsu';
    if (id === 'sen') return 'asideSen';
    return null;
  }

  // ---- small helpers
  goal(text, target = null) {
    if (text) $('goal').textContent = text; // (a slip being put away keeps its words while it fades)
    $('goal').classList.toggle('show', !!text);
    this.target = target;
    this.headsH = 0;
  }
  /** How far down the slips at the head of the sheet reach (measured once after they change). */
  headFoot() {
    if (!this.headsH || this.headsW !== innerWidth) { this.headsH = $('heads').offsetHeight; this.headsW = innerWidth; }
    return 16 + this.headsH;
  }
  purse() {
    const ryo = Math.floor(this.debt / 4), bu = this.debt % 4;
    $('tally-debt').textContent = this.debt > 0 ? `owed ${ryo ? `${ryo} ryō` : ''}${ryo && bu ? ' ' : ''}${bu ? `${bu} bu` : ''}` : 'the boat is clear';
    const q = this.quests.otoku;
    $('tally-hold').textContent = q && (q.state === 'active' || q.state === 'ready') ? q.n : 0;
  }
  /** Where a speaker stands (people in the boat return null: the camera stays where it is). */
  whereIs(who) {
    const p = this.people().find((q) => q.id === who);
    if (!p) return null;
    const w = world(p.x, p.z);
    return [w[0], p.y + 1.6, w[1]];
  }
  setBoat(lx, lz, heading, look = 0) {
    const w = world(lx, lz);
    // (a framed moment does not follow her across the cove: left to ease out, the eye hung
    // between there and here, and no one on the quay could be spoken to)
    this.cinema = null; this.cinemaK = 0;
    this.h.place(w[0], w[1], heading);
    this.h.look(look, 0.03);
  }
  /** Fix the hour for a scene. */
  hour(h) { this.dusk = 0; this.baseHour = h; this.h.weather.fixed = true; this.h.weather.set(h, this.storm); }
  lz() { return this.h.boat.z - VILLAGE.z; }

  // -------------------------------------------------------------------------------------------
  // The main quest
  // -------------------------------------------------------------------------------------------
  async prologue() {
    this.noGate = true;
    this.gloom = 0;
    this.hour(DAWN);
    this.goal('');
    const t0 = this.clock;
    await this.wait(1.0);
    this.h.caption('Last autumn', 'off Kanagawa', 5200);
    await this.wait(2.4);
    await this.bark('father1');
    // (the sky comes down as the wave makes up: the dawn goes to slate, and the rain begins)
    this.gloom = 0.55;
    await this.bark('father2');
    await this.until(() => this.h.boat.face > 0.3 || this.h.boat.y > 5 || this.clock - t0 > 16);
    this.remark('father3');
    await this.wait(1.5);
    await this.veil(LINES.veil, () => {
      this.hideLine();
      this.noGate = false;
      this.gloom = 0; this.storm = 0;
      this.hour(MORNING);
      this.setBoat(PLACES.mooring.x, PLACES.mooring.z, PLACES.mooring.heading, 0.15);
    });
    this.fresh = false;
    return 'wake';
  }

  async wake() {
    this.hour(MORNING);
    if (this.fresh) this.setBoat(PLACES.mooring.x, PLACES.mooring.z, PLACES.mooring.heading, 0.15);
    this.h.caption('Under the Wave', 'the village', 5000);
    await this.wait(2.0);
    await this.say('wake');
    return 'toMarket';
  }

  async toMarket() {
    this.hour(MORNING);
    if (this.fresh) this.setBoat(PLACES.mooring.x, PLACES.mooring.z, PLACES.mooring.heading, 0.15);
    const o = this.person('otoku');
    this.goal('Row across the cove to the fish market', { ...this.pin(o), label: 'Otoku' });
    this.h.caption('W A S D to row and steer', 'the mouse looks around', 7000);
    this.wantTalk = 'otoku';
    this.talked = null;
    await this.until(() => this.talked === 'otoku');
    this.wantTalk = null;
    this.goal('');
    await this.say('market');
    if ((await this.choose(LINES.choice, 'iitsu')) === 1) await this.say('why');
    await this.say('accept');
    await this.veil([], () => { this.aboard = true; });
    return 'toSea';
  }

  async toSea() {
    this.hour(NOON);
    this.aboard = true;
    if (this.fresh) this.setBoat(118, PLACES.quay.z0 - 9, -Math.PI / 2, 0);
    const p = world(60, -760);
    this.goal('Take the painter out past the point, to the great waves', { x: p[0], y: 6, z: p[1], label: 'the open sea' });
    const t5 = this.clock + 5;
    this.when(() => this.clock >= t5, 'aboard');
    this.when(() => this.lz() < -170, 'line');
    this.h.caption('Shift rows hard', '', 5000);
    // out among the great waves, the marker picks out one that is coming on, and the moment
    // waits until the boat lies off the curling end of its crest
    await this.until(() => this.lz() < -470);
    this.goal('Wait at the mark: off the curling end of a great wave, and let it come to you');
    this.beginSeek('end');
    await this.until(() => { const c = this.lockH && this.measure(this.lockH); return c && c.dx > this.window[0] && c.dx < this.window[1] && c.end; });
    this.endSeek();
    this.goal('');
    await this.moment('there', false);
    await this.say('held');
    this.endMoment();
    // home, under a page turned: the tale does not make the player row it
    await this.veil(LINES.veilHome, () => {
      this.aboard = false;
      this.setBoat(126, PLACES.quay.z0 - 8, -Math.PI / 2 - 0.15, -0.5);
    });
    return 'ashore';
  }

  /**
   * The great wave held in front of the boat: time slows, the wave rears up and creeps in, the
   * eye closes on its curl, and the conversation `key` is had in front of it; then the moment is
   * held quite still while the painter looks, and the carver's stroke passes out over it from the
   * curl. With `warm` it is the ride's: the boat held under the lip, and the day going to the
   * evening glow around it.
   */
  async moment(key, warm) {
    const c = this.coming();
    this.gazeH = warm ? this.ridden() || this.momentH || (c && c.H) : this.momentH || (c && c.H) || this.ridden();
    this.gazing = true;
    // On a ride the wave stops easing for the hull, rears up and curls over it, and the boat is
    // held on its face while the moment lasts.
    this.noGate = true;
    this.pinBoat = !!warm;
    this.slow = true;
    if (key) await this.say(key);
    const H = this.gazeH;
    const from = warm ? [this.h.boat.x, 3, this.h.boat.z] : H ? [H.worldX - crestOff(H, H.lc * 0.3) + 12, H.ampNow * 0.8, H.zc + H.lc * 0.3] : this.gaze;
    this.held = { t: 0, glow: !!warm, ...this.onScreen(from) };
    this.h.audio.event('held');
    await this.wait(1.7);
    if (!warm) { await this.show('oei', '…There it is.', true); this.hideLine(); }
    await this.until(() => this.held.t > 6.2);
    this.held = null;
  }
  endMoment() {
    this.pinBoat = false;
    this.gazing = false;
    this.slow = false;
    this.noGate = false;
    this.gazeH = null;
  }

  async ashore() {
    this.hour(AFTERNOON);
    this.aboard = false;
    if (this.fresh) this.setBoat(126, PLACES.quay.z0 - 8, -Math.PI / 2 - 0.15, -0.5);
    if (!this.quests.otoku) {
      // first time ashore: the painter goes up the quay and Tome has something to ask
      await this.wait(1.2);
      await this.say('ashore');
      for (const id of Object.keys(QUESTS)) this.quests[id] = { state: id === 'tome' ? 'active' : 'open', n: 0 };
      this.listQuests();
      this.save();
      this.h.caption('Side stories', 'people about the village want a hand · they are marked ◆', 7000);
    }
    // (picked up from a save in the middle of Otoku's order: the shoal is still out there)
    if (this.quests.otoku && this.quests.otoku.state === 'active') this.startShoal();
    const i = this.person('iitsu');
    for (;;) {
      this.goal('When you are ready, speak to Iitsu on the quay', { ...this.pin(i), label: 'Iitsu' });
      this.wantTalk = 'iitsu';
      this.talked = null;
      await this.until(() => this.talked === 'iitsu');
      this.wantTalk = null;
      await this.say('depart');
      if ((await this.choose(LINES.departChoice, 'iitsu')) === 0) break;
      await this.say('notYet');
    }
    this.goal('');
    await this.say('go');
    // whatever is not finished now stays unfinished
    if (this.race) this.endRace(null);
    this.storm = 0;
    await this.veil([], () => { this.aboard = true; });
    return 'ride';
  }

  async ride() {
    this.hour(LATE);
    this.aboard = true;
    if (this.fresh) this.setBoat(118, PLACES.quay.z0 - 9, -Math.PI / 2, 0);
    // (any ride counts, from the moment the boat leaves the quay)
    this.goal('Ride a great wave for him: wait at the mark, bow east, and let it lift her');
    this.beginSeek('face');
    this.when(() => this.h.boat.face > 0.25, 'rideHint');
    this.when(() => this.h.boat.ride > 1.5, 'riding');
    await this.until(() => this.h.boat.ride > this.rideNeed);
    this.endSeek();
    this.goal('');
    // in the middle of the ride the moment holds, under the lip, and the day goes to evening
    await this.moment(null, true);
    await this.say('under');
    return 'finale';
  }

  async finale() {
    this.goal('');
    this.step = 'told';
    this.debt = 0;
    this.save();
    this.endMoment();
    // the moment holds, and the living sea turns back into the print it came out of
    this.h.finale();
    await this.until(() => false);
  }

  // -------------------------------------------------------------------------------------------
  // Side stories
  // -------------------------------------------------------------------------------------------
  /** Talking to a giver: an offer, a hand-in, or a word on how it is going. */
  questTalk(id) {
    if (this.step !== 'ashore') return false;
    for (const [qid, Q] of Object.entries(QUESTS)) {
      if (Q.giver !== id) continue;
      const q = this.quests[qid];
      if (!q || q.state === 'done') continue;
      this.aside(() => this.questScene(qid, q));
      return true;
    }
    return false;
  }
  async questScene(qid, q) {
    if (qid === 'otoku') {
      if (q.state === 'open') { await this.say('otokuOffer'); q.state = 'active'; q.n = 0; this.startShoal(); }
      else if (q.state === 'ready') { await this.say('otokuDone'); this.finish('otoku'); this.debt -= 2; this.h.audio.event('coin'); }
      else await this.say('otokuWait');
    } else if (qid === 'gonza') {
      if (this.race) return;
      await this.say(q.state === 'lost' ? 'gonzaAgain' : 'gonzaOffer');
      if ((await this.choose(LINES.gonzaChoice, 'gonza')) === 0) await this.startRace();
    } else if (qid === 'sen') {
      if (q.state === 'open') { await this.say('senOffer'); q.state = 'active'; this.h.caption('E pulls a print', 'of whatever is in front of you', 6000); }
      else if (q.state === 'ready') { await this.say('senDone'); this.finish('sen'); }
      else await this.say('senWait');
    }
    this.listQuests();
    this.purse();
    this.save();
  }
  finish(qid) {
    this.quests[qid].state = 'done';
    this.h.audio.event('done');
    this.h.caption(QUESTS[qid].title, 'done', 4000);
    this.listQuests();
    this.save();
  }
  /** Otoku's bonito: a shoal that twice turns and runs while it is being taken. */
  startShoal() {
    const q = this.quests.otoku;
    const g = GROUNDS[SHOAL_RUNS.filter((n) => q && q.n >= n).length];
    const w = world(g[0], g[1]);
    this.h.life.extra = this.h.life.extra.filter((x) => !String(x.key).startsWith('story'));
    this.h.life.extra.push({ key: `story-shoal-${Math.floor(this.clock * 10)}`, cx: w[0], cz: w[1], seed: 0.37, size: CATCH, birds: 22, wander: 9, keen: true });
  }
  onCatch() {
    const q = this.quests.otoku;
    if (!this.active || !q || q.state !== 'active') return;
    q.n++;
    if (q.n >= CATCH) { q.state = 'ready'; this.remark('otokuFull'); }
    const run = SHOAL_RUNS.indexOf(q.n);
    const shoal = this.h.life.extra.find((x) => String(x.key).startsWith('story'));
    if (run >= 0 && shoal && q.state === 'active') {
      const w = world(...GROUNDS[run + 1]);
      this.h.life.runShoal(shoal, w[0], w[1]);
      this.h.audio.event('run');
      this.remark(`otokuRun${run + 1}`, 5);
    }
    this.purse();
    this.listQuests();
    this.save();
  }
  /** A print has been pulled: { waveBig, ... } from the album's look at the scene. */
  onPrint(scene) {
    const q = this.quests.sen;
    if (!this.active || !q || q.state !== 'active' || !scene.waveBig) return;
    q.state = 'ready';
    this.remark('senHave');
    this.listQuests();
    this.save();
  }
  /** The boat went through a gate. Returns true if the tale had a use for it. */
  onTorii(ev) {
    if (!this.active) return false;
    const L = (g) => world(g.x, g.z);
    const e = L(PLACES.eastGate), w = L(PLACES.westGate);
    if (Math.hypot(ev.x - e[0], ev.z - e[1]) < 20 && this.race && !this.race.done) { this.endRace('you'); return true; }
    const q = this.quests.tome;
    if (Math.hypot(ev.x - w[0], ev.z - w[1]) < 20 && q && q.state === 'active' && this.step === 'ashore') {
      q.state = 'done';
      this.aside(async () => {
        this.holdBoat = true;
        // she drifts on through and lies across the way beyond the gate, and the eye drops back
        // to see her framed in it, with Fuji, while the cup is poured and the sky clears
        this.cup = { gate: w, x: w[0] - 0.8, z: w[1] - 9, heading: -1.16 };
        this.h.audio.event('torii');
        await this.say('tomeCup');
        this.cup = null;
        this.holdBoat = false;
        this.finish('tome');
      });
      return true;
    }
    return false;
  }

  // ---- Gonza's race
  async startRace() {
    // both boats come to a start line off the quay, bows pointed out of the cove
    const [a, b] = COURSE;
    const h = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    this.holdBoat = true;
    await this.veil([], () => this.setBoat(a[0] - Math.cos(h) * 11 - Math.sin(h) * 1.5, a[1] - Math.sin(h) * 11 + Math.cos(h) * 1.5, h, 0.4));
    this.race = { t: -3.2, s: 0, done: false, lead: 0, glance: 0.4 };
    this.listQuests();
    for (const n of ['Three', 'Two', 'One']) { this.h.caption(n, '', 900); this.h.audio.event('count'); await this.wait(1); }
    this.h.caption('Row!', 'Shift rows hard · a great wave will carry you faster', 4000);
    this.h.audio.event('go');
    this.holdBoat = false;
  }
  endRace(winner) {
    const r = this.race;
    if (!r || r.done) return;
    r.done = true;
    r.winner = winner;
    const q = this.quests.gonza;
    if (winner) this.h.audio.event(winner === 'you' ? 'win' : 'lose');
    if (winner === 'you') { q.state = 'done'; this.debt -= 1; this.h.audio.event('coin'); this.aside(async () => { await this.bark('gonzaWin', 4); this.finish('gonza'); }); }
    else if (winner === 'gonza') { q.state = 'lost'; this.flags.gonzaLose = false; this.remark('gonzaLose', 4); }
    this.purse();
    this.listQuests();
    this.save();
  }
  /** Where Gonza's boat is along his course: [x, z, heading] in the village's frame. */
  courseAt(s) {
    let left = s;
    for (let i = 0; i < COURSE.length - 1; i++) {
      const a = COURSE[i], b = COURSE[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left <= len || i === COURSE.length - 2) {
        const u = clamp(left / len, 0, 1);
        return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, Math.atan2(b[0] - a[0], -(b[1] - a[1]))];
      }
      left -= len;
    }
    return [COURSE[0][0], COURSE[0][1], 0];
  }
  /** How far along the race's course a point stands: its nearest place on the line. */
  courseProgress(lx, lz) {
    let best = Infinity, at = 0, run = 0;
    for (let i = 0; i < COURSE.length - 1; i++) {
      const a = COURSE[i], b = COURSE[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      const u = clamp(((lx - a[0]) * dx + (lz - a[1]) * dz) / (len * len), 0, 1);
      const d = Math.hypot(lx - a[0] - dx * u, lz - a[1] - dz * u);
      if (d < best) { best = d; at = run + len * u; }
      run += len;
    }
    return at;
  }
  get gateS() {
    let s = 0;
    for (let i = 0; i < 3; i++) s += Math.hypot(COURSE[i + 1][0] - COURSE[i][0], COURSE[i + 1][1] - COURSE[i][1]);
    return s;
  }

  /** The side stories still open, in the list under the goal. */
  listQuests() {
    const el = $('quests');
    const rows = [];
    if (this.step === 'ashore') {
      for (const [qid, Q] of Object.entries(QUESTS)) {
        const q = this.quests[qid];
        const racing = qid === 'gonza' && this.race && !this.race.done;
        if (!q || q.state === 'done' || (q.state === 'open' && !racing)) continue;
        let what = q.state === 'ready' ? Q.ready : Q.active(q);
        if (qid === 'gonza') what = racing ? 'first through the gate beyond the east point' : 'Gonza beat you: try him again at the quay';
        rows.push(`<li><b>${Q.title}</b> · ${what}</li>`);
      }
      const done = Object.values(this.quests).filter((q) => q.state === 'done').length;
      if (done) rows.push(`<li class="done">${done} of ${Object.keys(QUESTS).length} side stories done</li>`);
    }
    el.innerHTML = rows.join('');
    el.classList.toggle('show', rows.length > 0);
    this.headsH = 0;
  }

  // -------------------------------------------------------------------------------------------
  // The people of the coast
  // -------------------------------------------------------------------------------------------
  /** Everyone on shore at this point of the tale: { id, kind, x, z, y, face } (local frame). */
  people() {
    const Q = PLACES.quay, J = PLACES.jetty;
    const list = [
      { id: 'otoku', kind: 'otoku', x: 118, z: Q.z0 + 2.2, y: Q.top, face: 0, talks: true },
      { id: 'v1', kind: 'villager', x: 131, z: 117, y: Q.top, face: 2.6 },
      { id: 'v2', kind: 'villager', x: 21, z: shoreLine(21) + 13, y: landLocal(21, shoreLine(21) + 13), face: 1.2 },
      { id: 'v3', kind: 'elder', x: -27, z: shoreLine(-27) + 12, y: landLocal(-27, shoreLine(-27) + 12), face: -0.6 },
      { id: 'sen', kind: 'child', x: J.x + 1.55, z: J.z0 + 11.4, y: J.top, face: 1.25, talks: (this.active && this.step === 'ashore') || this.epilogue },
      { id: 'v5', kind: 'elder', x: 106, z: 113.5, y: Q.top, face: -2.4 },
    ];
    // Gonza stands on the quay unless he is out in his boat
    if (!this.gonzaAt) list.push({ id: 'gonza', kind: 'gonza', x: 149, z: Q.z0 + 2.6, y: Q.top, face: 0.3, talks: true });
    // the painter and his daughter wait on the quay unless they are aboard (kept cleanly clear of
    // the right margin during Otoku's market close-up while staying inside mooring reach)
    if (!this.aboard) {
      list.push({ id: 'iitsu', kind: 'iitsu', x: 93.0, z: Q.z0 + 2.3, y: Q.top, face: -0.5, talks: this.active || this.epilogue });
      list.push({ id: 'oei', kind: 'oei', x: 95.8, z: Q.z0 + 3.2, y: Q.top, face: 0.2, talks: this.active || this.epilogue });
    }
    return list;
  }
  person(id) { return this.people().find((p) => p.id === id); }
  pin(p) { const w = world(p.x, p.z); return { x: w[0], y: p.y + 2.6, z: w[1] }; }
  near(t, r) { return !!t && Math.hypot(this.h.boat.x - t.x, this.h.boat.z - t.z) < r; }
  /**
   * The nearest full-sized great wave still coming toward the boat (they run toward +x, so its
   * face looks at a boat lying east of it). dx: metres until it arrives; p: just beyond the
   * southern end of its crest, where it curls hardest, which is where the boat should lie; end:
   * whether the boat lies off that end now.
   */
  coming() {
    const boat = this.h.boat;
    let best = null;
    for (const H of this.h.sea.list) {
      if (H.ampNow < 19) continue; // only a wave standing at its full height will do
      if (H.zc - VILLAGE.z > -350) continue; // and only out on the open sea, not beyond the hills
      const dx = boat.x - (H.worldX - crestOff(H, H.lc));
      if (dx < 26) continue;
      const zEnd = H.zc + H.lc + 12;
      const score = Math.hypot(dx * 0.5, boat.z - zEnd);
      if (!best || score < best.score) {
        const u = (boat.z - H.zc) / H.lc;
        best = { H, dx, score, end: u > 0.82 && u < 1.45, p: [H.worldX, H.ampNow * 0.3, zEnd] };
      }
    }
    return best;
  }
  // ---- the two wave tasks: a marker that waits where the boat should, and help when it is missed
  beginSeek(mode) {
    this.seek = mode;
    this.lockH = null; this.lockCell = null; this.wasClose = false;
    this.misses = 0; this.seekClock = 0; this.rideNeed = 5; this.riding = false;
    this.window = [40, 64];
  }
  endSeek() { this.momentH = this.lockH; this.seek = false; this.lockH = null; this.lockCell = null; this.target = null; }
  /** Where the boat lies relative to a great wave, and where it should wait for it. */
  measure(H) {
    const boat = this.h.boat;
    const endX = H.worldX - crestOff(H, H.lc);
    const dx = boat.x - endX;
    const u = (boat.z - H.zc) / H.lc;
    const m = this.misses || 0;
    const zEnd = H.zc + H.lc + 12;
    return {
      H, dx, u,
      end: u > 0.82 - 0.08 * m && u < 1.45 + 0.12 * m,
      p: [H.worldX, H.ampNow * 0.3, zEnd],
      wait: [Math.max(boat.x, endX + 70), 2, zEnd],               // off the curling end, ahead of it
      face: [Math.max(boat.x, H.worldX + 50), 2, H.zc + 8],       // square before the middle of its face
    };
  }
  /** A wave went by, a ride was lost, or nothing has happened for a while: a tip, and another wave. */
  onMiss() {
    this.misses++;
    this.seekClock = 0;
    const n = ((this.misses - 1) % 3) + 1;
    this.flags[`tipEnd${n}`] = false; this.flags[`tipFace${n}`] = false;
    this.remark(this.seek === 'face' ? `tipFace${n}` : `tipEnd${n}`, 6);
    this.window = [Math.max(28, 40 - 5 * this.misses), Math.min(100, 64 + 10 * this.misses)];
    if (this.seek === 'face' && this.misses >= 2) this.rideNeed = 4;
    this.lockCell = this.spawnWave(this.seek === 'face' ? 'face' : 'end');
    this.lockH = null;
    this.wasClose = false;
  }
  /**
   * Send a great wave to the boat: one that will arrive within half a minute, with the boat lying
   * off its curling end ('end') or square before its face ('face'). Returns its cell.
   */
  spawnWave(mode) {
    const boat = this.h.boat, sea = this.h.sea;
    const lc = 92, cellX = HERO.cellX, cellZ = HERO.cellZ;
    // out where the great waves stand in full, never inshore
    let want = Math.min(mode === 'end' ? boat.z - lc - 12 : boat.z - 8, VILLAGE.z - 600);
    const J = Math.floor(want / cellZ);
    const cz = clamp(want, J * cellZ + lc + 8, (J + 1) * cellZ - lc - 8);
    const stagger = J & 1 ? cellX * 0.5 : 0;
    const travel = HERO.speed * sea.time;
    // the cell whose centre, drifting east, reaches the boat soonest but not too soon
    const I = Math.floor((boat.x - 110 - travel - stagger) / cellX - 0.5);
    const cx = (I + 0.5) * cellX + stagger;
    const arrive = sea.time + (boat.x - (cx + travel)) / HERO.speed;
    const period = 58;
    const cell = { i: I, j: J, cx, cz, amp: 26, lc, wb: 0.98, wf: 0.28, curl: 3.35, seed: 0.42 + 0.09 * ((this.spawned || 0) % 5), bow: 7, period, phase: (((0.25 - arrive / period) % 1) + 1) % 1, boat: 0, born: sea.time };
    // (where to wait for it: fixed when it is sent. Carried along ahead of the boat, the mark
    // led whoever followed it away from the very wave that was coming for them)
    cell.waitX = boat.x + 20;
    setCellOverride(I, J, cell);
    this.spawned = (this.spawned || 0) + 1;
    return cell;
  }
  updateSeek(dt) {
    if (!this.seek) return;
    const boat = this.h.boat;
    this.seekClock += dt;
    // a sent wave: follow it once it is up
    if (this.lockCell) {
      const H = this.h.sea.list.find((x) => x.cell === this.lockCell);
      if (H && H.ampNow > 12) { this.lockH = H; this.lockCell = null; }
    }
    // still in the cove: the mark shows the way out
    if (this.lz() > -200 && !this.lockCell) {
      const p = world(120, -620);
      this.target = { x: p[0], y: 6, z: p[1], label: 'the great waves' };
      this.lockH = null;
      if (this.seek === 'face') this.trackRide();
      return;
    }
    let c = this.lockH ? this.measure(this.lockH) : null;
    if (c && (c.dx < 26 || !this.h.sea.list.includes(c.H) || !(c.H.ampNow > 8))) {
      // it went by
      const gone = this.wasClose;
      this.lockH = null; c = null;
      if (gone && !this.lockCell) { this.onMiss(); return; }
    }
    if (!c && !this.lockCell) {
      const n = this.coming();
      if (n) { this.lockH = n.H; c = this.measure(n.H); this.wasClose = false; }
    }
    if (c) {
      const spot = this.seek === 'face' ? c.face : c.wait;
      this.target = { x: spot[0], y: spot[1], z: spot[2], label: this.seek === 'face' ? 'wait here · bow east' : 'wait here' };
      if (Math.abs(boat.z - spot[2]) < 150 && c.dx < 320) this.wasClose = true;
    } else if (this.lockCell) {
      // a sent wave still making up: the mark shows where to wait for it
      const z = this.seek === 'face' ? this.lockCell.cz + 8 : this.lockCell.cz + this.lockCell.lc + 12;
      this.target = { x: this.lockCell.waitX, y: 2, z, label: this.seek === 'face' ? 'wait here · bow east' : 'wait here' };
    } else this.target = null;
    if (this.seek === 'face') this.trackRide();
    // nothing for a long while (counted only out where the great waves are)
    if (this.lz() > -420) this.seekClock = 0;
    if (this.seekClock > 45) this.onMiss();
  }

  /** A ride lost before its time counts as a miss: a tip, and another wave. */
  trackRide() {
    const boat = this.h.boat;
    if (boat.surf > 0.5) this.riding = true;
    if (this.riding && boat.surf < 0.3) { this.riding = false; this.lastRide = boat.ride; if (this.lastRideLen < this.rideNeed) this.onMiss(); }
    if (this.riding) this.lastRideLen = boat.ride;
  }

  /** The great wave the boat is riding, if any. */
  ridden() { return this.h.boat.wave || null; }

  /** Where a world point falls on screen (uv), or the middle if it is behind the eye. */
  onScreen(p) {
    const m = this.cam && this.cam.viewProj;
    if (!m || !p) return { x: 0.5, y: 0.45 };
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (w <= 0.01) return { x: 0.5, y: 0.45 };
    return {
      x: clamp(0.5 + 0.5 * (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, 0.1, 0.9),
      y: clamp(0.5 - 0.5 * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w, 0.15, 0.8),
    };
  }

  // -------------------------------------------------------------------------------------------
  // Each frame
  // -------------------------------------------------------------------------------------------
  update(dt, cam) {
    if (!this.active && !this.epilogue) return;
    this.clock += dt;
    this.played += dt;
    const boat = this.h.boat;

    // the line on screen
    const l = this.line;
    if (l) {
      if (l.shown < l.text.length) {
        l.shown = Math.min(l.text.length, l.shown + dt * 52);
        $('talk-text').textContent = l.text.slice(0, Math.floor(l.shown));
        $('talk').classList.toggle('typing', l.shown < l.text.length);
      } else if (l.auto) {
        l.hold -= dt;
        if (l.hold <= 0) { this.line = null; l.done(); }
      }
    }
    // whatever the steps are waiting for
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      let ok = false;
      try { ok = w.cond(); } catch { ok = false; }
      if (ok) { this.waiters.splice(i, 1); w.resolve(); }
    }
    if (this.held) this.held.t += dt;
    this.cam = cam;
    // While they look, the wave creeps in until it towers over the boat, then all but stops there
    // however long the talk takes; and it gathers itself and rears up, then lets go.
    const H0 = this.gazeH;
    const slowTo = H0 ? 0.004 + 0.24 * smoothstep(27, 58, boat.x - (H0.worldX - crestOff(H0, H0.lc))) : 0.05;
    const sea = this.h.sea;
    if (H0 && this.gazing) {
      if (!sea.boost || sea.boost.cell !== H0.cell) sea.boost = { cell: H0.cell, k: 1, want: 1 };
      const base = H0.ampNow / sea.boost.k;
      sea.boost.want = clamp(28 / Math.max(base, 1), 1, 1.5);
    } else if (sea.boost) sea.boost.want = 1;
    if (sea.boost) {
      sea.boost.k += (sea.boost.want - sea.boost.k) * damp(this.gazing ? 0.5 : 0.25, dt);
      sea.boost.s = (sea.boost.s || 0) + ((this.gazing ? 1 : 0) - (sea.boost.s || 0)) * damp(this.gazing ? 0.6 : 0.25, dt);
      if (!this.gazing && Math.abs(sea.boost.k - 1) < 0.003 && sea.boost.s < 0.01) sea.boost = null;
    }
    this.timeScale += ((this.slow ? slowTo : 1) - this.timeScale) * damp(this.slow ? 1.4 : 0.8, dt);
    // The ride's moment is framed from ahead of the face, as the print is: the boat on the wave,
    // the curl over it and Fuji beyond. The eye eases out there from the helm and back again.
    const warmShot = this.gazing && (this.held ? this.held.glow : this.step === 'ride');
    if (warmShot) {
      const R = this.ridden() || this.gazeH;
      const up = R ? R.ampNow : 20;
      // From beyond the curling end of the crest, low on the water and a little ahead of the face,
      // looking back along it as the print does: the curl is seen in profile, hanging over the
      // boat broadside on the face, and Fuji beyond. (The eye stays short of the wave's own
      // fishing boats near its end, so they are behind it and not in front of hers.)
      const q = R && this.h.sea.heroAt(boat.x, boat.z);
      const pos = q && q.H === R ? this.h.sea.heroPoint(R, q.s + 22, Math.min(q.l + 32, Math.max(0.6 * R.lc, q.l + 20))) : [boat.x + 22, boat.z + 32];
      this.cinema = { pos: [pos[0], 0, pos[1]], lift: 3.2, target: [boat.x - 6, up * 0.42, boat.z - 18], fov: 50 * Math.PI / 180 };
      // the boat is held low on the face, under the lip, where the print has its boats, and comes
      // round broadside to the eye with her bow toward the curl
      this.pinUp = up * 0.068;
      this.pinHeading = 1.05;
    } else { this.pinUp = 0; this.pinHeading = null; }
    // The first wave is framed as the print frames its boats: from a little above and behind the
    // boat, off her quarter, so her hull and crew lie in the foreground and the wave towers over
    // them. (The eye stays on the side away from the wave, so the wall never comes between.)
    const firstShot = this.gazing && !warmShot && this.step === 'toSea' && !!this.gaze;
    if (firstShot) {
      const g = this.gaze;
      const dx = g[0] - boat.x, dz = g[2] - boat.z, d = Math.hypot(dx, dz) || 1;
      const fx = dx / d, fz = dz / d;
      const side = -fz > 0 ? 1 : -1;
      const rx = -fz * side, rz = fx * side;
      // (low and close, aimed a little below the crest, so the boat sits in the lower third,
      // clear of the words, and the whole wave stands over her)
      this.cinema = {
        pos: [boat.x - fx * 16 + rx * 8, 0, boat.z - fz * 16 + rz * 8], lift: 4.2,
        target: [boat.x + dx * 0.5, 2.0, boat.z + dz * 0.5], fov: 54 * Math.PI / 180,
      };
    }
    const cup = this.cup && this.cup.gate;
    if (cup) this.cinema = { pos: [cup[0] + 5.5, 0, cup[1] + 27.5], lift: 3.9, target: [cup[0] - 1.0, 7.2, cup[1] - 8], fov: 53 * Math.PI / 180 };
    const shot = warmShot || firstShot || !!cup;
    // While the ride's moment is held the late day goes to the evening glow: a gold and rose sky,
    // and the red sun going down behind the sea.
    if (this.held && this.held.glow) this.dusk = Math.max(this.dusk || 0, smoothstep(0.2, 4.6, this.held.t));
    if (this.dusk > 0 && this.step === 'ride') this.h.weather.hour = LATE + (0.37 - LATE) * this.dusk;
    this.cinemaK = (this.cinemaK || 0) + ((shot ? 1 : 0) - (this.cinemaK || 0)) * damp(shot ? 1.1 : 1.6, dt);
    if (!shot && this.cinemaK < 0.002) this.cinema = null;
    if (this.gazing) {
      const H = this.gazeH;
      // Hokusai's own composition: from just beyond the curling end of the crest, looking along it
      // (on a ride the moment is framed from ahead of the face instead: see `cinema`)
      if (this.held && this.held.glow) this.gaze = [boat.x - 22, Math.max(7, (H ? H.ampNow : 20) * 0.5), boat.z - 90];
      else if (H && H.ampNow > 0) this.gaze = [H.worldX - crestOff(H, H.lc * 0.55) + 10, H.ampNow * 0.72, H.zc + H.lc * 0.55];
      if (this.talking || this.held) this.lookAt = this.gaze;
    }
    this.updateSeek(dt);
    // the eye closes in on whoever is speaking from the shore, and a little on a wave being watched
    const close = this.gazing ? (this.held && this.held.glow ? 0.1 : 0.5) : this.talking && this.lookAt ? 1 : 0;
    if (this.lookAt && !this.gazing) {
      const e = boat.helm(), p = this.lookAt;
      const d = Math.hypot(p[0] - e[0], p[1] - e[1], p[2] - e[2]);
      // (a child fills less of the frame, so the eye comes nearer still)
      const small = this.line && this.line.who === 'sen';
      this.closeFov = clamp(2 * Math.atan((small ? 3.1 : 5.4) / Math.max(d, 1)) * 180 / Math.PI, 19, small ? 27 : 36);
    } else if (this.gazing) this.closeFov = 30;
    document.body.classList.toggle('moment', this.gazing || !!this.held || this.clock < this.endCard || this.step === 'prologue');
    this.zoom += (close - this.zoom) * damp(2.2, dt);

    if (this.active) { this.updateRace(dt); this.updateSquall(dt); this.showRace(); }

    // who is in reach?
    let best = null;
    if (!this.talking && !this.veilOn && Math.abs(boat.speed) < 9) {
      for (const p of this.people()) {
        if (!p.talks) continue;
        const w = world(p.x, p.z);
        const d = Math.hypot(boat.x - w[0], boat.z - w[1]);
        // (not someone behind your back)
        const facing = cam ? ((w[0] - cam.pos[0]) * cam.fwd[0] + (w[1] - cam.pos[2]) * cam.fwd[2]) / Math.max(d, 1) : 1;
        if (d < 20 && facing > -0.25 && (!best || d < best.d)) best = { ...p, d };
      }
    }
    this.prompt = best;
    const pe = $('prompt');
    if (best && !(this.line && !this.line.auto)) {
      pe.innerHTML = `<b>E</b> speak with ${CAST[best.id] ? CAST[best.id].name : ''}`;
      pe.classList.add('show');
    } else pe.classList.remove('show');

    // the marker follows a shoal as it wanders
    const t = this.target;
    if (t && t.shoal) {
      const live = this.h.life.shoals.find((s) => s.s.key === t.shoal);
      if (live) { t.x = live.x; t.z = live.z; }
    }
    if (this.active) { this.mark(cam); this.sideMarks(cam); }
  }

  updateRace(dt) {
    const r = this.race;
    if (!r) {
      // Gonza rows home after a race, and ties up again
      if (this.gonzaAt > 0) {
        this.gonzaAt = Math.max(0, this.gonzaAt - GONZA_SPEED * 1.4 * dt);
        if (this.gonzaAt < 1) this.gonzaAt = 0;
      }
      return;
    }
    r.t += dt;
    // (at the line the helm's eye is on the man to beat, and comes forward as they go)
    if (r.glance > 0.001) {
      if (r.t > -0.4) r.glance *= 1 - damp(2.4, dt);
      this.h.look(r.glance > 0.002 ? r.glance : 0, 0.03);
    }
    if (r.t > 0 && !r.done) {
      const boat = this.h.boat;
      r.you = this.courseProgress(boat.x - VILLAGE.x, boat.z - VILLAGE.z);
      r.lead = r.you - r.s;
      // a quick start, then a steady stroke. He digs deeper when he is behind and sits up a
      // little when he is well ahead, so it is a race to the last
      const band = clamp(1 + r.lead * 0.0045, 0.9, 1.1);
      r.s += GONZA_SPEED * band * smoothstep(0, 4, r.t) * dt;
      if (r.t > 6 && r.lead < -24) this.remark('gonzaAhead', 3);
      if (r.t > 6 && r.lead > 17) this.remark('gonzaBehind', 3);
      if (r.you > this.gateS - 110) this.remark('raceNear', 3);
      if (r.s >= this.gateS) this.endRace('gonza');
    } else if (r.done) {
      r.s = Math.min(r.s + GONZA_SPEED * 0.5 * dt, this.gateS + 60);
      r.after = (r.after || 0) + dt;
      if (r.after > 14) { this.gonzaAt = r.s; this.race = null; this.listQuests(); return; }
    }
    this.gonzaAt = Math.max(r.s, 0.001);
  }

  /** The strip at the foot of the sheet while a race is on. */
  showRace() {
    const el = $('race'), r = this.race, on = !!r && !r.done;
    el.classList.toggle('show', on);
    document.body.classList.toggle('racing', on);
    if (!on) return;
    const at = (s) => `${(100 * clamp(s / this.gateS, 0, 1)).toFixed(1)}%`;
    const course = el.firstElementChild;
    course.children[0].style.left = at(r.s);
    course.children[1].style.left = at(r.you || 0);
    const m = Math.round(Math.abs(r.lead || 0));
    el.lastElementChild.textContent = r.t <= 0 ? 'Gonza’s wager' : m < 3 ? 'gunwale to gunwale' : r.lead > 0 ? `ahead by ${m} m` : `Gonza leads by ${m} m`;
  }

  /** Jinbei's cup: past the west point the sky comes down, and the gate calms it. */
  updateSquall(dt) {
    const q = this.quests.tome;
    const w = this.h.weather;
    const boat = this.h.boat;
    const lx = boat.x - VILLAGE.x, lz = this.lz();
    const want = this.step === 'prologue' ? this.gloom : this.step === 'ashore' && q && q.state === 'active' ? smoothstep(-160, -330, lx) * smoothstep(-200, -380, lz) * 0.95 : 0;
    const before = this.storm;
    this.storm += (want - this.storm) * damp(want > this.storm ? 0.35 : 0.25, dt);
    if (Math.abs(this.storm - before) > 1e-5 || this.storm > 0.001) {
      w.fixed = true;
      const flash = w.flash;
      if (this.dusk <= 0) w.set(this.baseHour ?? 0.1, this.storm);
      w.flash = flash;
    }
    if (this.storm > 0.3 && !this.flags.tomeStorm && this.step === 'ashore') this.remark('tomeStorm');
    // lightning
    this.nextBolt -= dt;
    if (this.storm > 0.6 && this.nextBolt <= 0) {
      this.nextBolt = 4 + Math.random() * 6;
      w.flash = 1;
      w.boltAz = (Math.random() - 0.5) * 5;
      w.boltSeed = Math.random() * 100;
      w.thunder = { delay: 0.4 + Math.random() * 1.8, power: 0.6 + Math.random() * 0.4 };
    }
    w.flash = Math.max(0, w.flash - dt * 2.2);
  }

  /** Pin the marker to its target on screen, or to the edge of the screen toward it. */
  mark(cam) {
    const el = $('mark'), t = this.target;
    if (!t || this.talking || this.veilOn || this.gazing) { el.classList.remove('show'); return; }
    const m = cam.viewProj;
    const w = m[3] * t.x + m[7] * t.y + m[11] * t.z + m[15];
    let x = (m[0] * t.x + m[4] * t.y + m[8] * t.z + m[12]) / (Math.abs(w) || 1e-6);
    let y = (m[1] * t.x + m[5] * t.y + m[9] * t.z + m[13]) / (Math.abs(w) || 1e-6);
    let off = false, side = 0;
    if (w <= 0 || Math.abs(x) > 0.92 || Math.abs(y) > 0.85) {
      off = true;
      const r = (t.x - cam.pos[0]) * cam.right[0] + (t.z - cam.pos[2]) * cam.right[2];
      side = w <= 0 ? (r < 0 ? -1 : 1) : Math.sign(x) || 1;
      x = side * 0.93;
      y = w <= 0 ? 0 : clamp(y, -0.3, 0.25);
    }
    const dist = Math.hypot(t.x - cam.pos[0], t.z - cam.pos[2]);
    // (never over the slips at the head of the sheet: there it hangs just below them)
    let top = (0.5 - y * 0.5) * innerHeight;
    if (Math.abs(x) * innerWidth < 520) top = Math.max(top, this.headFoot() + 20);
    el.style.left = `${(x * 0.5 + 0.5) * 100}%`;
    el.style.top = `${top}px`;
    el.classList.toggle('off', off);
    el.classList.toggle('left', off && side < 0);
    el.classList.toggle('show', dist > 26);
    el.lastElementChild.textContent = off ? (side < 0 ? `◂ ${t.label || ''}` : `${t.label || ''} ▸`) : t.label || '';
  }

  /** Small markers for the side stories: who has one to offer, and where an active one leads. */
  sideMarks(cam) {
    const box = $('marks');
    const want = [];
    if (this.step === 'ashore' && !this.talking && !this.veilOn) {
      for (const [qid, Q] of Object.entries(QUESTS)) {
        const q = this.quests[qid];
        if (!q || q.state === 'done') continue;
        const giver = Q.giver && this.person(Q.giver);
        if (giver && (q.state === 'open' || q.state === 'ready' || q.state === 'lost')) want.push({ ...this.pin(giver), label: q.state === 'ready' ? '✓' : '◆', cls: 'offer' });
        if (q.state === 'active') {
          let g = null;
          if (qid === 'tome') g = PLACES.westGate;
          if (qid === 'otoku') { const s = this.h.life.shoals.find((x) => String(x.s.key).startsWith('story')); if (s) want.push({ x: s.x, y: 16, z: s.z, label: s.s.flee ? 'they run!' : 'plovers', cls: 'side' }); }
          if (g) { const w = world(g.x, g.z); want.push({ x: w[0], y: 19.5, z: w[1], label: Q.title, cls: 'side' }); }
        }
      }
      if (this.race && !this.race.done) {
        const w = world(PLACES.eastGate.x, PLACES.eastGate.z);
        want.push({ x: w[0], y: 19.5, z: w[1], label: 'the gate', cls: 'side' });
        if (this.gonzaPose) want.push({ x: this.gonzaPose.helm[0], y: this.gonzaPose.helm[1] + 4, z: this.gonzaPose.helm[2], label: 'Gonza', cls: 'side' });
      }
    }
    while (box.children.length < want.length) { const d = document.createElement('div'); d.className = 'mark2'; d.innerHTML = '<i></i><span></span>'; box.appendChild(d); }
    const m = cam.viewProj;
    for (let i = 0; i < box.children.length; i++) {
      const el = box.children[i], t = want[i];
      if (!t) { el.style.display = 'none'; continue; }
      const w = m[3] * t.x + m[7] * t.y + m[11] * t.z + m[15];
      const x = (m[0] * t.x + m[4] * t.y + m[8] * t.z + m[12]) / (w || 1e-6), y = (m[1] * t.x + m[5] * t.y + m[9] * t.z + m[13]) / (w || 1e-6);
      const dist = Math.hypot(t.x - cam.pos[0], t.z - cam.pos[2]);
      if (w <= 0 || Math.abs(x) > 0.95 || Math.abs(y) > 0.9 || dist < 14) { el.style.display = 'none'; continue; }
      el.style.display = '';
      el.className = `mark2 ${t.cls}`;
      el.style.left = `${(x * 0.5 + 0.5) * 100}%`;
      // (never over the slips at the head of the sheet)
      let top = (0.5 - y * 0.5) * innerHeight;
      if (Math.abs(x) * innerWidth < 520) top = Math.max(top, this.headFoot() + 26);
      el.style.top = `${top}px`;
      el.firstElementChild.textContent = t.cls === 'offer' ? t.label : '';
      el.lastElementChild.textContent = t.cls === 'side' ? t.label : '';
    }
  }

  /** What the printing pass needs: the carver's stroke over a held moment. */
  fx(out) {
    out.stroke = null;
    const m = this.held;
    if (m) {
      // the stroke runs out from what is held over two seconds; the deeper cut stays while the
      // painter looks, and eases back as the moment lets go
      const u = clamp((m.t - 0.4) / 2.6, 0, 1);
      const k = smoothstep(0.2, 0.8, m.t) * (1 - smoothstep(4.6, 6.2, m.t)) * (m.glow ? 0.6 : 1);
      out.stroke = [m.x, m.y, 2.0 * u * u * (3 - 2 * u), k];
    }
  }

  // -------------------------------------------------------------------------------------------
  // Drawing the coast (in every mode: the village is part of the world)
  // -------------------------------------------------------------------------------------------
  draw(renderer, t, dt, boat, cam) {
    const dx = cam.pos[0] - VILLAGE.x, dz = cam.pos[2] - VILLAGE.z;
    if (Math.hypot(dx, dz) > 11000) return;
    const M = this.matrix;
    const flat = basis(0, 0, 0);
    m4.fromBasis([1, 0, 0], [0, 1, 0], [0, 0, 1], [VILLAGE.x, 0, VILLAGE.z], M);
    // the sheet shows nothing of the coast when the camera has its back well turned to it from the
    // open sea; from any distance the lighter cut of the village serves
    const lz = cam.pos[2] - VILLAGE.z;
    const ashore = !(lz < -520 && cam.fwd && cam.fwd[2] < -0.82);
    if (ashore) {
      renderer.addProp('land', M);
      renderer.addProp(lz > -300 && lz < 760 && Math.abs(dx) < 800 ? 'village' : 'villageFar', M);
    }
    // (people are too small to matter from further off)
    if (ashore && Math.hypot(dx, dz) <= 2600) this.drawShore(renderer, t, dt, boat, flat, M);
    this.drawAboard(renderer, t, boat, M);
  }

  /** The little red gate before the headland shrine, and the people standing about the coast. */
  drawShore(renderer, t, dt, boat, flat, M) {
    {
      const w = world(PLACES.shrine.x, PLACES.shrine.z);
      const k = 0.2, y = landLocal(PLACES.shrine.x, PLACES.shrine.z);
      m4.fromBasis([flat.f[0] * k, 0, flat.f[2] * k], [0, k, 0], [flat.r[0] * k, 0, flat.r[2] * k], [w[0], y - 0.2, w[1]], M);
      renderer.addProp('torii', M);
    }
    for (const p of this.people()) {
      const w = world(p.x, p.z);
      // people turn to watch a boat that comes close
      const bx = boat.x - w[0], bz = boat.z - w[1];
      let want = p.face;
      if (Math.hypot(bx, bz) < 60 && p.kind !== 'iitsu') want = Math.atan2(bx, -bz);
      let cur = this.faces[p.id] ?? p.face;
      let diff = want - cur;
      diff -= Math.round(diff / (2 * Math.PI)) * 2 * Math.PI;
      cur += diff * damp(2.2, dt);
      this.faces[p.id] = cur;
      const speaking = this.line && this.line.who === p.id ? 0.035 * Math.abs(Math.sin(this.clock * 9)) : 0;
      const b = basis(cur, 0, 0.02 * Math.sin(t * 0.7 + p.x));
      m4.fromBasis(b.f, b.u, b.r, [w[0], p.y + speaking, w[1]], M);
      renderer.addProp(p.kind, M);
    }
  }

  /** Whoever is in a boat: the painter and his daughter in hers, Gonza at his steering oar. */
  drawAboard(renderer, t, boat, M) {
    if (this.aboard) {
      const B = boat.basis;
      // (the passengers ride in the bow, beyond the oarsmen, where the painter sees the water first
      // and neither stands between the helm and the crew; well inboard, clear of the bilge strakes)
      for (const [kind, id, pos, turn] of [['iitsuSit', 'iitsu', [3.95, 0.8, -0.16], -0.75], ['oeiSit', 'oei', [3.1, 0.48, 0.27], 0.8]]) {
        const speaking = this.line && this.line.who === id ? 0.03 * Math.abs(Math.sin(this.clock * 9)) : 0;
        const a = turn + 0.12 * Math.sin(t * 0.31 + turn * 9);
        const c = Math.cos(a), s = Math.sin(a);
        const f = [B.f[0] * c + B.r[0] * s, B.f[1] * c + B.r[1] * s, B.f[2] * c + B.r[2] * s];
        const r = [B.r[0] * c - B.f[0] * s, B.r[1] * c - B.f[1] * s, B.r[2] * c - B.f[2] * s];
        m4.fromBasis(f, B.u, r, boat.point([pos[0], pos[1] + speaking, pos[2]]), M);
        renderer.addProp(kind, M);
      }
    }
    // Gonza at his steering oar while he is out
    if (this.gonzaPose) {
      const g = this.gonzaPose;
      m4.fromBasis(g.b.f, g.b.u, g.b.r, g.helm, M);
      renderer.addProp('gonza', M);
    }
  }

  /** Gonza's boat, tied up along the quay or out on the race. Writes boat instances from `first`. */
  boats(sea, renderer, first, tint, cam) {
    this.gonzaPose = null;
    if (Math.hypot(cam.pos[0] - VILLAGE.x, cam.pos[2] - VILLAGE.z) > 3000) return first;
    if (this.gonzaAt > 0) {
      const [lx, lz, heading] = this.courseAt(this.gonzaAt);
      const w = world(lx, lz);
      const home = this.race ? heading : heading + Math.PI; // rowing home, the bow points home
      const p = waterPose(sea, w[0], w[1], home);
      const b = basis(home, p.pitch, p.roll);
      m4.fromBasis(b.f, b.u, b.r, [w[0], p.y, w[1]], this.matrix);
      renderer.setBoat(first, this.matrix, tint, this.race && this.race.t <= 0 ? -3.3 : 3.3);
      this.gonzaPose = { b, helm: [w[0] - b.f[0] * 5.2, p.y + 0.5, w[1] - b.f[2] * 5.2] };
      return first + 1;
    }
    const w = world(PLACES.rival.x, PLACES.rival.z);
    const y = sea.height(w[0], w[1]) - DRAFT;
    const b = basis(PLACES.rival.heading, 0.01 * Math.sin(sea.time * 0.9), 0.025 * Math.sin(sea.time * 0.7));
    m4.fromBasis(b.f, b.u, b.r, [w[0], y, w[1]], this.matrix);
    renderer.setBoat(first, this.matrix, tint, -7.3); // (a negative phase: no foam at the bow; below -5: moored and empty)
    return first + 1;
  }
}

/* Pac-Man Vs. Online: client. Menu, lobby, networking, input, audio, rendering. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let S = PacSim, W = S.W, H = S.H;
  const CFG = S.CFG;
  // Player colours as in the original: P1 red, P2 blue, P3 pink, P4 green (the disc ships ghost_r/b/p/g skins).
  const SEAT_COLORS = ['#ff2a2a', '#35c8ff', '#ff5ccf', '#2bd94a'], GREY = '#9a9aa8';

  let mode = null;                 // 'offline' | 'online'
  let ws = null, room = null, you = 0;
  let snap = null, offline = null, lastPhase = null, lastCount = -1;
  let names = ['You', 'CPU', 'CPU', 'CPU'];
  const sm = { pac: null, pacAng: null, ghosts: [null, null, null], yaw: [0, 0, 0], sight: [null, null, null], start: [null, null, null], moved: [false, false, false] };
  // A ghost stands facing the camera at the start of a round, as on the original, and turns to its heading once it moves.
  function ghostYaw(i, gh) {
    const st = sm.start[i];
    if (!sm.moved[i] && st && snap.phase === 'play' && Math.hypot(gh.x - st.x, gh.y - st.y) > 0.1) sm.moved[i] = true;
    return sm.moved[i] ? View3D.YAW[gh.d] || 0 : View3D.YAW[2];
  }
  // The circle's reach moves towards its target at the original's rate: 1.3 units a frame on a 100-unit reach
  // (SPEC.md), so the fruit's pull-back takes about 1.3 s and the round-start zoom-in from 2.56x takes the 2 s
  // of "Ready". The sim changes the radius in one step; this slides it.
  const ZOOM_RATE = 1.3 * 59.94 / 100;                 // reaches per second
  // The fruit's pull-back: the program's reach goes from 100 to 200 at 1.3 a frame, 77 frames each way; here the
  // picture pulls back to CFG.fruitSightMult (the measured 1.6x) over the same 77 frames, out and back alike.
  const FRUIT_ZOOM_FRAMES = 100 / 1.3;
  function tweenSight(i, target, now, jump) {
    const t = sm.sight[i];
    if (!t) return (sm.sight[i] = { t0: now, v: target }).v;
    if (jump != null) { t.v = jump; t.t0 = now; return t.v; }
    const base = CFG.ghostSight, fruitTop = base * CFG.fruitSightMult;
    const rate = Math.max(t.v, target) > fruitTop + 1e-6 ? ZOOM_RATE * base : (fruitTop - base) * 59.94 / FRUIT_ZOOM_FRAMES;
    const step = rate * Math.min(0.1, (now - t.t0) / 1000); t.t0 = now;
    t.v = t.v < target ? Math.min(target, t.v + step) : Math.max(target, t.v - step);
    return t.v;
  }
  const START_ZOOM = 2.56;                              // the circles start the round pulled back to 256 units
  // Through the jingle the reach is held at the pulled-back value; from "Ready" it slides in, arriving at "Go".
  const sightNow = (i, target, now) => tweenSight(i, target, now, snap && snap.phase === 'countdown' && snap.left_t > PacMatch.READY ? START_ZOOM * target : null);

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }
  };
  function screen(id) {   // a new screen starts at its top (the menu's buttons sit low on a phone, and the room code is at the lobby's top)
    if ($(id).classList.contains('hidden')) scrollTo(0, 0);
    for (const s of ['menu', 'lobby', 'game']) $(s).classList.toggle('hidden', s !== id);
  }

  // ------------------------------------------------------------------ audio
  let ac = null, master = null, musicNode = null, musicName = null;
  const music = { bufs: new Map(), disc: null, enabled: true };
  function audio() {
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ac = new C(); master = ac.createGain(); master.gain.value = 0.45; master.connect(ac.destination); }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(f, dur, type, vol, to) {
    if (!audio()) return;
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol || 0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  let waka = 0, handWaka = null;
  function playEvents(ev) {
    for (const e of ev || []) {
      if ((e === 'pellet' || e === 'power') && SM.handled('pellet')) { fire('pellet'); if (e === 'power') fire('powerPellet'); continue; }
      if (e === 'eatghost' && SM.handled('ghostEatenSfx')) { fire('ghostEatenSfx'); continue; }
      const arrCue = { dash: 'dash', bonk: 'bonk', jump: 'jump', land: 'land', stun: 'stun', capsule: 'capsule', capsuleghost: 'capsuleGhost', pot: 'pot', hop: 'hop', bigpellet: 'bigPellet', clonegone: 'cloneGone' }[e];
      if (arrCue) {
        if (SM.handled(arrCue)) { fire(arrCue); continue; }
        if (e === 'dash') tone(200, 0.3, 'sawtooth', 0.12, 900); else if (e === 'bonk') tone(160, 0.2, 'square', 0.14, 60); else if (e === 'jump' || e === 'hop') tone(300, 0.25, 'triangle', 0.12, 1200);
        else if (e === 'land') tone(500, 0.08, 'square', 0.08, 250); else if (e === 'stun') { tone(1200, 0.1, 'square', 0.1, 700); setTimeout(() => tone(900, 0.1, 'square', 0.1, 500), 100); }
        else if (e === 'capsule' || e === 'capsuleghost') { tone(523, 0.08, 'square', 0.1); setTimeout(() => tone(784, 0.08, 'square', 0.1), 80); setTimeout(() => tone(1047, 0.14, 'square', 0.1), 160); }
        else if (e === 'pot') tone(400, 0.5, 'sawtooth', 0.12, 80); else if (e === 'bigpellet') tone(220, 0.12, 'square', 0.09); else if (e === 'clonegone') tone(600, 0.2, 'triangle', 0.08, 150);
        continue;
      }
      if ((e === 'fruit' || e === 'fruitghost') && SM.handled('fruitPac')) continue;      // fxDetect plays the fruit sound
      if (e === 'pellet' || (e === 'power' && art.handheld)) {
        // the "wa-ka" is Pac-Man's own screen's sound: with the disc loaded only Pac-Man hears it, as in the original
        if (art.handheld) { if (snap && snap.me < 0 && audio()) { if (handWaka) handWaka.stop(); handWaka = HandSound.play(ac, master, 'waka'); } }
        else tone((waka++ & 1) ? 440 : 330, 0.07, 'square', 0.07);
      } else if (e === 'power') tone(180, 0.35, 'sawtooth', 0.12, 720);
      else if (e === 'eatghost') { tone(900, 0.12, 'square', 0.12, 300); setTimeout(() => tone(300, 0.2, 'square', 0.1, 1200), 90); }
      else if (e === 'pacdeath') tone(700, 0.9, 'sawtooth', 0.16, 70);
      else if (e === 'fruit' || e === 'fruitghost') { tone(660, 0.08, 'square', 0.1); setTimeout(() => tone(990, 0.12, 'square', 0.1), 80); }
      else if (e === 'respawn') tone(300, 0.15, 'triangle', 0.1, 600);
    }
  }
  function stopMusic() { if (musicNode) { try { musicNode.stop(); } catch { /* already stopped */ } musicNode = null; musicName = null; } }
  /** A stream from the disc, decoded once. */
  async function streamBuf(name) {
    let buf = music.bufs.get(name);
    if (buf) return buf;
    const a = Disc.decodeAST(await music.disc.read('PROOT/AudioRes/Stream/' + name + '.z.32.c4.ast'));
    buf = ac.createBuffer(a.channels.length, a.samples, a.rate);
    a.channels.forEach((c, i) => buf.copyToChannel(c.subarray(0, a.samples), i));
    buf.loopRange = a.loopEnd > a.loopStart && a.loopEnd <= a.samples ? [a.loopStart / a.rate, a.loopEnd / a.rate] : null;
    music.bufs.set(name, buf);
    return buf;
  }
  async function playMusic(name, loop) {
    if (!hearsTV()) { stopMusic(); return; }
    if (!music.enabled || !music.disc || !audio()) return;
    if (musicName === name) return;
    stopMusic(); musicName = name;
    let buf = music.bufs.get(name);
    if (!buf) {
      try { buf = await streamBuf(name); } catch (e) { console.warn('music', name, e); return; }
      if (musicName !== name) return;      // changed our mind while decoding
    }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = !!loop;
    if (loop && buf.loopRange) { src.loopStart = buf.loopRange[0]; src.loopEnd = buf.loopRange[1]; }
    const g = ac.createGain(); g.gain.value = 0.7; src.connect(g); g.connect(master); src.start();
    musicNode = src;
  }
  // ---- sound effects and the announcer, from the disc's wave banks (client/sound.js)
  const snd = { sfx: null, voice: null, busyUntil: 0, said: new Set(), chain: 0 };
  const pick = list => list[Math.floor(Math.random() * list.length)];
  function playWave(w, vol) {
    const a = audio(); if (!a || !w) return;
    const src = a.createBufferSource(), g = a.createGain();
    src.buffer = Sound.buffer(a, w); g.gain.value = vol; src.connect(g); g.connect(master); src.start();
  }
  const sfx = (i, vol) => { if (snd.sfx && snd.sfx[i]) playWave(snd.sfx[i], vol || 0.8); };
  /** The announcer speaks one line at a time; `force` cuts in on a line that is still playing. */
  function say(i, force, vol) {
    const w = snd.voice && snd.voice[i], a = w && audio(); if (!a) return;
    if (!force && a.currentTime < snd.busyUntil) return;
    playWave(w, vol == null ? 1 : vol); snd.busyUntil = a.currentTime + w.samples / w.rate + 0.25;
  }
  // Sound follows the screen: while Pac-Man's player is looking at the handheld they hear only the handheld's own sounds,
  // as on the original (its sounds are its own, not the TV's); everyone else, and every TV screen, hears the TV.
  let onHandheld = false;
  const hearsTV = () => !onHandheld;
  const SM = SoundMap.create({
    voice: (i, force, vol) => { if (hearsTV()) say(i, force, vol); }, sfx: (i, vol) => { if (hearsTV()) sfx(i, vol); }, tone: (name, vol) => { const a = hearsTV() && audio(); if (a) Tones.play(a, master, name, vol); },
    hand: name => { if (!art.handheld || !audio()) return; if (name === 'waka' && handWaka) handWaka.stop(); const h = HandSound.play(ac, master, name); if (name === 'waka') handWaka = h; },
    ready: () => !!(snd.sfx && snd.voice)
  });
  // Loops that run while a state lasts (frightened ghosts, eaten ghosts flying home).
  const loops = {};
  // After a catch the original fades whatever loop is playing over 60 frames (SPEC.md, "Exchange screen").
  const FADE_OUT = 60 / 59.94;
  function fadeStop(src, g, fade) {
    if (!fade || !g || !ac) { try { src.stop(); } catch { /* ended */ } return; }
    const t = ac.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade);
    try { src.stop(t + fade); } catch { /* ended */ }
  }
  function setLoop(id, on, fade) {
    on = on && hearsTV();
    if (!on) { if (loops[id]) { loops[id].forEach(n => fadeStop(n, n.gainNode, fade)); delete loops[id]; } return; }
    if (loops[id] || !SM.handled(id)) return;
    const a = audio(); if (!a) return;
    loops[id] = [];
    for (const c of SM.map[id]) if (c.kind === 'sfx') for (const i of c.ids) {
      const w = snd.sfx[+i]; if (!w) continue;
      const src = a.createBufferSource(), g = a.createGain();
      src.buffer = Sound.buffer(a, w); src.loop = true; if (src.buffer.loopRange) { src.loopStart = src.buffer.loopRange[0]; src.loopEnd = src.buffer.loopRange[1]; }
      g.gain.value = c.vol == null ? 0.4 : c.vol; src.connect(g); g.connect(master); src.start(); src.gainNode = g; loops[id].push(src);
    }
  }
  const stopLoops = fade => Object.keys(loops).forEach(id => setLoop(id, false, fade));
  /** The title line plays once per launch: not in a hidden page (a preview), and not again if another copy of the page just played it. */
  function titleOnce() {
    if (document.hidden) return;
    try { const last = +localStorage.getItem('pacvs.titleAt') || 0; if (Date.now() - last < 10000) return; localStorage.setItem('pacvs.titleAt', String(Date.now())); } catch { /* no storage */ }
    fire('title');
  }
  const fire = (id, p) => SM.fire(id, Object.assign({ me: snap ? snap.me : 0 }, p));
  // What the original plays, found by matching its sound output against the disc's streams (see FIDELITY.md):
  // the opening theme on the title and menus; on the Original Pac-Man stage the classic start jingle through the
  // countdown, then no music but a siren while the round runs, and on the exchange screen a short looping tune from
  // when the new Pac-Man may press Start until they do (the disc's audio table lists the streams in order, and the
  // program starts number 9 there and number 0, the start jingle, at Start; SPEC.md). The siren is sequenced by the
  // game's own synthesiser, so it is synthesised here from its measured pitches. The pacmania streams are used on the
  // other stages.
  // The sound lab can give each stage its own music (SoundMap.musicFor): the original treatment, a stream, or none.
  const MENU_TRACK = 'Pac_Opening_Comp_LR', START_JINGLE = 'pacmanBGM00_FX_LR', CLEAR_JINGLE = 'Pac_Arr_Clear_LR', EXCHANGE_TUNE = 'pacmaniaBGM05_FX_LR', RESULTS_TUNE = 'Pac_Op_loop73_LR';
  let musicMap = SoundMap.loadMusic();
  const stageMusic = () => SoundMap.musicFor(musicMap, curDisc ? curDisc.stage : 0, snap ? snap.round : 0);
  const onOriginalStage = () => stageMusic() === 'original';
  addEventListener('storage', e => { if (e.key === SoundMap.MUSIC_KEY) musicMap = SoundMap.loadMusic(); else if (e.key === SoundMap.KEY) SM.reload(); });   // the lab saved in another tab
  // The siren: a square-ish tone that holds at 563 Hz, climbs to 844 Hz and falls back, every 0.43 s (measured).
  // The original hands its siren the percentage of pellets left as the round goes on (SPEC.md), which is what raises
  // the pitch: measured at 565 Hz at the start and 651 Hz after 106 of 176 pellets (about 25% over a whole maze),
  // steady while nothing is eaten, the period unchanged. So the sweep rises by 0.255% for every whole percent eaten.
  const SIREN = { lo: 563, hi: 844, hold: 0.12, rise: 0.18, fall: 0.13, perPercent: 0.00255 };
  let siren = null;
  function setSiren(on, fade) {
    on = on && hearsTV();
    if (!on) { if (siren) { fadeStop(siren.o, siren.g, fade); siren = null; } return; }
    if (siren || !audio()) return;
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; g.gain.value = 0.07;
    o.connect(g); g.connect(master); o.start();
    siren = { o, g, next: ac.currentTime };
  }
  function scheduleSiren() {
    if (!siren) return;
    const { hold, rise, fall } = SIREN, f = siren.o.frequency, total = snap ? (snap.eaten || 0) + (snap.left || 0) : 0;
    const k = 1 + SIREN.perPercent * (total ? Math.floor(100 * (snap.eaten || 0) / total) : 0);
    const lo = SIREN.lo * k, hi = SIREN.hi * k;
    while (siren.next < ac.currentTime + 1) {        // keep a second of sweeps scheduled ahead
      const t = Math.max(siren.next, ac.currentTime);
      f.setValueAtTime(lo, t); f.setValueAtTime(lo, t + hold); f.linearRampToValueAtTime(hi, t + hold + rise); f.linearRampToValueAtTime(lo, t + hold + rise + fall);
      siren.next = t + hold + rise + fall;
    }
  }
  // The exchange screen's tune is a stream on the disc (EXCHANGE_TUNE); without the disc's music this transcription of it
  // stands in: one voice, a 4-second loop (notes read off the original's output: start s, length s, note).
  const N = n => 440 * Math.pow(2, (n - 69) / 12), NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  const pitch = s => N(NOTE[s.slice(0, -1)] + 12 * (+s.slice(-1) + 1));
  const TUNE = [[0, 0.19, 'C7'], [0.21, 0.11, 'C7'], [0.33, 0.12, 'C7'], [0.54, 0.13, 'A6'], [0.67, 0.14, 'G6'], [0.82, 0.22, 'C7'], [1.04, 0.1, 'D#7'],
    [1.38, 0.1, 'E7'], [1.54, 0.1, 'E7'], [1.69, 0.08, 'E7'], [1.78, 0.08, 'D#7'], [1.91, 0.06, 'C#7'], [1.97, 0.25, 'C7'], [2.25, 0.11, 'C7'], [2.38, 0.1, 'C7'],
    [2.59, 0.13, 'A6'], [2.73, 0.15, 'G6'], [2.88, 0.15, 'C7'], [3.09, 0.7, 'A6'], [3.78, 0.08, 'G#6'], [3.86, 0.12, 'G6']], TUNE_LEN = 4.0;
  let tune = null;
  function setTune(on) {
    on = on && hearsTV();
    if (!on) { if (tune) { tune.nodes.forEach(n => { try { n.stop(); } catch { /* ended */ } }); tune = null; } return; }
    if (tune || !audio() || !music.enabled) return;
    tune = { next: ac.currentTime + 0.05, nodes: [], stream: !!music.disc };
    if (tune.stream) {          // the disc's own stream, looped
      const me = tune;
      streamBuf(EXCHANGE_TUNE).then(buf => {
        if (tune !== me) return;
        const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = buf; src.loop = true;
        if (buf.loopRange) { src.loopStart = buf.loopRange[0]; src.loopEnd = buf.loopRange[1]; }
        g.gain.value = 0.7; src.connect(g); g.connect(master); src.start(); me.nodes.push(src);
      }, e => { console.warn('music', EXCHANGE_TUNE, e); me.stream = false; });
    }
  }
  function scheduleTune() {
    if (!tune || tune.stream) return;
    while (tune.next < ac.currentTime + 1.5) {
      const t0 = tune.next;
      for (const [at, len, note] of TUNE) {
        const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = pitch(note);
        g.gain.setValueAtTime(0.06, t0 + at); g.gain.setValueAtTime(0.06, t0 + at + len - 0.01); g.gain.linearRampToValueAtTime(0, t0 + at + len);
        o.connect(g); g.connect(master); o.start(t0 + at); o.stop(t0 + at + len + 0.02); tune.nodes.push(o);
      }
      tune.nodes = tune.nodes.slice(-60); tune.next = t0 + TUNE_LEN;
    }
  }

  // ------------------------------------------------------------------ disc assets
  const art = { pac: [], logo: null, press: null, mazes: [], three: null, screens: null, handheld: null };
  let view3 = null, screenView = null, onDiscMaze = false, curStage = null, stageWant = 0, curDisc = null, curArr = null, pacScreen = null;
  const blockStages = new Map();   // Arrangement levels' block stages (3D and handheld), made once per maze
  /** Switch the board to another maze (or back to the built-in one). A maze that came from the disc also
   *  loads its 3D stage model; until that is ready the flat view is used. */
  function setMaze(m) {
    const next = m ? PacSim.create(m) : PacSim;
    const disc = m && art.mazes.find(d => d.rows.join('/') === m.rows.join('/'));
    curStage = null; onDiscMaze = false; stageWant = disc ? disc.stage : 0; curDisc = disc || null; curArr = null;
    if (m && m.arrange && art.three && typeof BlockStage !== 'undefined') {
      // Arrangement levels have their own look, the toy-block world, made in code for every screen
      const key = m.rows.join('/');
      if (!blockStages.has(key)) blockStages.set(key, { stage: BlockStage.build(m, key), hand: BlockStage.handheldImage(m) });
      curArr = Object.assign({ blocks: blockStages.get(key).hand }, m); curStage = blockStages.get(key).stage; onDiscMaze = true; stageWant = -1;
    } else if (disc && art.three && music.disc) {
      const want = disc.stage;
      View3D.loadStage(music.disc, art.three, disc).then(st => { if (stageWant === want) { curStage = st; onDiscMaze = true; } }, e => console.warn('stage model', e));
    }
    if (next === S) return;
    S = next; W = S.W; H = S.H; cell = 0; sm.pac = null; sm.ghosts = [null, null, null];
  }
  /** The 3D ghost view, when the disc's models are loaded and one of the disc's mazes is in play. */
  function ghostView3D() {
    if (!onDiscMaze || !art.three || view3 === false) return null;
    if (!view3) { try { view3 = View3D.create(art.three) || false; } catch (e) { console.warn('3D view', e); view3 = false; } }
    return view3 || null;
  }
  /** The original shared screen for ghost players (layout, panels and the three 3D circles). */
  function sharedScreen() {
    if (!onDiscMaze || !art.three || !art.screens || screenView === false) return null;
    if (!screenView) {
      try {
        screenView = Screens.create(art.screens, art.three) || false;
        if (screenView) { screenView.canvas.className = 'shared'; $('stage').insertBefore(screenView.canvas, $('banner')); }
      } catch (e) { console.warn('shared screen', e); screenView = false; }
    }
    return screenView || null;
  }
  /** Pac-Man's own screen, drawn from the disc's pictures, when a disc maze is in play. */
  function pacScreenCanvas() {
    if (!art.handheld || !(curDisc || curArr) || pacScreen === false) return null;
    if (!pacScreen) {
      const c = document.createElement('canvas'); c.width = Handheld.W; c.height = Handheld.H; c.className = 'shared pixel';
      $('stage').insertBefore(c, $('banner'));
      pacScreen = { canvas: c, ctx: c.getContext('2d'), frame: Handheld.frame(), cam: { dy: 0 }, img: null };
    }
    return pacScreen;
  }
  const freshCache = new WeakMap();
  function freshPellets() {   // the stage's pellets as they are at the start of a round
    const m = curArr || curDisc;
    if (!freshCache.has(m)) { const a = new Uint8Array(W * H); m.rows.forEach((row, y) => [...row].forEach((ch, x) => { a[y * W + x] = ch === '.' ? 1 : ch === 'o' ? 2 : 0; })); freshCache.set(m, a); }
    return freshCache.get(m);
  }
  function drawPacScreen(ps, now) {
    const st = stageSize(), cw = Math.max(240, Math.min(st.w, st.h * 3 / 2));
    ps.canvas.style.width = cw + 'px'; ps.canvas.style.height = cw * 2 / 3 + 'px';
    const pacs = { pacPlayer: snap.pacPlayer };
    if (snap.phase === 'countdown') ps.cam = { dy: 0 };
    const moved = sm.pac && ps.last && Math.hypot(sm.pac.x - ps.last.x, sm.pac.y - ps.last.y) > 0.002;
    if (moved) ps.movedAt = now;
    ps.last = sm.pac ? { x: sm.pac.x, y: sm.pac.y } : null;
    const view = fxViews(now);
    const waiting = myHandoff();
    Handheld.render(art.handheld, ps.frame, {
      banner: waiting,
      ...(curArr ? { blocks: curArr.blocks } : { seg: art.handheld.segments[curDisc.stage - 1], c0: curDisc.colOffset, r0: curDisc.rowOffset }), W, H, pellets: waiting ? freshPellets() : snap.pellets,
      pac: !waiting && sm.pac ? { x: sm.pac.x, y: sm.pac.y, d: sm.pac.d, moving: now - (ps.movedAt || 0) < 120, a: snap.pac && snap.pac.a, ds: snap.pac && snap.pac.ds, bk: snap.pac && snap.pac.bk, sq: squashOf('pac', snap.pac, now) } : null,
      standin: standins(), owner: [0, 1, 2, 3].map(seat => { const i = snap.ghosts.findIndex((_, k) => S.playerOfGhost(snap, k) === seat); return i >= 0 ? gcolor(i) : -1; }),
      ghosts: waiting ? [] : sm.ghosts.map((gh, i) => gh && snap.ghosts[i] ? { x: gh.x, y: gh.y, d: gh.d, m: snap.ghosts[i].m, seat: gcolor(i), standin: !!standins()[S.playerOfGhost(snap, i)], a: snap.ghosts[i].a, st: snap.ghosts[i].st, ds: snap.ghosts[i].ds, bk: snap.ghosts[i].bk, sq: squashOf('g' + i, snap.ghosts[i], now) } : null).filter(Boolean),
      pacSeat: waiting ? snap.next : snap.pacPlayer, scores: snap.scores, target: snap.target, fruit: waiting ? null : snap.fruit, frightLeft: snap.frightLeft, time: now / 1000, cam: ps.cam,
      pads: waiting ? null : arrPads(), clones: waiting ? [] : (snap.clones || []).map(c => Object.assign({}, c, { seat: c.of < 0 ? -1 : gcolor(c.of) })), big: waiting ? [] : snap.big,
      pops: isCaught() ? [] : view.pops.map(p => ({ x: p.x, y: p.y, text: p.text })),   // the original's handheld shows no points over Pac-Man's end dust: waiting ? [] : view.dust, sparks: waiting ? [] : view.sparks,
      caught: isCaught() ? (now - phaseT0) / 1000 : null
    });
    if (!ps.img) ps.img = new ImageData(ps.frame.data, Handheld.W, Handheld.H);
    ps.ctx.putImageData(ps.img, 0, 0);
  }
  const mazeOf = () => {
    const v = $('mazeSel').value, m = /^disc:(\d+)$/.exec(v);
    if (m) return art.mazes.find(d => d.stage === +m[1]) || null;
    const lv = PacArrange.byId(v);                 // an Arrangement level: a disc maze (or the built-in one) with pads and capsules laid over it
    if (!lv) return null;
    const base = lv.base ? art.mazes.find(d => d.stage === lv.base) : PacSim.BUILTIN;
    return base ? PacArrange.apply(base, lv) : null;
  };
  const arrLevels = () => PacArrange.LEVELS.filter(l => !l.base || art.mazes.some(d => d.stage === l.base));
  /** Fill the maze menu with the stages found on the disc. */
  function fillMazes() {
    const sel = $('mazeSel'), keep = store.get('pacvs.maze');
    const opt = d => `<option value="disc:${d.stage}">${esc(d.name)}</option>`;
    const group = (label, items) => items.length ? `<optgroup label="${label}">${items.join('')}</optgroup>` : '';
    sel.innerHTML = '<option value="builtin">Built-in maze</option>' +
      group('Stages on the menu', art.mazes.filter(d => d.official).map(opt)) +
      group('Other layouts on the disc', art.mazes.filter(d => !d.official).map(opt)) +
      group('Arrangement levels (pads and capsules)', arrLevels().map(l => `<option value="${l.id}">${esc(l.name)}</option>`));
    sel.value = [...sel.options].some(o => o.value === keep) ? keep : art.mazes.length ? 'disc:1' : 'builtin';
  }
  function toCanvas(t) { const c = document.createElement('canvas'); c.width = t.w; c.height = t.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(t.rgba), t.w, t.h), 0, 0); return c; }
  // The menus in the original's style: its own pictures from the disc's title and rule screens, as CSS images
  // (index.html styles body.disc-ui). The original's banner for each of its six stages, by the name on it.
  const BANNERS = { 'Haunted Hall': 'banner_ph', 'Manic Manor': 'banner_hh', 'R.I.P. Park': 'banner_dp', 'Frantic Forest': 'banner_uw', 'Panic Pier': 'banner_wb', 'Original Pac-Man': 'banner_or' };
  const menuPics = {};
  async function menuArt(d, titleTex) {
    const pics = {};
    for (const n of ['PAC_Rule_main', 'PAC_Rule_NOP', 'PAC_Rule_score', 'PAC_Rule_Stage']) {
      let arc; try { arc = Disc.rarc(Disc.yaz0(await d.read('PROOT/Screen/' + n + '.szs'))); } catch (e) { continue; }
      for (const [k, v] of arc) if (/\.bti$/i.test(k)) { const name = k.split('/').pop().replace(/\.bti$/i, '').toLowerCase(); if (!pics[name]) pics[name] = v; }
    }
    const url = name => { if (!pics[name]) return null; try { return toCanvas(Disc.decodeBTI(pics[name])).toDataURL(); } catch (e) { return null; } };
    const root = document.documentElement.style, set = (v, u) => { if (u) root.setProperty(v, `url("${u}")`); };
    // the title screen's background: the dot sheet in yellow (1, 1, 0) over a ground of (1, 0.92, 0) showing through its
    // holes, as the layout's two layers tint them (pac_title.blo: Haikei and dotback)
    const dots = titleTex('dot_back2.bti');
    if (dots) {
      const g = dots.getContext('2d'), im = g.getImageData(0, 0, dots.width, dots.height);
      for (let i = 0; i < im.data.length; i += 4) { const k = im.data[i + 3] / 255; im.data[i] = 255; im.data[i + 1] = Math.round(234 + 21 * k); im.data[i + 2] = 0; im.data[i + 3] = 255; }
      g.putImageData(im, 0, 0); set('--ui-dots', dots.toDataURL());
    }
    set('--ui-cursor', url('fs_pacmanicon_01')); set('--ui-cursor2', url('fs_pacmanicon_02')); set('--ui-btnA', url('fs_buttona_00')); set('--ui-btnB', url('fs_buttonb_00')); set('--ui-stick', url('fs_title3dstickanim_00'));
    for (const [k, n] of [['players', 'fs_howmanytitle_00'], ['score', 'fs_timetitle_00'], ['stage', 'fs_coursetitle_00']]) {
      const u = url(n); document.querySelectorAll(`img.plate[data-plate="${k}"]`).forEach(im => { if (u) { im.src = u; im.classList.remove('hidden'); } });
    }
    for (const name in BANNERS) menuPics[name] = url(BANNERS[name]);
    if (art.press) { $('press').src = art.press.toDataURL(); $('press').classList.remove('hidden'); }
    document.body.classList.add('disc-ui');
    showBanner();
  }
  /** The original's banner under the maze menu when one of its six stages is chosen. */
  function showBanner() {
    const m = /^disc:(\d+)$/.exec($('mazeSel').value), d = m && art.mazes.find(x => x.stage === +m[1]), u = d && menuPics[d.name];
    $('stageBanner').classList.toggle('hidden', !u); if (u) { $('stageBanner').src = u; $('stageBanner').alt = d.name; }
  }
  async function loadDisc(blob, remember) {
    const st = $('discStatus'); st.className = 'note';
    try {
      st.textContent = 'Reading disc…';
      const d = await Disc.open(blob);
      if (d.id.slice(0, 3) !== 'PRJ') throw new Error('This is a ' + (d.title || d.id) + ' disc, not Pac-Man Vs.');
      const arc = Disc.rarc(Disc.yaz0(await d.read('PROOT/Screen/PAC_title.szs')));
      const tex = n => { for (const [k, v] of arc) if (k.split('/').pop() === n) return toCanvas(Disc.decodeBTI(v)); return null; };
      art.pac = ['pac_eat.1.bti', 'pac_eat.2.bti', 'pac_eat.3.bti'].map(tex).filter(Boolean);
      art.logo = tex('pactitle_06.bti'); art.press = tex('press_start.bti');
      if (art.logo) { $('logo').src = art.logo.toDataURL(); $('logo').classList.remove('hidden'); $('title').classList.add('hidden'); }
      try { await menuArt(d, tex); } catch (e) { console.warn('menu art', e); }
      music.disc = d; music.bufs.clear();
      try { const w = await Sound.load(d); snd.sfx = w.sfx; snd.voice = w.voice; titleOnce(); } catch (e) { console.warn('sound', e); snd.sfx = snd.voice = null; }
      try {   // the original stage 1 maze, read from the disc's maze data
        art.mazes = MazeData.all(await d.read(MazeData.PATH), PacSim.makeMaze);
        try { const t = MazeData.eyeTables(await d.dol()); for (const m of art.mazes) { const e = MazeData.eyesFor(t, m); if (e) m.eyes = PacSim.packEyes(e); } }   // the eaten ghosts' way home
        catch (e) { console.warn('eyes tables', e); }
        fillMazes(); showBanner();
      } catch (e) { console.warn('maze', e); art.mazes = []; }
      try { art.three = await View3D.load(d); view3 = null; } catch (e) { console.warn('3D models', e); art.three = null; }
      try { art.screens = await Screens.load(d); } catch (e) { console.warn('shared screen', e); art.screens = null; }
      try { art.handheld = await Handheld.load(d, MazeData); HandSound.useRom(art.handheld.rom); if (pacScreen) { pacScreen.canvas.remove(); pacScreen = null; } } catch (e) { console.warn('Pac-Man screen', e); art.handheld = null; }
      if (screenView) { screenView.canvas.remove(); screenView = null; }
      st.className = 'note ok'; st.textContent = `Loaded ${d.title} (${d.id}). Original logo, sprites, music${art.three ? ', 3D ghost view' : ''} are on.`;
      if (remember) { try { await idbSet('disc', blob); } catch { /* storage unavailable */ } }
      if (!mode) playMusic(MENU_TRACK, true);
    } catch (e) { st.className = 'note err'; st.textContent = 'Could not use that file: ' + e.message; }
  }
  function idb() { return new Promise((res, rej) => { const r = indexedDB.open('pacvs', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function idbSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
  async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

  // ------------------------------------------------------------------ networking
  // The page normally comes from the game server itself. Packaged as an app it is loaded from the app's own files,
  // and the player types in where the server is (what a host's window printed, or a room link).
  const STANDALONE = !!window.PACVS_APP || location.protocol === 'file:' || /androidplatform\.net$/.test(location.hostname);
  // The Android app puts its bridge at window.PacvsApp: the page can then host a game itself, as the PC's host program
  // does. The room server (shared/hub.js) runs here in the page, the app's own web server lets friends on the Wi-Fi in.
  const APP = window.PacvsApp || null;
  let hostHub = null;   // the room server, while this device hosts
  // Hosting with the single-file host program: it tells its own browser the links that reach this PC (/hostinfo answers
  // only on the PC itself), so invites carry an address friends can use rather than "localhost".
  let hostInfo = null;
  const onThisPC = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  function fetchHostInfo() {
    if (STANDALONE || !onThisPC) return Promise.resolve(null);
    return fetch('/hostinfo', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(j => { hostInfo = j; return j; }, () => null);
  }
  /** Where friends should go: the public address, else the address on this network, else this page's own. */
  const inviteOrigin = () => (hostInfo && (hostInfo.public || hostInfo.lan)) || serverOrigin() || location.origin;
  function renderHostLinks() {
    const box = $('hostLinks'); if (!box) return;
    if (!hostInfo || !room) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    box.querySelector('h2').textContent = hostInfo.device === 'phone' ? 'Hosting from this phone' : 'Hosting from this PC';
    const q = '/?room=' + room.code, rows = [];
    if (hostInfo.public) rows.push(['Friends over the internet', hostInfo.public + q]);
    if (hostInfo.lan) rows.push(['Same Wi-Fi or network', hostInfo.lan + q]);
    $('hostLinkRows').innerHTML = rows.map(([k, v], i) => `<div class="hl"><span>${k}:</span><code>${esc(v)}</code><button data-copy="${i}">Copy</button></div>`).join('') +
      (hostInfo.upnp === 'off' && hostInfo.device === 'phone' ? '<p class="note">Friends on this Wi-Fi open the link in a browser, or type it into the app\'s Game server box. Keep this app open: the game runs on this phone. Nothing on your router was changed, so nobody elsewhere can join.</p>'
        : hostInfo.upnp === 'off' ? '<p class="note">Hosting for this network only: nothing on your router was changed, so only people on this Wi-Fi or network can join. For friends over the internet, close the program and start it again choosing to host over the internet.</p>'
        : hostInfo.upnp === 'pending' ? '<p class="note">Asking your router to open the port…</p>'
        : hostInfo.upnp === 'failed' ? `<p class="note">Your router did not open the port by itself (${esc(hostInfo.reason || 'UPnP is off')}). Friends on your network can still join. For the internet, forward TCP port ${esc(hostInfo.port)} to this PC in the router's settings ("Port forwarding"), or use the tunnel script (host/Play-Online-Windows.cmd in the game's source folder), which needs no router changes.</p>`
        : hostInfo.public ? '' : '<p class="note">The port is open, but the router did not say your public address: friends use http://&lt;your public address&gt;:' + esc(hostInfo.port) + q + '.</p>');
    box.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      const link = rows[+b.dataset.copy][1];
      try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); } catch { /* the link is shown to copy by hand */ }
    });
    if (hostInfo.upnp === 'pending') setTimeout(() => fetchHostInfo().then(() => { if (room) renderHostLinks(); }), 1500);
  }
  function serverOrigin() {
    if (!STANDALONE) return location.origin;
    let v = ($('server').value || '').trim();
    if (!v) return null;
    if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
    try { return new URL(v).origin; } catch { return null; }
  }
  function connect(then) {
    if (hostHub) { ws = loopback(); ws.onopen = then; ws.onmessage = e => onMsg(JSON.parse(e.data)); ws.onclose = () => { ws = null; }; return; }
    const origin = serverOrigin();
    if (!origin) { $('menuErr').textContent = 'Enter the game server address first (the one the host\'s window shows).'; return; }
    store.set('pacvs.server', $('server').value.trim());
    const url = origin.replace(/^http/, 'ws') + '/ws';
    ws = new WebSocket(url);
    ws.onopen = then;
    ws.onmessage = e => onMsg(JSON.parse(e.data));
    ws.onerror = () => { $('menuErr').textContent = 'Could not reach the game server.'; };
    ws.onclose = () => { if (mode === 'online') { toMenu('Disconnected from the server.'); } ws = null; };
  }
  function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
  /** The host's own seat when this device hosts: a stand-in for a socket, talking to the hub in this page. */
  function loopback() {
    const sock = { readyState: 1, onopen: null, onmessage: null, onclose: null };
    const later = f => Promise.resolve().then(f);   // as a socket would: never within the caller
    const c = hostHub.connect(text => later(() => { if (sock.readyState === 1 && sock.onmessage) sock.onmessage({ data: text }); }));
    sock.send = text => c.message(text);
    sock.close = () => { if (sock.readyState !== 1) return; sock.readyState = 3; c.close(); later(() => { if (sock.onclose) sock.onclose(); }); };
    later(() => { if (sock.onopen) sock.onopen(); });
    return sock;
  }
  function onMsg(m) {
    if (m.t === 'err') { $('menuErr').textContent = m.msg; return; }
    if (m.t === 'room') {
      mode = 'online'; room = m; you = m.you; setMaze(m.maze); names = m.players.map((p, i) => p.cpu ? kindName(p.kind || m.fill) + ' ' + (i + 1) : p.name);
      if (m.phase === 'lobby') { screen('lobby'); renderLobby(); } else showGame();
      return;
    }
    if (m.t === 'state') { snap = m; playEvents(m.ev); onSnap(); }
  }

  // ------------------------------------------------------------------ menu / lobby
  function playerName() { const n = $('name').value.trim() || 'Player'; store.set('pacvs.name', n); return n; }
  function toMenu(msg) {
    stopLoops(); clearInterval(lobbyTick); lobbyTick = null;
    if (ws) { try { send({ t: 'leave' }); ws.close(); } catch { /* closing */ } }
    mode = null; room = null; offline = null; snap = null; stopMusic(); setSiren(false); setTune(false); screen('menu'); setMaze(null);
    $('menuErr').textContent = msg || '';
    if (music.disc) playMusic(MENU_TRACK, true);
  }
  let lobbyTick = null;
  function renderLobby() {
    $('roomCode').textContent = room.code;
    const host = room.host === you, humans = room.players.filter(p => !p.cpu).length;
    // an empty seat: the host picks what plays it, everyone else sees the choice
    const pick = (i, k) => `<select class="kindSel" data-seat="${i}" aria-label="Seat ${i + 1}"><option value="standin"${k === 'standin' ? ' selected' : ''}>Stand-in ghost</option><option value="cpu"${k === 'cpu' ? ' selected' : ''}>Computer player</option></select>`;
    $('seats').innerHTML = room.players.map((p, i) => `<div class="seat ${i === you ? 'me' : ''}"><span class="dot" style="background:${SEAT_COLORS[i]}"></span>${p.cpu ? (host && !room.quick ? pick(i, p.kind || room.fill) : '<b>' + (room.quick ? 'Open seat' : kindName(p.kind || room.fill)) + '</b>') : '<b>' + esc(p.name) + '</b>'}<span class="note">${i === you ? '(you)' : ''}${i === room.host ? ' host' : ''}</span></div>`).join('');
    for (const sel of document.querySelectorAll('#seats .kindSel')) sel.onchange = () => send({ t: 'seat', i: +sel.dataset.seat, kind: sel.value });
    clearInterval(lobbyTick); lobbyTick = null;
    if (room.quick) {
      // quick match: starts by itself; the host may start early once a second person is in
      $('start').classList.toggle('hidden', !host || humans < 2);
      const got = Date.now(), note = () => {
        const left = room.startsIn == null ? null : Math.max(0, room.startsIn - Math.round((Date.now() - got) / 1000));
        $('lobbyNote').textContent = humans < 2 ? `Looking for players… ${humans} of 4. The match starts ${room.autoFill ? 'a minute after the second player arrives' : 'when four players are in'}; share the room code to bring friends.`
          : left != null ? `${humans} of 4 players. Starting in ${left} s, or as soon as four are in; empty seats go to computer players.`
          : `${humans} of 4 players. Waiting for four players.`;
      };
      note(); if (room.startsIn != null) lobbyTick = setInterval(note, 1000);
    } else {
      $('start').classList.toggle('hidden', !host);
      $('lobbyNote').textContent = host ? 'You are the host. Start whenever everyone is in.' : 'Waiting for the host to start.';
    }
    renderHostLinks();
  }
  /** The colour seat ghost i wears right now (-1 = a grey stand-in): its player's, or the colour of the ghost that woke it. */
  const gcolor = i => { const c = snap.ghosts[i] && snap.ghosts[i].c; return c == null ? S.playerOfGhost(snap, i) : c; };
  // seats played by a grey stand-in ghost rather than a person or a computer player
  const standins = () => snap.kinds ? snap.kinds.map(k => k === 'standin') : [0, 1, 2, 3].map(i => snap.fill === 'standin' && !!snap.human && !snap.human[i]);
  const kindName = k => k === 'standin' ? 'Stand-in' : 'CPU';
  const seatKinds = () => ['human', $('kind1').value, $('kind2').value, $('kind3').value];
  const gcss = i => { const c = gcolor(i); return c < 0 ? GREY : SEAT_COLORS[c]; };
  const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  $('solo').onclick = () => {
    audio(); const opts = { start: $('soloRole').value, level: +$('soloLevel').value, target: +$('target').value, maze: mazeOf(), kinds: seatKinds() };
    store.set('pacvs.solo', JSON.stringify({ start: opts.start, level: opts.level, target: opts.target, kinds: opts.kinds })); store.set('pacvs.maze', $('mazeSel').value); startOffline(opts);
  };
  $('host').onclick = () => { audio(); $('menuErr').textContent = ''; store.set('pacvs.maze', $('mazeSel').value); connect(() => send({ t: 'create', name: playerName(), maze: mazeOf(), target: +$('target').value, kinds: seatKinds() })); };
  $('find').onclick = () => { audio(); $('menuErr').textContent = ''; store.set('pacvs.fillCpu', $('fillCpu').checked ? '1' : '0'); connect(() => send({ t: 'find', name: playerName(), fill: $('fillCpu').checked })); };
  $('join').onclick = () => {
    audio(); const c = $('code').value.trim().toUpperCase();
    if (c.length !== 4) { $('menuErr').textContent = 'Room codes have 4 letters.'; return; }
    $('menuErr').textContent = ''; connect(() => send({ t: 'join', code: c, name: playerName() }));
  };
  // the original's menu sounds: the cursor as the choice moves (keyboard, pad), confirm on a button, back on leaving
  $('mazeSel').addEventListener('change', showBanner);
  let menuKeys = false;
  addEventListener('keydown', () => { menuKeys = true; }, true); addEventListener('pointerdown', () => { menuKeys = false; }, true);
  for (const id of ['menu', 'lobby']) {
    $(id).addEventListener('focusin', e => { if (menuKeys && /^(BUTTON|SELECT|INPUT)$/.test(e.target.tagName)) fire('menuMove'); });
    $(id).addEventListener('change', e => { if (e.target.tagName === 'SELECT') fire('menuMove'); });
    $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) fire(b.id === 'leave' ? 'menuBack' : 'menuOk'); });
  }
  $('start').onclick = () => send({ t: 'start' });
  $('leave').onclick = () => toMenu();
  $('copyLink').onclick = async () => {
    const link = `${inviteOrigin()}/?room=${room.code}`;
    try { await navigator.clipboard.writeText(link); $('lobbyNote').textContent = 'Invite link copied.'; }
    catch { $('lobbyNote').textContent = 'Copy this link: ' + link; }
  };
  $('disc').onchange = e => { const f = e.target.files[0]; if (f) { audio(); loadDisc(f, true); } };
  // A button for the file dialog, and drag-and-drop anywhere on the menu as a fallback for frames that block the dialog.
  $('pick').onclick = () => { try { $('disc').click(); } catch (e) { $('discStatus').className = 'note err'; $('discStatus').textContent = 'The file dialog is blocked here. Drag the disc image onto this page instead.'; } };
  const hasFile = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  addEventListener('dragover', e => { if (hasFile(e)) { e.preventDefault(); $('drop').classList.add('over'); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
  addEventListener('drop', e => {
    if (!hasFile(e)) return;
    e.preventDefault(); $('drop').classList.remove('over');
    const f = e.dataTransfer.files[0]; if (f) { audio(); loadDisc(f, true); }
  });

  // ------------------------------------------------------------------ offline play
  let soloOpts = { start: 'ghost', level: 1, target: 7000, maze: null };
  function startOffline(opts) {
    if (opts) soloOpts = opts;
    setMaze(soloOpts.maze);
    mode = 'offline'; you = 0; room = null;
    const kinds = soloOpts.kinds || ['human', 'standin', 'standin', 'standin'];
    names = [playerName(), ...[1, 2, 3].map(i => kindName(kinds[i]) + ' ' + i)];
    offline = { match: new PacMatch.Match(i => i === 0, undefined, soloOpts), inputs: [null, null, null, null], acts: [false, false, false, false], acc: 0, last: performance.now() };
    offline.match.start(); snap = offline.match.view(0); showGame();
  }
  function offlineFrame(now) {
    const o = offline, m = o.match;
    o.acc += Math.min(0.1, (now - o.last) / 1000); o.last = now;
    while (o.acc >= CFG.tick && m.phase !== 'final') {
      o.acc -= CFG.tick;
      const prev = m.phase;
      m.tick(o.inputs, undefined, o.acts); o.acts.fill(false);
      if (m.phase === 'countdown' && prev !== 'countdown') o.inputs.fill(null);
      if (m.phase === 'play' || prev === 'play') playEvents(m.sim.events);
    }
    snap = m.view(0); onSnap();
  }

  // ------------------------------------------------------------------ input
  const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
  let lastDir = -1;
  function setDir(d) {
    if (mode === 'online') send({ t: 'in', d }); else if (offline) offline.inputs[0] = d;
    lastDir = d;
  }
  /** My ghost's power on the button (Arrangement levels): the hop (pink capsule) or the dash (red capsule), or null. */
  const myPower = () => { const g = snap && snap.phase === 'play' && snap.me >= 0 && snap.ghosts[snap.me]; return g && g.hp > 0 ? 'hop' : g && g.dp > 0 ? 'dash' : null; };
  function act() {
    if (!myPower()) return false;
    if (mode === 'online') send({ t: 'act' }); else if (offline) offline.acts[0] = true;
    return true;
  }
  // Hand-over: after a catch the new Pac-Man says when they are ready (the original's exchange screen asks them to press Start).
  const myHandoff = () => !!(snap && snap.phase === 'handoff' && snap.next === you);
  // the exchange screen first counts the stolen points across, then asks the new Pac-Man to press Start
  const exchangeDone = () => !snap || !art.screens || !exch || performance.now() >= exchReadyAt();
  const byCatch = s => !!s && s.catcher >= 0 && (s.why === 'caught' || s.why === 'won');
  // a cleared maze: the bonus counted on the same screens (the amber picture, then the exchange screen), then on at once
  // (a bonus that reaches the target ends the game at once instead: no screens, as SPEC.md reads the program)
  const byClear = s => !!s && s.catcher < 0 && s.bonus > 0 && s.why === 'cleared';
  const exchTune = () => !!(exch && !exch.final && !exch.clear && !exch.leaveT0 && (snap.phase === 'roundover' || snap.phase === 'handoff') && performance.now() >= exchReadyAt());
  function ready() {
    if (!myHandoff() || !exchangeDone()) return false;
    if (mode === 'online') send({ t: 'ready' }); else if (offline) offline.match.ready(0);
    return true;
  }
  addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (myHandoff() && e.code !== 'Escape' && e.code !== 'KeyM') { e.preventDefault(); ready(); return; }
    if (e.code in KEYS) { e.preventDefault(); if (mode) setDir(KEYS[e.code]); }
    else if (e.code === 'Space' || e.code === 'KeyJ') { if (mode) { e.preventDefault(); act(); } }
    else if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); toggleFullscreen(); }
    else if (e.code === 'KeyM') { music.enabled = !music.enabled; if (!music.enabled) stopMusic(); else onSnap(true); }
    else if (e.code === 'Escape' && mode) toMenu();
  });
  document.querySelectorAll('#pad button').forEach(b => { b.addEventListener('pointerdown', e => { e.preventDefault(); setDir(+b.dataset.d); }); });
  $('hop').addEventListener('pointerdown', e => { e.preventDefault(); act(); });
  const cv = $('cv'), g = cv.getContext('2d');
  $('stage').addEventListener('pointerdown', () => { ready(); });
  // Swipes, anywhere on the playing area (the maze, the ghost's 3D view or the shared screen): the direction is taken as
  // soon as the finger has moved SWIPE px, and a swipe can bend into a new direction without lifting the finger (each
  // turn starts a new swipe from where the last one was taken). A quick tap uses the ghost's power (hop or dash); on
  // the exchange screen it says ready, as before. The page does not scroll or zoom under the finger while playing.
  const SWIPE = 18, TAP_MS = 250;
  let sw = null;
  const stageEl = $('stage');
  const touchOf = (e, id) => [...e.changedTouches].find(t => t.identifier === id);
  stageEl.addEventListener('touchstart', e => {
    if (!mode || sw) return;
    const t = e.changedTouches[0]; sw = { id: t.identifier, x: t.clientX, y: t.clientY, t0: performance.now(), moved: false };
  }, { passive: true });
  stageEl.addEventListener('touchmove', e => {
    if (!mode) return;
    e.preventDefault();
    const t = sw && touchOf(e, sw.id); if (!t) return;
    const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (Math.hypot(dx, dy) < SWIPE) return;
    const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
    if (d !== lastDir || !sw.moved) setDir(d);
    sw.x = t.clientX; sw.y = t.clientY; sw.moved = true;
  }, { passive: false });
  const swipeEnd = e => {
    const t = sw && touchOf(e, sw.id); if (!t) return;
    if (e.type === 'touchend' && !sw.moved && performance.now() - sw.t0 < TAP_MS && !myHandoff()) act();
    sw = null;
  };
  stageEl.addEventListener('touchend', swipeEnd);
  stageEl.addEventListener('touchcancel', swipeEnd);
  let padA = false, padSel = false;
  // Fullscreen: the button in the corner, F, or a gamepad's Select. The whole page goes fullscreen, so the menus,
  // the lobby and every screen of the game fill it; the pictures resize themselves as on any resize.
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const fsOK = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  function toggleFullscreen() {
    if (!fsOK) return;
    try {
      if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { const r = document.documentElement, go = r.requestFullscreen || r.webkitRequestFullscreen; const p = go.call(r, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => { /* refused (not from a click or key) */ }); }
    } catch { /* not allowed here */ }
  }
  const fsBtn = $('fullscreen');
  if (fsBtn) {
    fsBtn.hidden = !fsOK;   // iPhone Safari has no fullscreen for pages; the button stays away there
    fsBtn.onclick = () => { toggleFullscreen(); fsBtn.blur(); };
    const label = () => { const on = !!fsEl(); fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); fsBtn.title = on ? 'Leave fullscreen (F)' : 'Fullscreen (F)'; fsBtn.classList.toggle('on', on); };
    document.addEventListener('fullscreenchange', label); document.addEventListener('webkitfullscreenchange', label); label();
  }
  function pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      if (myHandoff() && ((p.buttons[0] && p.buttons[0].pressed) || (p.buttons[9] && p.buttons[9].pressed))) { ready(); break; }
      const a = !!(p.buttons[0] && p.buttons[0].pressed); if (a && !padA) act(); padA = a;
      const sel = !!(p.buttons[8] && p.buttons[8].pressed); if (sel && !padSel) toggleFullscreen(); padSel = sel;   // Select / Back / View
      let d = -1;
      if (p.buttons[12] && p.buttons[12].pressed) d = 0; else if (p.buttons[15] && p.buttons[15].pressed) d = 1;
      else if (p.buttons[13] && p.buttons[13].pressed) d = 2; else if (p.buttons[14] && p.buttons[14].pressed) d = 3;
      else { const x = p.axes[0] || 0, y = p.axes[1] || 0; if (Math.hypot(x, y) > 0.55) d = Math.abs(x) > Math.abs(y) ? (x > 0 ? 1 : 3) : (y > 0 ? 2 : 0); }
      if (d >= 0 && d !== lastDir) setDir(d);
      break;
    }
  }

  // ------------------------------------------------------------------ game screen
  function showGame() {
    screen('game'); lastPhase = null; lastCount = -1; sm.pac = null; sm.ghosts = [null, null, null];
    if (!raf) raf = requestAnimationFrame(frame);
  }
  // Effects on the shared screen: points floating over whoever scored, stars when the fruit goes, the catch impact.
  const fx = { pops: [], sparkle: -1, burst: null, dust: [], sparks: [], lastPuff: new Map(), poofs: [] }, FX_POP = 1.3, FX_BURST = 1.1, FX_SPARK = 0.8, FX_DUST = 0.45, FX_DASH = 0.5, FX_POOF = 0.5;   // the poof's puffs live 15 frames; half a second covers it
  // Pac-Man's end as the ghosts see it (see FIDELITY.md): on contact the "Excellent" line starts and he is gone, the rays
  // and the points burst from the spot; at 1 s the circles pull back and he is back on the spot playing the disc's own
  // death animation (two and a half turns, then shrinking to nothing, 118 frames); the picture goes amber and the
  // EXCELLENT box comes at 2 s. The handheld shows its own end until the exchange screen (SPEC.md): Pac-Man stands for
  // 60 frames, then dies and is gone by 144, and the maze stays up.
  const DEATH = { burstAt: 0.4, flatAt: 1.0, animAt: 1.0, pullBack: 1.6, pullTime: 0.5, handEnd: PacMatch.CAUGHT };
  let fxPrev = null;
  function fxDetect(cur) {
    const prev = fxPrev; fxPrev = cur;
    const now = performance.now();
    if (!prev || (cur.phase === 'countdown' && prev.phase !== 'countdown')) {
      fx.pops.length = 0; fx.sparkle = -1; fx.burst = null; fx.dust.length = 0; fx.sparks.length = 0; fx.lastPuff.clear(); fx.poofs.length = 0;
      if (cur.phase === 'countdown') snd.said.clear();
      return;
    }
    const near = (a, b, d) => a && b && Math.hypot(a.x - b.x, a.y - b.y) < d;
    announce(prev, cur);
    if (prev.fruitUp && !cur.fruitUp && cur.phase === 'play') {
      fx.sparkle = now;
      const f = prev.fruit, gi = f ? cur.ghosts.findIndex(g => g.m !== 'e' && near(g, f, 1.2)) : -1;
      const kind = (f && f.k) || 'fruit', pts = kind === 'fruit' ? CFG.fruitPts : kind === 'gold' ? CFG.goldPts : CFG.capsulePts;
      if (gi >= 0) { fx.pops.push({ x: cur.ghosts[gi].x, y: cur.ghosts[gi].y, text: String(pts), t0: now }); if (kind === 'fruit') fire('fruitGhost', { index: S.playerOfGhost(cur, gi) }); }
      else if (f && near(cur.pac, f, 1.2)) { fx.pops.push({ x: cur.pac.x, y: cur.pac.y, text: String(pts), t0: now }); if (kind === 'fruit') fire('fruitPac'); }
      else if (kind === 'fruit') fire('fruitGone');     // nobody took it: its time ran out
    }
    // a ghost's fruit sight ends: its view starts to close back in
    cur.ghosts.forEach((g, i) => { const p = prev.ghosts[i]; if (p && p.s != null && g.s != null && g.s < p.s - 1e-6 && cur.phase === 'play') fire('sightBack', { index: S.playerOfGhost(cur, i) }); });
    // a stand-in woken by a ghost player (it takes that player's colour): a puff of smoke on its row of the panel
    cur.ghosts.forEach((g, i) => { const p = prev.ghosts[i]; if (p && p.c != null && p.c < 0 && g.c != null && g.c >= 0) { fx.poofs.push({ seat: S.playerOfGhost(cur, i), t0: now }); fire('standinWoken'); } });
    if (cur.ev && cur.ev.includes('bigpellet') && cur.pac) fx.pops.push({ x: cur.pac.x, y: cur.pac.y, text: String(CFG.bigPts), t0: now });
    // a dash launch: a burst of green sparks where the dasher left the arrow (whoever just started dashing)
    if (cur.ev && cur.ev.includes('dash')) {
      const who = [cur.pac, ...cur.ghosts].filter((e, i) => e && e.ds && !([prev.pac, ...prev.ghosts][i] || {}).ds);
      for (const e of who) fx.sparks.push({ x: e.x, y: e.y, t0: now });
    }
    // a bonk: whoever just slammed into a wall gets a burst of yellow stars
    if (cur.ev && cur.ev.includes('bonk')) {
      const who = [cur.pac, ...cur.ghosts].filter((e, i) => e && e.bk && !([prev.pac, ...prev.ghosts][i] || {}).bk);
      for (const e of who) fx.sparks.push({ x: e.x, y: e.y, t0: now, star: true });
    }
    cur.ghosts.forEach((g, i) => {
      const p = prev.ghosts[i];
      if (p && p.m === 'f' && g.m === 'e') fx.pops.push({ x: g.x, y: g.y, text: String(Math.max(0, cur.scores[cur.pacPlayer] - prev.scores[cur.pacPlayer])), t0: now });
    });
    if (prev.phase === 'play' && cur.phase === 'roundover' && byCatch(cur)) {
      const p = cur.pac || prev.pac;
      if (p) { fx.burst = { x: p.x, y: p.y, t0: now + DEATH.burstAt * 1000 }; fx.pops.push({ x: p.x, y: p.y, text: String(cur.steal), t0: now + DEATH.burstAt * 1000 }); }
    }
  }
  // The announcer's lines, picked from changes between two snapshots (the same on every client).
  function announce(prev, cur) {
    // "Ready" comes when the start jingle has ended and the circles zoom in, two seconds before "Go" (SPEC.md)
    if (cur.phase === 'countdown' && prev.phase === 'countdown' && cur.left_t <= PacMatch.READY && prev.left_t > PacMatch.READY) fire('ready');
    if (cur.phase !== prev.phase) {
      if (cur.phase === 'play' && prev.phase === 'countdown') fire('go');
      else if (cur.phase === 'roundover' && byCatch(cur)) fire('caught', { index: cur.catcher });
      else if (cur.phase === 'roundover' && cur.why === 'cleared') fire('mazeCleared');
      else if (cur.phase === 'final') { fire('final'); fire('champion', { index: cur.winner >= 0 ? cur.winner : 0 }); }
    }
    if (cur.phase !== 'play') { snd.round = null; stopLoops(byCatch(cur) ? FADE_OUT : 0); return; }
    // The original plays exactly one of these: the eyes siren while any ghost flies home, else the frightened loop
    // while any ghost is frightened, else the siren (read from its round loop, SPEC.md).
    const eyes = cur.ghosts.some(g => g.m === 'e');
    setLoop('eyesLoop', eyes);
    setLoop('frightLoop', !eyes && cur.ghosts.some(g => g.m === 'f'));
    // timed encouragement, counted from the start of each round (so it begins again after a clear or a catch)
    if (!snd.round || cur.tick < snd.round.tick0) snd.round = { tick0: cur.tick, done: new Set() };
    const played = (cur.tick - snd.round.tick0) / 30;
    for (const ev of SoundMap.EVENTS) if (ev.after && played >= ev.after && !snd.round.done.has(ev.id)) { snd.round.done.add(ev.id); fire(ev.id); }
    if (!prev.fruitUp && cur.fruitUp) fire('fruitAppears');
    if (cur.frightLeft > prev.frightLeft + 5) fire(snap && snap.me >= 0 ? 'powerGhost' : 'powerPac');
    if (cur.frightLeft > prev.frightLeft + 5) snd.chain = 0;
    cur.ghosts.forEach((g, i) => { if (prev.ghosts[i] && prev.ghosts[i].m === 'f' && g.m === 'e') fire('eatGhost', { index: snd.chain++ || 0 }); });
    if (cur.left <= 100 && prev.left > 100) fire('hundredLeft');
    if (cur.left <= 50 && prev.left > 50) fire('fiftyLeft');
    if (cur.left <= 25 && prev.left > 25) fire('twentyLeft');
    if (cur.left <= 10 && prev.left > 10) fire('tenLeft');
    const top = Math.max(...cur.scores), toGo = cur.target - top;
    if (toGo <= 500 && !snd.said.has(500)) { snd.said.add(500); snd.said.add(1000); fire('pts500'); }
    else if (toGo <= 1000 && !snd.said.has(1000)) { snd.said.add(1000); fire('pts1000'); }
  }
  // The dust of a dash: a white puff is left every half cell behind each dashing body (smoothed positions, so the
  // puffs sit on the path drawn), each fading out over FX_DUST seconds.
  function dustStep(now) {
    if (!snap || !sm.pac) return;
    const bodies = [['pac', snap.pac, sm.pac], ...sm.ghosts.map((gh, i) => ['g' + i, snap.ghosts[i], gh])];
    for (const [key, s, e] of bodies) {
      if (!s || !e || !s.ds || e.x >= W) continue;
      const last = fx.lastPuff.get(key);
      if (last && Math.hypot(last[0] - e.x, last[1] - e.y) < 0.5) continue;
      fx.lastPuff.set(key, [e.x, e.y]); fx.dust.push({ x: e.x, y: e.y, t0: now });
    }
    fx.dust = fx.dust.filter(d => now - d.t0 < FX_DUST * 1000);
    fx.sparks = fx.sparks.filter(d => now - d.t0 < FX_DASH * 1000);
  }
  function fxViews(now) {
    fx.pops = fx.pops.filter(p => now - p.t0 < FX_POP * 1000);
    return {
      dust: fx.dust.map(d => ({ x: d.x, y: d.y, age: (now - d.t0) / FX_DUST / 1000 })),
      sparks: fx.sparks.map(d => ({ x: d.x, y: d.y, age: (now - d.t0) / FX_DASH / 1000, star: !!d.star })),
      pops: fx.pops.filter(p => now >= p.t0).map(p => ({ x: p.x, y: p.y, text: p.text, age: (now - p.t0) / 1000, life: FX_POP })),   // some start later (the points once Pac-Man is gone)
      burst: fx.burst && now >= fx.burst.t0 && now - fx.burst.t0 < FX_BURST * 1000 ? { x: fx.burst.x, y: fx.burst.y, age: (now - fx.burst.t0) / 1000 } : null
    };
  }
  const isCaught = () => snap && snap.phase === 'roundover' && byCatch(snap);
  const isCleared = () => snap && snap.phase === 'roundover' && byClear(snap);
  let hudKey = '', phaseT0 = 0;
  // The exchange screen after a catch (SPEC.md, "Exchange screen"): who gave and took how many points, when it came up
  // (t0, after the catch and the amber picture), and once the new Pac-Man has pressed Start, when (leaveT0) and where each
  // remaining circle goes on the game screen. A catch that wins the game counts the points across and goes to the results.
  let exch = null;
  const FPS = PacMatch.FPS, TRANSITION = PacMatch.COUNTDOWN - PacMatch.READY;   // the start jingle's part of the countdown
  const CLEAR_TAIL = 28 / FPS;   // a cleared maze's amber picture: black 268 frames after the bonus, the count from 300 (the original's 280 and 313)
  const exchF = now => exch ? (now - exch.t0) / 1000 * FPS : -1;
  const exchReadyAt = () => exch ? exch.t0 + PacMatch.EXCHANGE(exch.steal) * 1000 : Infinity;
  const leaving = now => !!(exch && exch.leaveT0 && snap && snap.phase === 'countdown' && now - exch.leaveT0 < TRANSITION * 1000);
  // Screens drawn from the disc between rounds: the exchange after a catch (through the hand-over, and after Start the
  // circles flying to their places, which only the TV shows) and the final results.
  // Pac-Man's player keeps the handheld through the whole catch (its death, then the still maze), then sees the TV's exchange
  // screen; after a clear they see the TV's screens from the start (the amber picture and their own bonus counted).
  const discScreen = () => (snap && art.screens && ((((snap.phase === 'roundover' && (byCatch(snap) || byClear(snap))) || (snap.phase === 'handoff' && exch)) && !(snap.me < 0 && isCaught() && caughtAge() < DEATH.handEnd)) ||
    snap.phase === 'final' || (snap.me >= 0 && leaving(performance.now())))) ? sharedScreen() : null;
  function onSnap(force) {
    if (!snap) return;
    fxDetect(snap);
    scheduleSiren(); scheduleTune();
    if (snap.phase !== lastPhase || force) {
      if (snap.phase !== lastPhase) {
        phaseT0 = performance.now();
        if (snap.phase === 'roundover' && byCatch(snap)) {
          const after = snap.scores.slice(), before = after.slice();
          before[snap.pacPlayer] += snap.steal; before[snap.catcher] -= snap.steal;
          exch = { t0: phaseT0 + PacMatch.CAUGHT * 1000, before, after, loser: snap.pacPlayer, winner: snap.catcher, pac: snap.pacPlayer, steal: snap.steal, target: snap.target, standin: standins(), final: snap.why === 'won', ticks: -1 };
        } else if (snap.phase === 'roundover' && byClear(snap)) {
          const after = snap.scores.slice(), before = after.slice(); before[snap.pacPlayer] -= snap.bonus;
          exch = { t0: phaseT0 + PacMatch.CAUGHT * 1000, before, after, loser: -1, winner: snap.pacPlayer, pac: snap.pacPlayer, steal: snap.bonus, target: snap.target, standin: standins(), final: false, clear: true, ticks: -1 };
        } else if (snap.phase === 'countdown' && exch && (lastPhase === 'handoff' || (lastPhase === 'roundover' && exch.clear))) {
          // Start was pressed (or, after a cleared maze, the count is over): the remaining circles go to their ghost slots in the coming round
          exch.leaveT0 = phaseT0; exch.slots = {};
          snap.ghosts.forEach((g, i) => { exch.slots[S.playerOfGhost(snap, i)] = i; });
        } else if (snap.phase !== 'handoff' && snap.phase !== 'countdown') exch = null;
        if (snap.phase === 'handoff' && snap.next === you && !art.screens) { tone(660, 0.1, 'square', 0.12); setTimeout(() => tone(990, 0.18, 'square', 0.12), 110); }   // without the disc's screens, a cue that it is your turn
      }
      if (snap.phase === 'countdown' && snap.phase !== lastPhase) {
        lastDir = -1;
        sm.start = snap.ghosts.map(g => g ? { x: g.x, y: g.y } : null); sm.moved = [false, false, false]; sm.yaw = [0, 0, 0].map(() => View3D.YAW[2]);
      }
      lastPhase = snap.phase;
      // as the program does (its stream starter 0x80008AA0): the start jingle at every round's countdown and the clear
      // jingle on a cleared maze, on every stage; then the stage's own stream through the round (none on the Original
      // stage, which has the siren); and a loop of its own on the results screen
      const track = stageMusic();
      if (track === 'none' && snap.phase !== 'final') stopMusic();
      else if (snap.phase === 'countdown') playMusic(START_JINGLE, false);
      else if (snap.phase === 'roundover' && snap.why === 'cleared') playMusic(CLEAR_JINGLE, false);
      else if (snap.phase === 'play') { if (track !== 'original') playMusic(track, true); }   // on the Original stage the jingle plays out
      else if (snap.phase === 'final') playMusic(RESULTS_TUNE, true);
      else stopMusic();
    }
    // the siren runs while the round is on and no ghost is frightened or flying home (a catch fades it out); the exchange
    // screen's tune runs from when the new Pac-Man may press Start until they do
    setSiren(onOriginalStage() && snap.phase === 'play' && !snap.ghosts.some(g => g && (g.m === 'e' || g.m === 'f')), byCatch(snap) ? FADE_OUT : 0);
    setTune(exchTune());
    scheduleSiren(); scheduleTune();
    // no beeps on the countdown: the original has the start jingle, then Ready and Go
    renderHud(); renderBanner();
  }
  const fmt = n => n.toLocaleString('en-US');
  function renderHud() {
    const handoff = snap.phase === 'handoff', pacSeat = handoff ? snap.next : snap.pacPlayer;
    const key = JSON.stringify([snap.scores, pacSeat, handoff, names, snap.target, snap.left, snap.round, snap.phase]);
    if (key === hudKey) return; hudKey = key;
    $('hud').innerHTML = [0, 1, 2, 3].map(i => {
      const pac = i === pacSeat;
      return `<div class="pl ${i === you ? 'me' : ''} ${pac ? 'pacrole' : ''}"><div class="n"><span class="dot" style="background:${SEAT_COLORS[i]};border-radius:${pac ? '50% 50% 50% 50%' : '50% 50% 3px 3px'}"></span><span class="nm">${esc(names[i])}</span>${pac ? ` <span class="note">${handoff ? 'Pac-Man next' : 'Pac-Man'}</span>` : ''}</div><div class="s">${fmt(snap.scores[i])}</div></div>`;
    }).join('');
    const pacMe = handoff ? snap.next === you : snap.me < 0;
    $('roleTxt').innerHTML = `<span class="who">${handoff ? (pacMe ? 'You are Pac-Man next' : 'You are a ghost next round') : pacMe ? 'You are Pac-Man' : 'You are a ghost'}</span><span class="goal">first to ${fmt(snap.target)} wins</span>`;
    $('timeTxt').textContent = `${snap.left} pellets left`;
  }
  function renderBanner() {
    const b = $('banner'); let html = '';
    const pacMe = snap.me < 0, pn = names[snap.pacPlayer];
    const onDisc = !!discScreen();
    if (snap.phase === 'handoff' && onDisc) html = '';   // the TV's own message asks the new Pac-Man to press Start
    else if (snap.phase === 'handoff') {
      const secs = Math.ceil(snap.left_t), nx = names[snap.next];
      html = myHandoff()
        ? (exchangeDone() ? `<div class="handoff"><div class="big">You are Pac-Man next</div><div class="sm">Press any key or tap when ready · starts in ${secs} s</div><button class="primary" id="readyBtn">Ready</button></div>` : '')
        : `<div class="handoff"><div class="big">${esc(nx)} is Pac-Man next</div><div class="sm">Waiting for ${esc(nx)} to get ready · ${secs} s</div></div>`;
    } else if (onDisc && snap.phase === 'roundover') html = '';
    else if (onDisc && snap.phase === 'final') {
      const canAgain = mode === 'offline' || (room && room.host === you);
      html = `<div class="row" style="justify-content:center;flex:none;margin-top:auto">${canAgain ? '<button class="primary" id="again">Play again</button>' : '<span class="sm">Waiting for the host…</span>'}<button id="quit">Back to menu</button></div>`;
    } else if (snap.phase === 'countdown' && (onDisc || (art.screens && onDiscMaze))) html = '';   // the disc's screens: the start jingle, Ready and Go say it all
    else if (snap.phase === 'countdown') {
      html = `<div class="big">${Math.min(3, Math.max(1, Math.ceil(snap.left_t)))}</div><div class="sm">${pacMe ? `You are Pac-Man with ${fmt(snap.scores[snap.pacPlayer])} points. Eat pellets. If a ghost catches you it steals 1,600.` : `${esc(pn)} is Pac-Man. Catch Pac-Man to steal 1,600 points and become Pac-Man yourself.`}</div>`;
    } else if (snap.phase === 'roundover' && byCatch(snap) && pacMe && caughtAge() < DEATH.handEnd && pacScreenCanvas()) html = '';   // the handheld plays Pac-Man's end first
    else if (snap.phase === 'roundover') {
      if (snap.why === 'caught') html = `<div class="big">${esc(names[snap.catcher])} caught Pac-Man</div><div class="sm">${esc(names[snap.catcher])} takes ${fmt(snap.steal)} points from ${esc(pn)} and is Pac-Man next round.</div>`;
      else if (snap.why === 'cleared') html = `<div class="big">Maze cleared</div><div class="sm">${esc(pn)} keeps ${fmt(snap.scores[snap.pacPlayer])} points.</div>`;
      else html = `<div class="big">${esc(names[snap.winner])} reaches ${fmt(snap.target)}</div>`;
    } else if (snap.phase === 'final') {
      const order = [0, 1, 2, 3].sort((a, b) => snap.scores[b] - snap.scores[a]);
      const canAgain = mode === 'offline' || (room && room.host === you);
      html = `<div class="big">${esc(names[snap.winner >= 0 ? snap.winner : order[0]])} wins</div><div class="sm">${order.map((i, k) => `${k + 1}. ${esc(names[i])} ${fmt(snap.scores[i])}`).join('<br>')}</div>` +
        `<div class="row" style="justify-content:center;flex:none">${canAgain ? '<button class="primary" id="again">Play again</button>' : '<span class="sm">Waiting for the host…</span>'}<button id="quit">Back to menu</button></div>`;
    }
    if (b.dataset.h !== html) {
      b.dataset.h = html; b.innerHTML = html; b.style.background = html && !onDisc ? 'rgba(5,6,15,0.62)' : 'transparent';
      const a = $('again'); if (a) a.onclick = () => { if (mode === 'online') send({ t: 'start' }); else startOffline(); };
      const q = $('quit'); if (q) q.onclick = () => toMenu();
      const r = $('readyBtn'); if (r) r.onclick = () => ready();
    }
  }

  // ------------------------------------------------------------------ rendering
  let cell = 0, mazeCv = null, fogCv = null, dpr = 1;
  /** The room the stage has for a picture: its box less its padding (a phone held sideways pads it to keep the
   *  touch controls' columns clear of the board). */
  function stageSize() {
    const st = $('stage'), cs = getComputedStyle(st);
    return { w: st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), h: st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) };
  }
  function layout() {
    const st = stageSize(), aw = st.w, ah = st.h;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const cd = Math.max(8 * dpr, Math.floor(Math.min(aw * dpr / W, ah * dpr / H)));   // a cell in whole device pixels, so a dense screen loses less to rounding
    const c = cd / dpr;
    if (c === cell && cv.width === W * cd) return;
    cell = c; cv.width = W * cd; cv.height = H * cd; cv.style.width = W * c + 'px'; cv.style.height = H * c + 'px';
    mazeCv = document.createElement('canvas'); mazeCv.width = cv.width; mazeCv.height = cv.height; drawMaze(mazeCv.getContext('2d'), cd);
    fogCv = document.createElement('canvas'); fogCv.width = cv.width; fogCv.height = cv.height;
  }
  function wall(x, y) { return y >= 0 && y < H && x >= 0 && x < W && (S.ROWS[y][x] === '#' || S.ROWS[y][x] === '='); }
  function drawMaze(c, u) {
    c.fillStyle = '#05061a'; c.fillRect(0, 0, W * u, H * u);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (wall(x, y)) { c.fillStyle = '#10186b'; c.fillRect(x * u, y * u, u, u); }
    c.strokeStyle = '#4d6bff'; c.lineWidth = Math.max(2, u * 0.12); c.lineCap = 'round';
    c.beginPath();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!wall(x, y)) continue;
      const e = u * 0.06, x0 = x * u, y0 = y * u;
      if (y === 0 || !wall(x, y - 1)) { c.moveTo(x0, y0 + e); c.lineTo(x0 + u, y0 + e); }
      if (y === H - 1 || !wall(x, y + 1)) { c.moveTo(x0, y0 + u - e); c.lineTo(x0 + u, y0 + u - e); }
      if (!wall(x - 1, y) && x > 0) { c.moveTo(x0 + e, y0); c.lineTo(x0 + e, y0 + u); }
      if (!wall(x + 1, y) && x < W - 1) { c.moveTo(x0 + u - e, y0); c.lineTo(x0 + u - e, y0 + u); }
      if (x === 0) { c.moveTo(x0 + e, y0); c.lineTo(x0 + e, y0 + u); }
      if (x === W - 1) { c.moveTo(x0 + u - e, y0); c.lineTo(x0 + u - e, y0 + u); }
    }
    c.stroke();
    c.strokeStyle = '#ff8fd0'; c.lineWidth = Math.max(2, u * 0.14); c.beginPath();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (S.ROWS[y][x] === 'D') { c.moveTo(x * u, (y + 0.5) * u); c.lineTo((x + 1) * u, (y + 0.5) * u); }
    c.stroke();
  }
  function approach(o, t, dt) {
    if (!t) return null;
    if (!o || Math.abs(o.x - t.x) > W / 2 || Math.hypot(o.x - t.x, o.y - t.y) > 2.5) return { x: t.x, y: t.y, d: t.d, m: t.m };
    const k = 1 - Math.exp(-dt * 28); o.x += (t.x - o.x) * k; o.y += (t.y - o.y) * k; o.d = t.d; o.m = t.m; return o;
  }
  function drawPac(p, u, now, mine) {
    const x = p.x * u, y = p.y * u, r = u * 0.46;
    if (mine) { g.strokeStyle = '#35e0ff'; g.lineWidth = u * 0.1; g.beginPath(); g.arc(x, y, r + u * 0.16, 0, 7); g.stroke(); }
    if (art.pac.length) {
      const cyc = art.pac.length * 2 - 2 || 1, i = Math.floor(now / 90) % cyc;
      const f = art.pac[i < art.pac.length ? i : cyc - i];
      g.save(); g.translate(x, y);
      const a = sm.pacAng === null ? [-Math.PI / 2, 0, Math.PI / 2, Math.PI][p.d] : sm.pacAng;
      if (Math.cos(a) < -0.01) { g.scale(-1, 1); g.rotate(Math.PI - a); } else g.rotate(a);   // turned past vertical: mirror, so he stays the right way up
      g.drawImage(f, -r * 1.15, -r * 1.15, r * 2.3, r * 2.3); g.restore(); return;
    }
    const open = (Math.sin(now / 70) + 1) / 2 * 0.65 + 0.05, a = sm.pacAng === null ? [-Math.PI / 2, 0, Math.PI / 2, Math.PI][p.d] : sm.pacAng;
    g.fillStyle = '#ffd400'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, a + open, a + Math.PI * 2 - open); g.closePath(); g.fill();
  }
  // Pac-Man's trail on the flat board: a ribbon in his player's colour that fades towards the tail.
  function drawTrail(u) {
    const tr = snap.trail; if (!tr || !tr.length) return;
    const pts = []; let last = sm.pac ? [sm.pac.x, sm.pac.y] : null;
    if (last) pts.push([last[0], last[1], 0]);
    for (let i = tr.length - 1; i >= 0; i--) { const [x, y, age] = tr[i]; if (last && Math.abs(x - last[0]) > W / 2) break; pts.push([x, y, age]); last = [x, y]; }
    const col = SEAT_COLORS[snap.pacPlayer];
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = u * 0.78;
    for (let i = 1; i < pts.length; i++) {
      g.globalAlpha = 0.85 * Math.min(1, Math.max(0, 1 - pts[i][2] / CFG.trailTime) / 0.4); g.strokeStyle = col;
      g.beginPath(); g.moveTo(pts[i - 1][0] * u, pts[i - 1][1] * u); g.lineTo(pts[i][0] * u, pts[i][1] * u); g.stroke();
    }
    g.globalAlpha = 1;
  }
  // Arrangement levels on the flat board: pads, capsules, the lift of a flight, dizzy stars
  function drawPads(pads, u, now) {
    for (const p of pads) {
      const x = (p.x + 0.5) * u, y = (p.y + 0.5) * u;
      if (p.kind === 'dash') {
        const dx = [0, 1, 0, -1][p.dir], dy = [-1, 0, 1, 0][p.dir], k = 0.7 + 0.3 * Math.sin(now / 160);
        g.strokeStyle = `rgba(255,140,30,${k})`; g.lineWidth = u * 0.22; g.lineCap = 'round'; g.beginPath();
        g.moveTo(x - dx * u * 0.36, y - dy * u * 0.36); g.lineTo(x + dx * u * 0.36, y + dy * u * 0.36);
        g.moveTo(x + dx * u * 0.36 - (dx + dy) * u * 0.28, y + dy * u * 0.36 - (dy - dx) * u * 0.28); g.lineTo(x + dx * u * 0.36, y + dy * u * 0.36); g.lineTo(x + dx * u * 0.36 - (dx - dy) * u * 0.28, y + dy * u * 0.36 - (dy + dx) * u * 0.28);
        g.stroke();
      } else {
        g.strokeStyle = ['#ff5050', '#4fd8ff', '#9cff50', '#ffd040'][p.colour || 0]; g.lineWidth = u * 0.12; g.beginPath(); g.arc(x, y, u * 0.34, 0, 7); g.stroke();
        g.beginPath(); g.moveTo(x, y + u * 0.22); g.lineTo(x, y - u * 0.22); g.moveTo(x - u * 0.14, y - u * 0.08); g.lineTo(x, y - u * 0.22); g.lineTo(x + u * 0.14, y - u * 0.08); g.stroke();
      }
    }
  }
  function drawCapsule(f, u, now) {
    const col = { red: '#ff2828', cyan: '#3ce6ff', pink: '#ff6ec8', orange: '#ff961e', gold: '#ffd728' }[f.k] || '#ffd728';
    const x = f.x * u, y = f.y * u + Math.sin(now / 250) * u * 0.05, w = u * 0.22, h = u * 0.5;
    g.save(); g.translate(x, y); g.rotate(-0.5);
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h / 2, w / 2); g.fill();
    g.fillStyle = col; g.beginPath(); g.roundRect(-w / 2, 0, w, h / 2, w / 2); g.fill();
    g.restore();
  }
  const flight = (e, u, key, now) => {
    if (!e) return;
    const sq = squashOf(key, e, now), k = e.a ? Math.sin(Math.PI * e.a[4]) : 0;
    if (!sq && !k && !e.ds) return;
    g.translate(0, -k * u * 0.8); g.translate(e.x * u, e.y * u); g.scale((1 + 0.3 * k) * (sq ? sq[0] : 1), (1 + 0.3 * k) * (sq ? sq[1] : 1));
    if (e.ds >= 2) g.rotate(now / 40);              // a dasher spins while the dash is strong
    g.translate(-e.x * u, -e.y * u);
  };
  function drawDust(efx, u) {
    for (const d of efx.dust) { g.fillStyle = `rgba(255,255,255,${0.7 * (1 - d.age)})`; g.beginPath(); g.arc(d.x * u, d.y * u, u * (0.12 + 0.25 * d.age), 0, 7); g.fill(); }
    for (const sp of efx.sparks) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4 + 0.4, r = u * (0.2 + 0.9 * sp.age), x = sp.x * u + Math.cos(a) * r, y = sp.y * u + Math.sin(a) * r;
      g.fillStyle = sp.star ? `rgba(255,235,80,${1 - sp.age})` : `rgba(90,255,120,${1 - sp.age})`; g.beginPath();
      if (sp.star) { for (let i = 0; i < 8; i++) { const rr = i % 2 ? u * 0.05 : u * 0.12 * (1 - sp.age) + 1, b = i / 8 * 2 * Math.PI; g.lineTo(x + Math.cos(b) * rr, y + Math.sin(b) * rr); } g.closePath(); }
      else g.arc(x, y, u * 0.07 * (1 - sp.age) + 1, 0, 7);
      g.fill();
    }
  }
  function drawStars(gh, u, now) {
    g.fillStyle = '#ffeb50';
    for (let k = 0; k < 3; k++) { const a = now / 200 + k * 2.1, x = gh.x * u + Math.cos(a) * u * 0.5, y = gh.y * u - u * 0.45 + Math.sin(a) * u * 0.12; g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? u * 0.05 : u * 0.11, b = i / 10 * 2 * Math.PI; g.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r); } g.closePath(); g.fill(); }
  }
  function drawFruit(f, u, now) {
    const x = f.x * u, y = f.y * u + Math.sin(now / 250) * u * 0.05, r = u * 0.2;
    g.strokeStyle = '#3fbf3f'; g.lineWidth = u * 0.08; g.beginPath(); g.moveTo(x - r * 0.9, y + r * 0.2); g.quadraticCurveTo(x - r * 0.4, y - r * 2.2, x + r * 1.1, y - r * 2.4); g.moveTo(x + r * 0.9, y + r * 0.2); g.quadraticCurveTo(x + r * 0.7, y - r * 1.6, x + r * 1.1, y - r * 2.4); g.stroke();
    g.fillStyle = '#e5231b'; for (const dx of [-0.9, 0.9]) { g.beginPath(); g.arc(x + dx * r, y + r * 0.6, r * 1.1, 0, 7); g.fill(); g.fillStyle = '#ff8a80'; g.beginPath(); g.arc(x + dx * r - r * 0.3, y + r * 0.2, r * 0.3, 0, 7); g.fill(); g.fillStyle = '#e5231b'; }
  }
  function drawGhost(gh, color, u, now, mine) {
    const x = gh.x * u, y = gh.y * u, r = u * 0.46;
    if (mine) { g.strokeStyle = '#ffffff'; g.lineWidth = u * 0.08; g.beginPath(); g.arc(x, y, r + u * 0.16, 0, 7); g.stroke(); }
    const eyes = () => {
      const ox = [0, 1, 0, -1][gh.d] * r * 0.18, oy = [-1, 0, 1, 0][gh.d] * r * 0.18;
      for (const s of [-1, 1]) { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(x + s * r * 0.38, y - r * 0.2, r * 0.26, r * 0.32, 0, 0, 7); g.fill(); g.fillStyle = '#1a2cff'; g.beginPath(); g.arc(x + s * r * 0.38 + ox, y - r * 0.2 + oy, r * 0.13, 0, 7); g.fill(); }
    };
    if (gh.m === 'e') { eyes(); return; }
    const fright = gh.m === 'f', flash = fright && snap.frightLeft < CFG.frightFlash && Math.floor(now / 134) % 2;
    g.fillStyle = fright ? (flash ? '#ffffff' : '#2a3cff') : color;
    g.beginPath(); g.arc(x, y - r * 0.1, r, Math.PI, 0); g.lineTo(x + r, y + r * 0.9);
    const n = 3, w = (2 * r) / n, ph = Math.floor(now / 140) % 2;
    for (let i = 0; i < n; i++) { const x1 = x + r - i * w; g.quadraticCurveTo(x1 - w * 0.25, y + r * (ph ? 0.5 : 0.95), x1 - w / 2, y + r * 0.9); g.quadraticCurveTo(x1 - w * 0.75, y + r * (ph ? 0.95 : 0.5), x1 - w, y + r * 0.9); }
    g.closePath(); g.fill();
    if (fright) { g.fillStyle = flash ? '#ff3b30' : '#ffd0c0'; for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * r * 0.35, y - r * 0.2, r * 0.13, 0, 7); g.fill(); } }
    else eyes();
  }
  let raf = 0, lastT = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if ($('game').classList.contains('hidden')) return;
    if (mode === 'offline' && offline) offlineFrame(now);
    pollPad();
    if (!snap) return;
    { const h = $('hop'), pw = myPower(), on = !!pw; if (h.classList.contains('hidden') === on) h.classList.toggle('hidden', !on);
      if (on) { const g = snap.ghosts[snap.me]; h.textContent = pw === 'hop' ? 'HOP ' + Math.ceil(g.hp) + 's' : 'DASH ' + Math.ceil(g.dp) + 's'; h.classList.toggle('cool', pw === 'dash' && g.dc > 0); } }
    sm.pac = approach(sm.pac, snap.respawning ? null : snap.pac, dt);
    // Pac-Man turns round smoothly instead of snapping to his new heading
    if (sm.pac) {
      const want = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][sm.pac.d];
      if (sm.pacAng === null) sm.pacAng = want;
      sm.pacAng += Math.atan2(Math.sin(want - sm.pacAng), Math.cos(want - sm.pacAng)) * Math.min(1, dt * 16);
    } else sm.pacAng = null;
    snap.ghosts.forEach((gh, i) => { sm.ghosts[i] = approach(sm.ghosts[i], gh, dt); });
    if (S.maze.arrange) dustStep(now);
    // Ghost players with the disc get the original shared screen; Pac-Man keeps the full maze.
    // Everyone sees the exchange and results screens.
    // the next Pac-Man, while the game waits for them, gets Pac-Man's own screen with its "Press START!" sign
    const waiting = myHandoff() && now >= handheldAt() && art.handheld && (curDisc || curArr) && pacScreenCanvas();
    const between = waiting ? null : discScreen(), scr = between || (!waiting && snap.me >= 0 ? sharedScreen() : null);
    const hh = waiting || (!scr && snap.me < 0 ? pacScreenCanvas() : null);
    if (onHandheld !== !!hh) { onHandheld = !!hh; if (onHandheld) { stopMusic(); setSiren(false); setTune(false); stopLoops(); } }
    cv.style.display = scr || hh ? 'none' : '';
    { const wide = !!(scr || hh), g = $('game'); if (g.classList.contains('wide') !== wide) g.classList.toggle('wide', wide); }   // a picture wider than tall: a phone held upright shows the turn hint
    if (pacScreen) pacScreen.canvas.style.display = hh ? '' : 'none';
    if (screenView) screenView.canvas.style.display = scr ? '' : 'none';
    exchangeTicks(now);
    if (between) { drawBetween(between, now, dt); return; }
    if (scr) { drawShared(scr, now, dt); return; }
    if (hh) { try { drawPacScreen(hh, now); } catch (e) { console.warn('Pac-Man screen', e); pacScreen.canvas.remove(); pacScreen = false; } return; }
    layout(); const u = cell * dpr;
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(mazeCv, 0, 0);
    const pel = snap.pellets;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = pel[y * W + x]; if (!v) continue;
      g.fillStyle = '#ffd9b0'; g.beginPath();
      g.arc((x + 0.5) * u, (y + 0.5) * u, v === 2 ? u * (0.2 + 0.05 * Math.sin(now / 120)) : u * 0.09, 0, 7); g.fill();
    }
    if (arrPads()) drawPads(arrPads(), u, now);
    for (const i of snap.big || []) { g.fillStyle = '#ff9ab0'; g.beginPath(); g.arc(((i % W) + 0.5) * u, (Math.floor(i / W) + 0.5) * u, u * 0.18, 0, 7); g.fill(); }
    if (snap.fruit && snap.fruit.k && snap.fruit.k !== 'fruit') drawCapsule(snap.fruit, u, now); else if (snap.fruit) drawFruit(snap.fruit, u, now);
    for (const c of snap.clones || []) { g.globalAlpha = 0.5; if (c.of < 0) drawPac(c, u, now, false); else drawGhost(c, c.c >= 0 ? SEAT_COLORS[c.c] : GREY, u, now, false); g.globalAlpha = 1; }
    sm.ghosts.forEach((gh, i) => { const sg = snap.ghosts[i]; if (gh && sg && sg.m !== 'r') { g.save(); flight(sg, u, 'g' + i, now); drawGhost(gh, gcss(i), u, now, snap.me === i); g.restore(); if (sg.st > 0 || sg.bk > 0) drawStars(gh, u, now); } });
    drawTrail(u);
    if (arrPads()) drawDust(fxViews(now), u);
    if (sm.pac) { g.save(); flight(snap.pac, u, 'pac', now); drawPac(sm.pac, u, now, snap.me < 0); g.restore(); if (snap.pac.bk > 0) drawStars(sm.pac, u, now); }
    // Ghost players see a circular window around themselves, a minimap of the ghosts, and the pellet count.
    if (snap.me >= 0 && sm.ghosts[snap.me]) {
      const f = fogCv.getContext('2d'), me = sm.ghosts[snap.me], col = SEAT_COLORS[you];
      f.globalCompositeOperation = 'source-over'; f.clearRect(0, 0, fogCv.width, fogCv.height);
      f.fillStyle = 'rgba(1,2,8,0.965)'; f.fillRect(0, 0, fogCv.width, fogCv.height);
      f.globalCompositeOperation = 'destination-out';
      const R = sightNow(snap.me, snap.sight || CFG.ghostSight, now) * u;
      // the ghost players share one screen, so every ghost's circle is open
      f.fillStyle = '#000';
      sm.ghosts.forEach((gh, i) => { const sg = snap.ghosts[i]; if (gh && sg && sg.m !== 'r') { f.beginPath(); f.arc(gh.x * u, gh.y * u, sightNow(i, sg.s || CFG.ghostSight, now) * u, 0, 7); f.fill(); } });
      g.drawImage(fogCv, 0, 0);
      const v3 = ghostView3D();
      if (v3) draw3D(v3, me, R, now, dt);
      g.strokeStyle = col; g.lineWidth = Math.max(3, u * 0.16); g.beginPath(); g.arc(me.x * u, me.y * u, R, 0, 7); g.stroke();
      if (!v3) drawGhost(me, col, u, now, true);
      drawMinimap(u);
    }
  }
  // The ghost's circle drawn in 3D from the disc's models, camera following the ghost.
  function draw3D(v3, me, R, now, dt) {
    const ghosts = [];
    sm.ghosts.forEach((gh, i) => {
      const s = snap.ghosts[i]; if (!gh || !s || s.m === 'r') return;
      const target = ghostYaw(i, gh);
      let dy = target - sm.yaw[i]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      sm.yaw[i] += dy * Math.min(1, dt * 14);
      ghosts.push({ x: gh.x, y: gh.y, m: gh.m, yaw: sm.yaw[i], seat: S.playerOfGhost(snap, i), c: gcolor(i), a: s.a, st: s.st, ds: s.ds, bk: s.bk, sq: squashOf('g' + i, s, now) });
    });
    const flash = snap.frightLeft < CFG.frightFlash && Math.floor(now / 134) % 2 === 1;
    let img;
    try {
      img = v3.render({ trail: snap.trail, trailTime: CFG.trailTime, trailColor: rgbOf(SEAT_COLORS[snap.pacPlayer]), dim: snap.frightLeft > 0 ? 1 : 0, stage: curStage, size: 2 * R, me, zoom: R / u3() / CFG.ghostSight, ghosts, pac: pacView(), pellets: snap.pellets, W, H, fruit: snap.fruit, flash, time: now / 1000, burst: fxViews(now).burst, dust: fxViews(now).dust, sparks: fxViews(now).sparks, pads: arrPads(), clones: snap.clones, big: snap.big });
    } catch (e) { console.warn('3D view', e); view3 = false; return; }
    g.save(); g.beginPath(); g.arc(me.x * u3(), me.y * u3(), R, 0, 7); g.clip();
    g.drawImage(img, me.x * u3() - R, me.y * u3() - R, 2 * R, 2 * R);
    g.restore();
  }
  const u3 = () => cell * dpr;
  const caughtAge = () => isCaught() ? (performance.now() - phaseT0) / 1000 : -1;
  const pacView = () => sm.pac && Object.assign({}, sm.pac, { yaw: Math.PI / 2 - (sm.pacAng === null ? 0 : sm.pacAng), dying: caughtAge(), death: DEATH, a: snap.pac && snap.pac.a, ds: snap.pac && snap.pac.ds, bk: snap.pac && snap.pac.bk, sq: squashOf('pac', snap.pac, performance.now()) });
  // the level's pads, less the dash arrows already used up this round (a snapshot lists them by index)
  const arrPads = () => {
    const pads = S.maze.arrange && S.maze.arrange.pads; if (!pads) return null;
    const off = snap && snap.padsOff;
    return off && off.length ? pads.filter((_, k) => !off.includes(k)) : pads;
  };
  // Squash and stretch for a flight (Arrangement levels): a squat on take-off, a stretch on the way up and down, a squat on
  // landing that eases back. [wide, tall] scale factors from the flight's progress; landings are remembered per body.
  const SQ = [[0, 1.3, 0.7], [0.15, 0.8, 1.35], [0.5, 0.9, 1.15], [0.85, 0.8, 1.3], [1, 1.3, 0.7]], SQ_LAND = 0.18;
  const landed = new Map();
  // A bonk (a dash into a wall): flattened against the wall for the first BONK_FLAT seconds, then a round ball easing back.
  const BONK_FLAT = 0.13;
  function squashOf(key, e, now) {
    if (e && e.bk > 0) {
      const since = CFG.bonkTime - e.bk, along = e.d === 1 || e.d === 3;
      if (since < BONK_FLAT) return along ? [0.6, 1.35] : [1.35, 0.6];
      const u = Math.min(1, (since - BONK_FLAT) / (CFG.bonkTime - BONK_FLAT)); return [1.15 - 0.15 * u, 1.15 - 0.15 * u];
    }
    const was = landed.get(key);
    if (e && e.a) { landed.set(key, { air: true, t: 0 }); const k = e.a[4]; let i = 1; while (i < SQ.length - 1 && SQ[i][0] < k) i++; const a = SQ[i - 1], b = SQ[i], u = (k - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
    if (was && was.air) { landed.set(key, { air: false, t: now }); return [1.3, 0.7]; }
    if (was && now - was.t < SQ_LAND * 1000) { const u = (now - was.t) / (SQ_LAND * 1000); return [1.3 - 0.3 * u, 0.7 + 0.3 * u]; }
    return null;
  }
  // the ghosts' circles pull back once Pac-Man reappears lying flat (like the fruit zoom, eased over half a second)
  const pullBack = () => { const a = caughtAge(); return a < DEATH.flatAt ? 1 : 1 + (DEATH.pullBack - 1) * Math.min(1, (a - DEATH.flatAt) / DEATH.pullTime); };
  function fitScreen(scr) {
    const st = stageSize(), cw = Math.max(200, Math.min(st.w, st.h * 4 / 3));
    scr.canvas.style.width = cw + 'px'; scr.canvas.style.height = cw * 3 / 4 + 'px';
    return cw * Math.min(2, window.devicePixelRatio || 1);
  }
  // The new Pac-Man's view turns to the handheld's next-round maze with "Press START!" when the TV's handheld icon reaches
  // the winner (as the original's handheld does).
  const exchSt = () => ({ before: exch.before, after: exch.after, loser: exch.loser, winner: exch.winner, pacPlayer: exch.pac, standin: exch.standin });
  const handheldAt = () => exch && screenView && !exch.final ? exch.t0 + screenView.exchangeMoments(exchSt()).icon / FPS * 1000 : exchReadyAt();
  // the count on the exchange screen: a tick every 8th frame while the points move (silent in the original; see the sound map)
  function exchangeTicks(now) {
    if (!exch || exch.leaveT0) return;
    const f = exchF(now) - 60;
    if (f < 0 || f >= Math.ceil(exch.steal / 10)) return;
    const k = Math.floor(f / 8);
    if (k !== exch.ticks) { exch.ticks = k; fire('exchangeTick'); }
  }
  function drawBetween(scr, now, dt) {
    const w = fitScreen(scr), t = (now - phaseT0) / 1000;
    if (isCaught() && t < PacMatch.CAUGHT) { drawShared(scr, now, dt, { t, total: PacMatch.CAUGHT, seat: snap.catcher }); return; }
    // a cleared maze's picture runs on into the exchange screen's first frames, going to black (SPEC.md, "Maze cleared")
    if (isCleared() && t < PacMatch.CAUGHT + CLEAR_TAIL) { drawShared(scr, now, dt, { t, total: PacMatch.CAUGHT + CLEAR_TAIL, seat: snap.pacPlayer, clear: true }); return; }
    try {
      if (snap.phase === 'final') {
        const order = [0, 1, 2, 3].sort((a, b) => snap.scores[b] - snap.scores[a]);
        scr.results({ time: t, scores: snap.scores, winner: snap.winner >= 0 ? snap.winner : order[0], pacPlayer: snap.pacPlayer, standin: standins() }, w);
      } else if (exch) {
        const leave = exch.leaveT0 ? (now - exch.leaveT0) / 1000 * FPS : undefined;
        scr.exchange({ f: exchF(now), leave, target: exch.target, before: exch.before, after: exch.after, loser: exch.loser, winner: exch.winner, pacPlayer: exch.pac,
          standin: exch.standin, final: exch.final, slots: exch.slots, effects: scr.effects || null }, w);
      }
    } catch (e) { console.warn('shared screen', e); screenView.canvas.remove(); screenView = false; }
  }
  // The shared screen: every ghost's circle (one per ghost slot: a player keeps theirs from round to round), panels, radar and counters.
  function drawShared(scr, now, dt, caught) {
    const cw = fitScreen(scr);
    const ghosts = [];
    sm.ghosts.forEach((gh, i) => {
      const s = snap.ghosts[i]; if (!gh || !s) return;
      let dy = ghostYaw(i, gh) - sm.yaw[i]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      sm.yaw[i] += dy * Math.min(1, dt * 14);
      ghosts.push({ i, seat: S.playerOfGhost(snap, i), c: gcolor(i), x: gh.x, y: gh.y, m: gh.m, yaw: sm.yaw[i], s: sightNow(i, s.s || CFG.ghostSight, now), hidden: s.m === 'r', a: s.a, st: s.st, ds: s.ds, bk: s.bk, sq: squashOf('g' + i, s, now) });
    });
    const flash = snap.frightLeft < CFG.frightFlash && Math.floor(now / 134) % 2 === 1;
    const shown = ghosts.filter(g => !g.hidden);
    const efx = fxViews(now);
    const views = ghosts.map(g => ({ trail: snap.trail, trailTime: CFG.trailTime, trailColor: rgbOf(SEAT_COLORS[snap.pacPlayer]), dim: snap.frightLeft > 0 ? 1 : 0, stage: curStage, me: g, zoom: g.s / CFG.ghostSight * pullBack(), ghosts: shown, pac: pacView(), pellets: snap.pellets, W, H, fruit: snap.fruit, flash, pops: efx.pops, burst: efx.burst, dust: efx.dust, sparks: efx.sparks, pads: arrPads(), clones: snap.clones, big: snap.big }));
    try {
      for (let k = fx.poofs.length - 1; k >= 0; k--) if (now - fx.poofs[k].t0 > FX_POOF * 1000) fx.poofs.splice(k, 1);
      scr.render({ sparkle: fx.sparkle >= 0 ? (now - fx.sparkle) / 1000 : undefined, caught, poofs: fx.poofs.map(p => ({ seat: p.seat, f: (now - p.t0) * 0.05994 })), time: now / 1000, target: snap.target, left: snap.left, scores: snap.scores, pacPlayer: snap.pacPlayer, standin: standins(), fruitUp: snap.fruitUp, fruitKind: snap.fruit && snap.fruit.k, ghosts, views, W, H }, cw);
    } catch (e) { console.warn('shared screen', e); screenView.canvas.remove(); screenView = false; cv.style.display = ''; }
  }
  function drawMinimap(u) {
    const w = 5.6 * u, h = 5.2 * u, x0 = W * u - w - 0.5 * u, y0 = H * u - h - 0.5 * u;
    g.fillStyle = 'rgba(255,190,0,0.95)'; g.fillRect(x0 - 0.15 * u, y0 - 1.65 * u, w + 0.3 * u, h + 1.8 * u);
    g.fillStyle = '#0a1a8a'; g.fillRect(x0, y0, w, h);
    g.fillStyle = '#ffd400'; g.font = `bold ${Math.round(u * 1.0)}px ui-monospace, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(snap.left), x0 + w / 2, y0 - 0.82 * u);
    snap.ghosts.forEach((gh, i) => {
      if (!gh) return;
      g.fillStyle = gcss(i);
      g.fillRect(x0 + (Math.min(gh.x, W - 0.5) / W) * w - 0.28 * u, y0 + (gh.y / H) * h - 0.28 * u, 0.56 * u, 0.56 * u);
    });
    g.textAlign = 'start'; g.textBaseline = 'alphabetic';
  }

  // ------------------------------------------------------------------ boot
  $('name').value = store.get('pacvs.name') || ''; if (store.get('pacvs.fillCpu') === '0') $('fillCpu').checked = false;
  try { const o = JSON.parse(store.get('pacvs.solo') || 'null'); if (o) { $('soloRole').value = o.start; $('soloLevel').value = String(o.level); $('target').value = String(o.target); if (o.kinds) [1, 2, 3].forEach(i => { if (o.kinds[i] === 'cpu' || o.kinds[i] === 'standin') $('kind' + i).value = o.kinds[i]; }); else if (o.fill === 'cpu') [1, 2, 3].forEach(i => { $('kind' + i).value = 'cpu'; }); } } catch { /* defaults */ }
  fillMazes();                                    // the built-in maze and its Arrangement level are there before any disc is read
  if (STANDALONE) {
    $('serverRow').hidden = false; $('server').value = store.get('pacvs.server') || '';
    $('server').onchange = () => {                                        // a pasted room link fills the code in too
      const m = /[?&]room=([A-Za-z0-9]{1,4})/.exec($('server').value);
      if (m) $('code').value = m[1].toUpperCase();
    };
  }
  // ------------------------------------------------------------------ the app: host on this Wi-Fi, or join
  // Friends' messages come through the app's web server into the hub here; the app calls these by visitor number.
  const visitors = new Map();
  window.PacvsHost = {
    open(id) { if (hostHub) visitors.set(id, hostHub.connect(text => APP.send(id, text))); },
    message(id, text) { const c = visitors.get(id); if (c) c.message(text); },
    close(id) { const c = visitors.get(id); if (c) { c.close(); visitors.delete(id); } }
  };
  if (APP) {
    document.body.classList.add('app-start'); $('appStart').classList.remove('hidden');
    $('appHost').onclick = () => {
      let r; try { r = JSON.parse(APP.startHost(8080) || '{}'); } catch { r = {}; }
      if (!r.port) { $('appErr').textContent = r.error || 'The app could not start its web server.'; return; }
      hostHub = PacHub.create();
      hostInfo = { port: r.port, local: 'http://127.0.0.1:' + r.port, lan: r.lan, public: null, upnp: 'off', reason: '', device: 'phone' };
      $('serverRow').hidden = true; $('online').hidden = true;   // no server to type in, and no quick match against yourself
      document.body.classList.remove('app-start'); $('appStart').classList.add('hidden');
      $('menuErr').textContent = r.lan ? 'This phone is hosting for this Wi-Fi. Pick a maze, then press "Host an online room" and send friends the link it shows.'
        : 'This phone is hosting, but it has no Wi-Fi address yet: join a Wi-Fi network, or turn on a hotspot, so friends can reach it.';
      $('host').classList.add('primary'); try { $('host').scrollIntoView({ block: 'center' }); } catch { /* old browser */ }
    };
    $('appJoin').onclick = () => {
      document.body.classList.remove('app-start'); $('appStart').classList.add('hidden');
      $('menuErr').textContent = 'Type the address or paste the link your friend sent into the Game server box, then Join.';
      try { $('server').focus(); } catch { /* no focus */ }
    };
  }
  fetchHostInfo();
  // opened by the host program: point the way to hosting a room
  if (new URLSearchParams(location.search).get('host') === '1' && onThisPC) {
    $('menuErr').textContent = 'This PC is hosting. Load your disc, pick a maze, then press "Host an online room" and send friends the link it shows.';
    $('host').classList.add('primary'); try { $('host').scrollIntoView({ block: 'center' }); } catch { /* old browser */ }
  }
  const qr = new URLSearchParams(location.search).get('room');
  if (qr) { $('code').value = qr.toUpperCase().slice(0, 4); $('menuErr').textContent = 'Enter your name and press Join to enter room ' + $('code').value + '.'; }
  idbGet('disc').then(b => { if (b) loadDisc(b, false); }).catch(() => { /* no saved disc */ });
  addEventListener('resize', () => { cell = 0; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMusic(); else if (mode) onSnap(true); });
  window.__pacvs = { get snap() { return snap; }, get mode() { return mode; }, get music() { return musicName; }, get art() { return art; }, get disc() { return music.disc; }, get offline() { return offline; }, get exch() { return exch; }, get sight() { return sm.sight.map(t => t && t.v); }, get fx() { return fx; } };   // for automated tests
})();

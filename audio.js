/* =====================================================================
   audio.js – Ton für «Das Mobiliar-Dorf» (Runde 13, überarbeitet in Runde 15 und 16)
   Alle Klänge werden im Browser mit Web Audio selbst erzeugt: Oszillatoren, ein einmal erzeugter
   Rauschpuffer, Filter, Hüllkurven und ein selbst berechneter Hall-Impuls. Keine Audiodateien,
   keine bekannten Melodien. Die Datei liegt lesbar im Projekt und wird beim Bauen in index.html eingebettet.

   Signalweg:  Stimme → Bus (Musik | Effekte | Ambiente → Hochpass 120 Hz | Ambiente tief) → Master (0.5) → Begrenzer → Lautsprecher
                         └→ Hall-Send → Hall (Convolver) → Master
   Der AudioContext entsteht erst beim ersten Klick oder Tastendruck (Autoplay-Regel der Browser).
   Runde 15: tonFabrik(OPT) baut den Ton. Im Spiel gibt es genau eine Instanz (Ton). Für die Offline-Analyse
   (Test) kann eine zweite mit OPT.ctx = OfflineAudioContext entstehen; sie bindet nichts an die Seite.
   ===================================================================== */
function tonFabrik(OPT) {
  OPT = OPT || {};
  const OFFLINE = !!OPT.ctx;
  const LS = "mobiliar-dorf-ton", MAX = 24, MUSIK_RESERVE = 6, VORRANG_EXTRA = 24;   // höchstens 24 Stimmen; die Musik lässt 6 für Effekte frei
  const PEGEL = { master: 0.5, musik: 0.55, fx: 0.8, amb: 0.6 };
  const DORF = 0.4;   // Runde 15 (A): Dorfmusik und Wind etwa 8 dB leiser (20·log10(0.4) = −8 dB); in Räumen unverändert
  let ac = null, an = true, stimmen = 0, schleifen = 0, takt = 0, naechster = 0, timer = null;
  let master, comp, messer, hallIn, bus = {}, rausch = null, musikFilter, musikRaum;
  const schicht = {};                    // Musik-Schichten (eigene Gain-Knoten)
  let lageKey = "", sz = "world", faelle = 0;
  if (!OFFLINE) try { an = localStorage.getItem(LS) !== "aus"; } catch (e) { /* ohne Speicher: an */ }

  const m2f = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const jetzt = () => ac.currentTime;
  // Runde 15 (D): nie springen. Ab dem aktuellen Wert (cancelAndHold, wo vorhanden) linear zum Ziel.
  function halte(p, t) { if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); } }
  const rampe = (p, v, s) => { const t = jetzt(); halte(p, t); p.linearRampToValueAtTime(v, t + s); };
  const gleite = (p, v, tau) => { const t = jetzt(); halte(p, t); p.setTargetAtTime(v, t, tau); };   // weich zum Ziel (setTargetAtTime)
  const draussenSz = (s) => s === "world" || s === "ankunft";

  /* ---------- Aufbau ---------- */
  function start() {
    if (ac) { if (!OFFLINE && an && !document.hidden && ac.state === "suspended") ac.resume(); return; }
    if (OFFLINE) ac = OPT.ctx;
    else { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; try { ac = new AC(); } catch (e) { ac = null; return; } }
    comp = ac.createDynamicsCompressor(); comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.25;
    master = ac.createGain(); master.gain.value = an ? PEGEL.master : 0; master.connect(comp); comp.connect(ac.destination);
    messer = ac.createAnalyser(); messer.fftSize = 2048; comp.connect(messer);   // nur zum Messen (Test: kommt Ton heraus?)
    ["musik", "fx", "amb"].forEach((k) => { bus[k] = ac.createGain(); bus[k].gain.value = PEGEL[k]; });
    bus.musik.connect(master); bus.fx.connect(master);
    // Runde 15 (C): Hochpass 120 Hz auf Wind und Ambiente (Ursache des dumpfen Tons, siehe SOUND_NOTIZ)
    const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 120; hp.Q.value = 0.7; bus.amb.connect(hp); hp.connect(master);
    bus.ambTief = ac.createGain(); bus.ambTief.gain.value = PEGEL.amb; bus.ambTief.connect(master);   // nur Orgel-Drone (ohne Hochpass)
    // Hall: Impuls aus abklingendem Rauschen, 2.4 s, Stereo
    const n = Math.floor(ac.sampleRate * 2.4), imp = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = imp.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
    const hall = ac.createConvolver(); hall.buffer = imp; hallIn = ac.createGain(); hallIn.gain.value = 0.5; hallIn.connect(hall); hall.connect(master);
    // Rauschpuffer: einmal erzeugt, von allen Rausch-Klängen geteilt (2 s weisses Rauschen)
    const rn = ac.sampleRate * 2; rausch = ac.createBuffer(1, rn, ac.sampleRate); const rd = rausch.getChannelData(0); for (let i = 0; i < rn; i++) rd[i] = Math.random() * 2 - 1;
    // Musik: Schichten → Dorf-Pegel → Tiefpass → Musik-Bus (+ Hall)
    musikFilter = ac.createBiquadFilter(); musikFilter.type = "lowpass"; musikFilter.frequency.value = 9000; musikFilter.Q.value = 0.5;
    musikRaum = ac.createGain(); musikRaum.gain.value = DORF; musikRaum.connect(musikFilter); musikFilter.connect(bus.musik);
    const mh = ac.createGain(); mh.gain.value = 0.35; musikFilter.connect(mh); mh.connect(hallIn);
    ["pad", "klavier", "glocken", "warm", "hoch", "bass", "glocken2"].forEach((k) => { schicht[k] = ac.createGain(); schicht[k].gain.value = 0; schicht[k].connect(musikRaum); });
    musikStart(); lageKey = ""; lage(sz, faelle);
    if (!OFFLINE && (!an || document.hidden)) ac.suspend();
  }

  /* ---------- Bausteine ---------- */
  const platz = (musik, vorrang) => stimmen < (vorrang ? MAX + VORRANG_EXTRA : musik ? MAX - MUSIK_RESERVE : MAX);   // vorrang: Glockenschläge zum Zählen dürfen nie wegfallen
  // Stimme anmelden: zählt mit und hängt beim Ende alle Knoten ab (keine Speicherlecks)
  function melde(src, knoten) { stimmen++; src.onended = () => { stimmen--; src.disconnect(); knoten.forEach((k) => k && k.disconnect()); }; }
  // Hüllkurve: Anstieg a, danach exponentieller Zerfall über d
  function huelle(p, t, a, d, spitze) { p.setValueAtTime(0.0001, t); p.linearRampToValueAtTime(spitze, t + a); p.exponentialRampToValueAtTime(0.0001, t + a + d); }
  // Kette aus optionalem Filter, Gain und Hall-Send bis zum Ziel
  function kette(quelle, t, o, dauer) {
    let f = null; const g = ac.createGain(), knoten = [g];
    if (o.filter) { f = ac.createBiquadFilter(); f.type = o.filter; f.frequency.setValueAtTime(o.ff || 1000, t); if (o.ff2) f.frequency.exponentialRampToValueAtTime(o.ff2, t + dauer); f.Q.value = o.q || 0.7; quelle.connect(f); f.connect(g); knoten.push(f); } else quelle.connect(g);
    huelle(g.gain, t, o.a || 0.004, o.d || dauer, o.laut || 0.2);
    g.connect(o.ziel || bus.fx);
    if (o.hall) { const s = ac.createGain(); s.gain.value = o.hall; g.connect(s); s.connect(hallIn); knoten.push(s); }
    return knoten;
  }
  // Ton-Helfer: Sinus/Dreieck/… mit Zerfall, optional Gleiten zu f2
  function osz(typ, f, t, d, o) {
    o = o || {}; if (!ac || !platz(o.musik, o.vorrang)) return;
    const s = ac.createOscillator(); s.type = typ; s.frequency.setValueAtTime(f, t); if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2, t + (o.gleit || d)); if (o.detune) s.detune.value = o.detune;
    const k = kette(s, t, Object.assign({ d }, o), d); s.start(t); s.stop(t + (o.a || 0.004) + d + 0.05); melde(s, k);
  }
  // Rausch-Helfer: Ausschnitt aus dem geteilten Puffer, gefiltert, mit Hüllkurve
  function rsch(t, d, o) {
    o = o || {}; if (!ac || !platz(o.musik, o.vorrang)) return;
    const s = ac.createBufferSource(); s.buffer = rausch; s.loop = d > 1.5; if (o.rate) s.playbackRate.value = o.rate;
    const k = kette(s, t, Object.assign({ filter: "bandpass", d }, o), d); s.start(t, Math.random() * 1.4); s.stop(t + (o.a || 0.004) + d + 0.05); melde(s, k);
  }
  // Glocke: Sinus mit hohen, leicht unharmonischen Obertönen
  function glocke(f, t, d, laut, o) { o = o || {}; osz("sine", f, t, d, Object.assign({ laut }, o)); osz("sine", f * 2.76, t, d * 0.5, Object.assign({}, o, { laut: laut * 0.32 })); osz("sine", f * 5.4, t, d * 0.25, Object.assign({}, o, { laut: laut * 0.1 })); }
  const T0 = (v) => (ac ? jetzt() + (v || 0) + 0.01 : 0);

  /* ---------- Dorfmusik: 32 s Loop, 60 BPM, Am – F – C – G (je 8 Schläge) ---------- */
  const AKK = [
    { bass: 45, pad: [57, 60, 64], warm: [64, 69, 72], arp: [69, 72, 76, 72, 69] },   // Am
    { bass: 41, pad: [53, 57, 60], warm: [65, 69, 72], arp: [65, 69, 72, 69, 65] },   // F
    { bass: 48, pad: [55, 60, 64], warm: [64, 67, 72], arp: [67, 72, 76, 72, 67] },   // C
    { bass: 43, pad: [55, 59, 62], warm: [62, 67, 71], arp: [67, 71, 74, 71, 67] },   // G
  ];
  const ARP_SCHLAG = [0, 1.5, 3, 4.5, 6];
  // Glockenspiel: eigene, spärliche Melodie in a-Moll-Pentatonik (Schlag im Loop, MIDI-Note)
  const GLOCKEN = [[1, 88], [4, 84], [9, 81], [13, 84], [17, 79], [19, 84], [22, 88], [26, 86], [29, 83]];
  const HOCH = [[0, 76], [4, 72], [8, 72], [12, 69], [16, 72], [20, 76], [24, 74], [28, 71]];
  function schlag(b, t) {
    const a = AKK[Math.floor(b / 8) % 4], inA = b % 8, leer = (k) => schicht[k].gain.value < 0.01 && ziel[k] === 0;
    if (inA === 0) {
      if (!leer("pad")) a.pad.forEach((m, i) => osz("triangle", m2f(m), t, 8.5, { ziel: schicht.pad, laut: 0.07, a: 2, filter: "lowpass", ff: 700, detune: (i - 1) * 6, musik: true }));
      if (!leer("warm")) a.warm.forEach((m, i) => osz("sawtooth", m2f(m), t + 0.3, 7.5, { ziel: schicht.warm, laut: 0.025, a: 2.5, filter: "lowpass", ff: 1100, detune: (i - 1) * 8, musik: true }));
      if (!leer("bass")) { osz("sine", m2f(a.bass), t, 3.6, { ziel: schicht.bass, laut: 0.22, a: 0.05, musik: true }); osz("sine", m2f(a.bass + 7), t + 4, 3.6, { ziel: schicht.bass, laut: 0.16, a: 0.05, musik: true }); }
    }
    if (!leer("klavier")) ARP_SCHLAG.forEach((s, i) => { if (Math.floor(s) === inA) osz("triangle", m2f(a.arp[i]), t + (s - inA), 1.3, { ziel: schicht.klavier, laut: 0.09, a: 0.006, musik: true }); });
    const g = GLOCKEN.find((x) => x[0] === b);
    if (g && !leer("glocken")) glocke(m2f(g[1]), t, 2.2, 0.05, { ziel: schicht.glocken, musik: true });
    if (g && !leer("glocken2")) glocke(m2f(g[1] - 12), t + 0.75, 1.8, 0.04, { ziel: schicht.glocken2, musik: true });
    const h = HOCH.find((x) => x[0] === b);
    if (h && !leer("hoch")) osz("sine", m2f(h[1]), t, 3.6, { ziel: schicht.hoch, laut: 0.05, a: 0.7, musik: true });
  }
  // Takt-Planer: plant 1 s im Voraus. Es gibt genau einen (schleifen zählt mit, für den Test «kein Doppel-Loop»).
  function takten() { if (!ac || (ac.state !== "running" && !OFFLINE)) return; while (naechster < jetzt() + 1) { schlag(takt % 32, naechster); takt++; naechster += 1; } orteTakt(); glockenTakt(); jukeTakt(); }
  function musikStart() {
    if (timer) return; schleifen++; naechster = jetzt() + 0.2;
    timer = (OPT.tickSet || setInterval)(takten, 200);
  }
  // Runde 15 (B): Draussen spielt die Dorfmusik (Pad, Klavier, Glocken + je gelöstem Fall eine Schicht), Pegel DORF.
  // In Räumen schweigt sie ganz; dort spielt die Raummusik der Orte (Crossfade 1.5 s).
  const ziel = { pad: 0, klavier: 0, glocken: 0, warm: 0, hoch: 0, bass: 0, glocken2: 0 };
  function lage(scene, n) {
    if (scene !== "pub" && juke) jukebox(null);   // Runde 14: Pub verlassen blendet die Jukebox aus
    sz = scene; faelle = n || 0; const innen = !draussenSz(scene), key = (innen ? "r" : "d") + faelle;
    if (!ac || key === lageKey) return; lageKey = key;
    const v = innen ? {} : { pad: 1, klavier: 1, glocken: 1, warm: +(faelle >= 1), hoch: +(faelle >= 2), bass: +(faelle >= 3), glocken2: +(faelle >= 4) };
    const voll = !innen && faelle >= 5 ? 1.15 : 1;
    Object.keys(ziel).forEach((k) => { ziel[k] = (v[k] || 0) * voll; rampe(schicht[k].gain, ziel[k], 1.5); });   // Crossfade 1.5 s
    rampe(musikRaum.gain, juke ? 0 : DORF, 1.5);
  }

  /* ---------- Effekte ---------- */
  const zufall = (a, b) => a + Math.random() * (b - a);
  const FX = {
    // Schritte: Schnee knirscht (zwei kurze, hohe Rauschbündel), Holz knarrt (tief, ab und zu ein Knarzen), Fliesen klacken (hell, mit Hall)
    schritt(boden) {
      const t = T0(), v = zufall(0.85, 1.15);
      if (boden === "schnee") { rsch(t, 0.07, { ff: 2000 * v, q: 1.1, laut: 0.12 * v }); rsch(t + 0.025, 0.06, { ff: 3200 * v, q: 1.5, laut: 0.07 * v, filter: "highpass" }); }
      else if (boden === "fliesen") { rsch(t, 0.03, { filter: "highpass", ff: 2800, laut: 0.1 * v, hall: 0.4 }); osz("sine", 900 * v, t, 0.05, { laut: 0.04, hall: 0.4 }); }
      else { rsch(t, 0.08, { ff: 380 * v, q: 2.5, laut: 0.16 * v }); if (Math.random() < 0.25) osz("sawtooth", 170 * v, t + 0.02, 0.16, { f2: 135, laut: 0.025, filter: "lowpass", ff: 700 }); }
    },
    // Runde 15 (C): «Tür zu» war ein Sinus 95 → 48 Hz mit 0.35 (lautestes tiefes Ereignis der Analyse). Jetzt ein leises Holz-Klacken.
    tuer(auf) {   // auf: Knarren (Sägezahn gleitet hoch, Bandpass) + Klinke; zu: weiches Holz-Klacken
      const t = T0();
      if (auf) { rsch(t, 0.025, { filter: "highpass", ff: 2500, laut: 0.12 }); osz("sawtooth", 210, t + 0.05, 0.38, { f2: 330, laut: 0.035, filter: "bandpass", ff: 750, q: 5 }); }
      else { rsch(t, 0.09, { ff: 520, q: 1.4, laut: 0.16, a: 0.006 }); osz("sine", 210, t, 0.12, { f2: 150, laut: 0.06, a: 0.006 }); rsch(t + 0.03, 0.02, { filter: "highpass", ff: 2200, laut: 0.06 }); }
    },
    treppe() { for (let i = 0; i < 4; i++) { const t = T0(i * 0.15); rsch(t, 0.08, { ff: 420 - i * 40, q: 2.5, laut: 0.15 }); } },
    klick() { const t = T0(); osz("sine", 1750, t, 0.03, { laut: 0.05 }); rsch(t, 0.012, { filter: "highpass", ff: 4000, laut: 0.04 }); },
    funke() { [88, 93, 97].forEach((m, i) => glocke(m2f(m), T0(i * 0.07), 0.55, 0.06, { hall: 0.35 })); },   // aufsteigendes Glöckchen (E6, A6, C#7)
    hinweis() { const t = T0(); osz("triangle", 660, t, 0.18, { laut: 0.12 }); osz("triangle", 990, t + 0.08, 0.3, { laut: 0.1, hall: 0.2 }); rsch(t, 0.05, { ff: 5000, laut: 0.03 }); },
    papier() { for (let i = 0; i < 3; i++) rsch(T0(i * 0.09 + zufall(0, 0.03)), 0.08, { ff: zufall(2500, 4000), q: 0.6, laut: 0.07 }); },
    falsch() { osz("triangle", 196, T0(), 0.45, { f2: 165, laut: 0.16, filter: "lowpass", ff: 800 }); },
    richtig() { [69, 73, 76].forEach((m, i) => osz("triangle", m2f(m), T0(i * 0.045), 0.8, { laut: 0.09, hall: 0.3 })); },   // A-Dur, gebrochen
    stempel() { const t = T0(); osz("sine", 170, t, 0.14, { f2: 110, laut: 0.2, a: 0.004 }); rsch(t, 0.08, { ff: 600, q: 0.9, laut: 0.22 }); },   // Runde 15: weniger tief (vorher 120 → 55 Hz)
    fallGeloest() {   // warmer Akkord + Funkenglitzern
      const t = T0(); [57, 64, 69, 73, 76].forEach((m, i) => osz(i < 2 ? "sine" : "triangle", m2f(m), t + i * 0.03, 2.6, { laut: 0.06, a: 0.3, hall: 0.4 }));
      const P = [88, 90, 93, 95, 97, 100]; for (let i = 0; i < 10; i++) osz("sine", m2f(P[Math.floor(Math.random() * P.length)]), t + 0.3 + i * 0.13 + zufall(0, 0.05), 0.25, { laut: 0.035, hall: 0.5 });
    },
    ziffer() { const t = T0(); rsch(t, 0.015, { filter: "highpass", ff: 2500, laut: 0.12 }); osz("square", 1200, t, 0.012, { laut: 0.02 }); },
    einrasten() { const t = T0(); FX.ziffer(); rsch(t + 0.07, 0.02, { filter: "highpass", ff: 2000, laut: 0.14 }); osz("sine", 160, t + 0.07, 0.12, { f2: 90, laut: 0.3 }); },
    kirchenLicht() {   // Schalter, dann ein Glockenschlag (Glocke mit Teiltönen, langer Hall)
      const t = T0(); rsch(t, 0.02, { filter: "highpass", ff: 1800, laut: 0.18 }); osz("sine", 140, t, 0.08, { laut: 0.2 });
      glockenschlag(t + 0.45, 1, 1);
    },
    // Runde 15 (B): kurzer Jingle beim Betreten der Photobooth (eigene Tonfolge C6 – E6 – G6 – C7 – Glitzer)
    boothJingle() { [84, 88, 91, 96].forEach((m, i) => osz("triangle", m2f(m), T0(0.15 + i * 0.09), i === 3 ? 0.6 : 0.16, { laut: 0.05, hall: 0.25 })); glocke(m2f(103), T0(0.55), 0.5, 0.02, { hall: 0.4 }); },
    // Umbau 8 Fälle (5.12.2026): neue Rätsel-Klänge, alle synthetisiert
    seilzug() { const t = T0(); rsch(t, 0.35, { ff: 900, ff2: 400, q: 1.2, laut: 0.1, a: 0.05 }); osz("sawtooth", 120, t + 0.05, 0.3, { f2: 95, laut: 0.02, filter: "lowpass", ff: 500 }); },   // Hanf reibt am Holz
    // Runde 2 (Fall 7): n Schläge im Abstand GLOCKE_TAKT. Vorher wurden alle Schläge auf einmal vorgemerkt; 9 Stimmen pro Schlag
    // sprengten das Limit von 24 Stimmen, die späteren Schläge fielen still weg. Jetzt läuft jeder Schlag erst zu seiner Zeit
    // los (setTimeout) und hat Vorrang vor dem Stimmenlimit. Ein neues Ziehen bricht die laufende Folge nicht ab, es wird gesperrt.
    glockeN(n) { if (!ac) return; for (let i = 0; i < n; i++) setTimeout(() => glockenschlag(T0(0.02), 0.9, 1, bus.fx, true), 500 + i * GLOCKE_TAKT * 1000); },
    GLOCKE_TAKT: 0.9,
    lampe(i) { const M = [72, 76, 79, 84]; glocke(m2f(M[i % 4]), T0(), 0.5, 0.06, { hall: 0.25 }); osz("triangle", m2f(M[i % 4]), T0(), 0.35, { laut: 0.05 }); },   // Lichterfolge: rot C5, gelb E5, grün G5, blau C6
    schalter() { const t = T0(); rsch(t, 0.018, { filter: "highpass", ff: 2200, laut: 0.16 }); osz("square", 520, t, 0.02, { laut: 0.025 }); osz("sine", 180, t + 0.01, 0.06, { laut: 0.08 }); },
    wasser() { const t = T0(); rsch(t, 1.4, { ff: 1300, ff2: 700, q: 0.8, laut: 0.08, a: 0.2 }); for (let i = 0; i < 6; i++) osz("sine", zufall(700, 1300), t + 0.1 + i * 0.18, 0.08, { f2: zufall(1400, 2000), laut: 0.03 }); },   // Rauschen + Blubbern
    drehen() { const t = T0(); rsch(t, 0.03, { ff: 1500, q: 2, laut: 0.08 }); },
    sprung() { osz("triangle", 330, T0(), 0.18, { f2: 660, laut: 0.06 }); },
    plumps() { const t = T0(); rsch(t, 0.18, { ff: 700, q: 0.8, laut: 0.14 }); osz("sine", 240, t, 0.15, { f2: 160, laut: 0.06 }); },
  };
  // Kirchenglocke. Runde 15 (C/E): Schlagton G3 (196 Hz) statt 98 Hz, mehr hohe Teiltöne und ein kurzer Anschlag.
  // Vorher blieb von einer fernen Glocke hinter dem 600-Hz-Tiefpass nur 49–147 Hz übrig: ein dumpfer Schlag, keine Glocke.
  const GLOCKE_TAKT = 0.9;
  function glockenschlag(t, laut, hell, ziel, vorrang) {
    const f = 196, o = { hall: 0.6, ziel: ziel || bus.fx, filter: "lowpass", ff: 1800 + 5000 * hell, vorrang };
    [[0.5, 0.18, 4], [1, 1, 3.6], [1.2, 0.5, 3], [1.5, 0.35, 2.5], [2, 0.45, 2.2], [2.52, 0.28, 1.6], [3.01, 0.16, 1.2], [4.16, 0.08, 0.8]].forEach(([k, l, d]) => osz("sine", f * k, t, d, Object.assign({ laut: 0.11 * l * laut }, o)));
    rsch(t, 0.03, { ff: 2600, q: 1, laut: 0.05 * laut, ziel: o.ziel, vorrang });   // Anschlag des Klöppels
  }

  /* =====================================================================
     Runde 14/15: Orte, Wind, Kirchenglocken, Ereignisse, Jukebox
     ===================================================================== */
  // Ein Ort hat einen eigenen Gain-Knoten (→ Ambiente-Bus). Den Pegel liefert die Engine: im Raum 1, im Dorf linear nach Abstand (0 ab 400 px).
  // Runde 15: Jeder Ort kennt zwei Arten: «innen» (im Raum, mit Raummusik) und «aussen» (von der Strasse, Tiefpass 1500 Hz, ohne Musik).
  // Wechselt die Art (Raum betreten oder verlassen), blendet der Ort mit setTargetAtTime (τ 0.25 s) aus; erst danach werden
  // Quellen gestoppt, und dann blendet der Ort in der neuen Art wieder ein (draussen τ 0.2 s ≈ 0.6 s, im Raum τ 0.5 s ≈ 1.5 s).
  const ORTE = {};
  function ort(id, def) { ORTE[id] = Object.assign({ pegel: 0, g: null, f: null, dauer: [], still: 0, innen: null, bis: 0, faktor: 1, i: 0 }, def); }
  function ortKnoten(o) {
    if (o.g) return;
    o.g = ac.createGain(); o.g.gain.value = 0; o.f = ac.createBiquadFilter(); o.f.type = "lowpass"; o.f.frequency.value = 9000;
    o.g.connect(o.f); o.f.connect(o.tief ? bus.ambTief : bus.amb); if (o.hall) { o.h = ac.createGain(); o.h.gain.value = o.hall; o.f.connect(o.h); o.h.connect(hallIn); }
  }
  // Dauer-Rauschschleife mit langsamer Modulation (LFO auf Filter und Lautstärke). tiefe/ftiefe = Anteil der Modulation (Runde 15: Wind flacher)
  function schleife(o, ff, q, laut, lfoHz, typ, tiefe, ftiefe) {
    if (!platz(true)) return null;
    const s = ac.createBufferSource(); s.buffer = rausch; s.loop = true; const f = ac.createBiquadFilter(); f.type = typ || "bandpass"; f.frequency.value = ff; f.Q.value = q;
    const g = ac.createGain(); g.gain.value = laut; const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = lfoHz; lg.gain.value = laut * (tiefe == null ? 0.5 : tiefe); l.connect(lg); lg.connect(g.gain);
    const lf = ac.createGain(); lf.gain.value = ff * (ftiefe == null ? 0.3 : ftiefe); l.connect(lf); lf.connect(f.frequency);
    s.connect(f); f.connect(g); g.connect(o.g); s.start(jetzt(), Math.random()); l.start(); o.dauer.push(s, l); melde(s, [f, g, lg, lf]); l.onended = () => l.disconnect();
    return g;
  }
  function droneTon(o, f, laut) { if (!platz(true)) return; const s = ac.createOscillator(), g = ac.createGain(); s.frequency.value = f; g.gain.value = laut; s.connect(g); g.connect(o.g); s.start(); o.dauer.push(s); melde(s, [g]); }
  function dauerAus(o) { o.dauer.forEach((s) => { try { s.stop(); } catch (e) { /* schon aus */ } }); o.dauer = []; o.lauf = null; }
  const knister = (o, n, ff, laut) => { for (let i = 0; i < n; i++) if (Math.random() < 0.5) rsch(T0(Math.random() * 0.2), 0.012, { filter: "highpass", ff: ff * zufall(0.7, 1.4), laut: laut * zufall(0.3, 1), ziel: o.g, musik: true }); };
  // sehr leises Pad (Wohnhäuser, Keller, Garage, Turm): alle 8 s ein weicher Akkord, Tiefpass 650 Hz
  const PAD = [[57, 64, 69], [53, 60, 65], [55, 62, 67], [52, 59, 64]];
  function leisesPad(o, laut) { if (o.i % 40 !== 1) return; PAD[Math.floor(o.i / 40) % 4].forEach((m, k) => osz("triangle", m2f(m), T0(k * 0.05), 7, { laut: laut || 0.012, a: 2.5, filter: "lowpass", ff: 650, detune: (k - 1) * 5, ziel: o.g, musik: true })); }
  // Raummusik (Runde 15, eigene Melodien, keine bekannten Lieder). o.i zählt die 200-ms-Takte.
  const SPIELUHR = [76, 79, 83, 81, 79, 76, 74, 76, 72, 74, 76, 79, 77, 76, 74, 72];                       // Bäckerei: Spieluhr-Walzer (Melodie pro Takt)
  const MUSETTE = [[67, 71], [74, 72], [71, 69], [67, 0], [69, 72], [76, 74], [72, 71], [69, 0], [71, 74], [79, 77], [76, 74], [72, 0], [74, 71], [72, 69], [67, 71], [67, 0]];   // Restaurant: Schlag 1 und 3 jedes 3/4-Takts
  const MUSETTE_BASS = [43, 43, 38, 43, 45, 45, 38, 38, 43, 43, 48, 45, 38, 38, 43, 43];
  const RADIO = [72, 74, 76, 79, 76, 74, 72, 67];                                                           // Coiffeur: Radio-Melodie
  const BUERO = [76, 0, 0, 72, 0, 74, 0, 0, 79, 0, 0, 0, 76, 0, 72, 0, 74, 0, 0, 71, 0, 72, 0, 0, 67, 0, 0, 0, 69, 0, 0, 0];   // Zentrale: ruhiges Klavier
  const ruf = (o, typ, m, d, laut, x) => osz(typ, m2f(m), T0(), d, Object.assign({ laut, ziel: o.g, musik: true }, x || {}));
  ort("wind", { faktor: DORF, start(o) { schleife(o, 650, 0.6, 0.2, 0.07, "bandpass", 0.2, 0.12); schleife(o, 1100, 1.2, 0.07, 0.11, "bandpass", 0.2, 0.12); } });   // Runde 15: Bandpass statt Tiefpass 420 Hz, LFO-Tiefe 0.5 → 0.2
  ort("kirche", { hall: 0.8, tief: true, start(o) { if (!o.innen) return; [98, 130.8, 196, 261.6].forEach((f, i) => droneTon(o, f, [0.035, 0.028, 0.018, 0.009][i])); }, plan(o) { if (o.innen) knister(o, 2, 3000, 0.05); } });   // nur leiser Orgel-Drone mit Hall
  ort("baeckerei", { start(o) { schleife(o, 420, 0.8, 0.03, 0.3); }, plan(o) {
    knister(o, 3, 2500, 0.07); if (!o.innen) return;
    if (o.i % 2) return; const s = (o.i / 2) % 3, bar = Math.floor(o.i / 6);   // 3/4 bei 0.4 s pro Schlag
    if (s === 0) glocke(m2f(SPIELUHR[bar % SPIELUHR.length]), T0(), 1.2, 0.035, { ziel: o.g, musik: true });
    else glocke(m2f([88, 91][s - 1] - (bar % 4 === 2 ? 2 : 0)), T0(), 0.5, 0.012, { ziel: o.g, musik: true });
  } });
  ort("restaurant", { start(o) { schleife(o, 500, 0.8, 0.12, 0.4); schleife(o, 1100, 1.5, 0.05, 0.27); },
    plan(o) {
      if (Math.random() < 0.012) [2600, 3500].forEach((f, k) => osz("sine", f * zufall(0.95, 1.05), T0(k * 0.06), 0.4, { laut: 0.03, ziel: o.g, musik: true }));   // Gläserklirren, selten
      if (!o.innen || o.i % 2) return; const s = (o.i / 2) % 3, bar = Math.floor(o.i / 6) % MUSETTE.length, akk = (m, d, l) => [0, 7].forEach((dt) => ruf(o, "sawtooth", m, d, l, { a: 0.03, detune: dt, filter: "lowpass", ff: 1600 }));   // zwei leicht verstimmte Zungen = Akkordeon-artig
      if (s === 0) { ruf(o, "sawtooth", MUSETTE_BASS[bar] + 12, 0.3, 0.012, { filter: "lowpass", ff: 700 }); if (MUSETTE[bar][0]) akk(MUSETTE[bar][0], 0.7, 0.012); }
      else { akk(MUSETTE_BASS[bar] + 19, 0.18, 0.005); if (s === 2 && MUSETTE[bar][1]) akk(MUSETTE[bar][1], 0.35, 0.011); }
    } });
  ort("pub", { start(o) { schleife(o, 450, 0.8, 0.14, 0.35); schleife(o, 950, 1.4, 0.06, 0.23); } });   // nur Gemurmel; Musik nur über die Jukebox
  ort("coiffeur", { start(o) { schleife(o, 3000, 0.5, 0.012, 0.2); }, plan(o) {   // leises Radio mit leichtem Beat (120 BPM, 0.5 s pro Schlag ≈ 2.5 Takte)
    if (!o.innen) return; const k = o.i % 5;
    if (k === 0) { rsch(T0(), 0.05, { ff: 300, q: 1.2, laut: 0.03, ziel: o.g, musik: true }); if ((o.i / 5) % 2 === 0) ruf(o, "square", RADIO[(o.i / 10) % RADIO.length], 0.45, 0.012, { filter: "bandpass", ff: 1200, q: 1.5 }); }
    if (k === 2 || k === 3) rsch(T0(k === 3 ? 0.05 : 0.1), 0.015, { filter: "highpass", ff: 6500, laut: 0.008, ziel: o.g, musik: true });
  } });
  ort("zentrale", { plan(o) { if (!o.innen || o.i % 4) return; const s = (o.i / 4) % BUERO.length, m = BUERO[s];   // ruhiges Büro-Klavier, wenig Noten
    if (m) { ruf(o, "triangle", m, 1.8, 0.03, { a: 0.006 }); ruf(o, "sine", m - 12, 1.4, 0.012, { a: 0.006 }); }
    if (s % 8 === 0) ruf(o, "triangle", [60, 57, 53, 55][s / 8], 3, 0.014, { a: 0.02 }); } });
  ort("haus1", { start(o) { schleife(o, 380, 0.8, 0.025, 0.25); }, plan(o) { knister(o, 3, 2200, 0.08); if (o.innen) leisesPad(o); } });
  ort("haus2", { plan(o) { if (o.innen) leisesPad(o); } });
  ort("haus1_keller", { hall: 0.5, wasser: true, start(o) { if (o.wasser) schleife(o, 1300, 0.9, 0.05, 0.6); },
    plan(o) { if (Math.random() < 0.18) osz("sine", zufall(1100, 1500), T0(), 0.12, { f2: 600, gleit: 0.06, laut: 0.05, ziel: o.g, musik: true }); if (o.innen) leisesPad(o, 0.009); } });   // Tropfen; Plätschern nur, solange Wasser steht
  ort("garage", { plan(o) { if (Math.random() < 0.05) [820, 1270, 1930].forEach((f) => osz("sine", f * zufall(0.97, 1.03), T0(), 0.18, { laut: 0.025, ziel: o.g, musik: true })); if (o.innen) leisesPad(o); } });
  ort("rodel", { start(o) { o.lauf = schleife(o, 1500, 0.5, 0.06, 0.9, "highpass"); } });
  // Runde 16: Turm (Treppe: leises Pad und ein Luftzug) und Aussicht (Wind von draussen, leises Pad)
  ort("turm", { hall: 0.6, start(o) { schleife(o, 900, 0.8, 0.015, 0.09, "bandpass", 0.2, 0.12); }, plan(o) { if (o.innen) leisesPad(o, 0.01); } });
  ort("turm_aussicht", { start(o) { schleife(o, 650, 0.6, 0.06, 0.07, "bandpass", 0.2, 0.12); }, plan(o) { if (o.innen) leisesPad(o, 0.012); } });
  // Pegel setzen (Engine, jedes Bild); aussen = Spur ist draussen (Ort klingt «durch die Wand», ohne Raummusik)
  function orte(map, aussen, wasser) {
    if (!ac) return;
    ORTE.haus1_keller.wasser = !!wasser;
    const t = jetzt(), innen = !aussen;
    Object.keys(ORTE).forEach((id) => {
      const o = ORTE[id], v = Math.max(0, Math.min(1.3, map[id] || 0)) * o.faktor, art = id === "wind" || id === "rodel" ? false : innen;
      if (o.bis) { o.pegel = 0; o.neu = v; return; }   // blendet gerade aus (Artwechsel): erst fertig ausblenden
      if (o.g && o.innen !== null && o.innen !== art && (o.pegel > 0.005 || o.dauer.length)) {   // Raum betreten oder verlassen
        gleite(o.g.gain, 0, 0.25); o.bis = t + 1.1; o.pegel = 0; o.neu = v; return;            // ausblenden; Quellen erst nach 1.1 s (≈ 4.4 τ) stoppen
      }
      if (v > 0.005) { ortKnoten(o); if (o.innen !== art) { o.innen = art; gleite(o.f.frequency, art || id === "wind" || id === "rodel" ? 9000 : 1500, 0.05); } if (!o.dauer.length && o.start) o.start(o); o.still = 0; }
      if (o.g && Math.abs(v - o.pegel) > 0.004) gleite(o.g.gain, v, v > o.pegel ? (o.innen ? 0.5 : 0.2) : 0.25);
      o.pegel = v;
    });
  }
  // alle 200 ms: spärliche Ereignisse der hörbaren Orte; still gewordene Dauerklänge nach 2 s stoppen; Artwechsel abschliessen
  function orteTakt() {
    const t = jetzt();
    Object.keys(ORTE).forEach((id) => {
      const o = ORTE[id]; if (!o.g) return;
      if (o.bis) { if (t >= o.bis) { dauerAus(o); o.bis = 0; o.innen = null; o.i = 0; } return; }   // jetzt still: Quellen stoppen; beim nächsten orte() kommt die neue Art
      if (o.pegel > 0.01) { o.i++; if (o.plan) o.plan(o); }
      else if (o.dauer.length && (o.still += 0.2) > 2) dauerAus(o);
    });
  }
  // Kirchenglocken (Runde 15, E): erstes Läuten 20 s nach Dorfstart, dann alle 90 s drei Schläge.
  // Lautstärke nie unter 0.15: draussen nach Abstand (nah = laut und hell), in Räumen gedämpft, in Kirche und Turm laut.
  let glockeAb = 0, glockeDist = 9999, draussen = true, glockeN = 0;
  function welt(spurX, kircheX, aussen) { glockeDist = Math.abs(spurX - kircheX); draussen = aussen; }
  function dorfStart() { if (ac) glockeAb = jetzt() + 20; }
  function glockenWerte() {
    if (sz === "kirche" || sz === "turm" || sz === "turm_aussicht") return { laut: 0.9, hell: sz === "kirche" ? 0.5 : 1 };
    if (!draussen) return { laut: 0.15, hell: 0 };
    return { laut: Math.max(0.15, 1 - glockeDist / 3000), hell: Math.max(0, 1 - glockeDist / 1800) };
  }
  function laeuten() { const w = glockenWerte(); glockeN++; for (let i = 0; i < 3; i++) glockenschlag(jetzt() + 0.05 + i * 2.4, w.laut, w.hell, bus.amb); }
  function glockenTakt() {
    if (!glockeAb) glockeAb = jetzt() + 20;
    if (jetzt() < glockeAb) return; glockeAb = jetzt() + 90;
    laeuten();
  }
  let kircheSchon = false;
  function kircheBetreten() { if (kircheSchon || !ac) return; kircheSchon = true; glockenschlag(T0(0.6), 0.7, 1, bus.amb); }
  // Runde 16: Turmglocke (laut, mit Hall) und Fensterleuchten (Glöckchen, aufsteigend)
  function turmGlocke() { if (ac) glockenschlag(T0(0.05), 1, 1, bus.fx); }
  const FENSTER_TOENE = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103, 105, 108, 110];   // C-Dur-Pentatonik, aufsteigend
  function fensterGlocke(i) { if (ac) glocke(m2f(FENSTER_TOENE[Math.min(i, FENSTER_TOENE.length - 1)]), T0(), 0.9, 0.04, { hall: 0.45 }); }
  // Schlitten: Rauschen wird mit dem Tempo lauter
  function rodelTempo(v) { const o = ORTE.rodel; if (ac && o.lauf) gleite(o.lauf.gain, 0.06 + 0.4 * v, 0.08); }
  Object.assign(FX, {
    rodelStart() { rsch(T0(), 0.5, { ff: 600, ff2: 3000, q: 1, laut: 0.18, a: 0.15 }); },              // «Wusch»
    rodelEnde() { const t = T0(); osz("sine", 110, t, 0.22, { f2: 60, laut: 0.25 }); rsch(t, 0.25, { filter: "lowpass", ff: 900, laut: 0.2 }); },   // weicher Aufprall im Schnee
    pop() { const t = T0(); osz("sine", 500, t, 0.08, { f2: 1200, gleit: 0.05, laut: 0.18 }); rsch(t, 0.02, { filter: "highpass", ff: 3000, laut: 0.06 }); },
    boothCountdown() { [0, 0.6, 1.2].forEach((d, i) => osz("square", i < 2 ? 880 : 1320, T0(d), 0.09, { laut: 0.05 })); },
    boothAusloeser() { const t = T0(); rsch(t, 0.03, { filter: "highpass", ff: 3000, laut: 0.2 }); rsch(t + 0.06, 0.04, { ff: 1500, laut: 0.12 }); osz("sine", 900, t + 0.15, 1.3, { f2: 4200, gleit: 1.3, laut: 0.02, a: 0.2 }); },   // Klick-klack, dann lädt der Blitz (aufsteigendes Pfeifen)
    haarFaerben() { const t = T0(); for (let i = 0; i < 3; i++) rsch(t + i * 0.32, 0.25, { filter: "highpass", ff: 5000, laut: 0.1, a: 0.02 }); rsch(t + 1.1, 1.8, { filter: "lowpass", ff: 900, laut: 0.12, a: 0.25 }); osz("sawtooth", 190, t + 1.1, 1.8, { laut: 0.012, a: 0.25, filter: "lowpass", ff: 600 }); },   // Sprühen, dann Föhn
    dartsWurf() { rsch(T0(), 0.18, { ff: 1500, ff2: 4000, q: 1.5, laut: 0.1 }); },
    dartsTreffer(p) { const t = T0(0.16); if (p) { osz("sine", 160, t, 0.12, { f2: 80, laut: 0.35 }); rsch(t, 0.03, { filter: "highpass", ff: 1800, laut: 0.15 }); } else rsch(t, 0.08, { filter: "lowpass", ff: 500, laut: 0.12 }); },
    fanfare() { [[72, 0], [76, 0.12], [79, 0.24], [84, 0.4]].forEach(([m, d], i) => osz("sawtooth", m2f(m), T0(0.3 + d), i === 3 ? 0.9 : 0.14, { laut: 0.05, filter: "lowpass", ff: 2500, hall: 0.3 })); },
    klingel() { [0, 0.18].forEach((d) => glocke(2093, T0(d), 0.8, 0.07, { hall: 0.2 })); },
  });

  /* ---------- Jukebox im Pub: drei eigene Kurzmelodien (~40 s Loop), je anderes Timbre ---------- */
  const JUKE = {
    blues: { name: "Glühwein-Blues", bpm: 72, schlaege: 48,   // 12 Takte Blues-Schema in C (48 Schläge bei 72 BPM = 40 s), Swing-Klavier, eigene Melodie
      spiel(b, t, q) {
        const taktG = [48, 48, 48, 48, 53, 53, 48, 48, 55, 53, 48, 55][Math.floor(b / 4)], sw = q * 2 / 3;
        osz("triangle", m2f(taktG - 12 + [0, 4, 7, 9][b % 4]), t, q * 0.9, { laut: 0.1, ziel: jukeG });            // laufender Bass
        [0, sw].forEach((d, i) => [4, 10].forEach((iv) => osz("triangle", m2f(taktG + 12 + iv), t + d, 0.22, { laut: i ? 0.035 : 0.025, ziel: jukeG })));   // Akkord-Stösse auf geswingten Achteln
        const mel = { 1: 79, 3: 82, 5: 79, 6: 77, 9: 84, 11: 82, 13: 79, 17: 77, 19: 79, 21: 82, 25: 79, 29: 76, 33: 86, 34: 84, 35: 82, 37: 79, 41: 79, 43: 77, 45: 76 }[b];
        if (mel) { osz("triangle", m2f(mel), t, 0.7, { laut: 0.07, ziel: jukeG }); osz("sine", m2f(mel + 12), t, 0.4, { laut: 0.02, ziel: jukeG }); }
      } },
    walzer: { name: "Spieluhr-Walzer", bpm: 120, schlaege: 81,   // 3/4 (27 Takte bei 120 BPM ≈ 40 s), Spieluhr: Glocken-Sinus, hoch, kurzer Zerfall
      spiel(b, t) {
        const takt = Math.floor(b / 3) % 27, inT = b % 3, akk = [[57, 64, 69], [53, 60, 65], [55, 62, 67], [52, 59, 64]][Math.floor(takt / 2) % 4];
        glocke(m2f(akk[inT === 0 ? 0 : 1 + (inT % 2)] + 24), t, 0.6, inT === 0 ? 0.04 : 0.025, { ziel: jukeG });
        const mel = [88, 0, 86, 84, 0, 0, 83, 84, 86, 88, 0, 0, 91, 0, 89, 88, 0, 86, 84, 0, 0, 83, 0, 81, 84, 0, 0][takt];
        if (inT === 0 && mel) glocke(m2f(mel), t, 1.2, 0.05, { ziel: jukeG });
      } },
    disco: { name: "Eisdisco", bpm: 120, schlaege: 80,   // Synth (80 Schläge bei 120 BPM = 40 s): Bassdrum, Hi-Hat, Oktav-Bass, Rechteck-Melodie
      spiel(b, t, q) {
        osz("sine", 130, t, 0.18, { f2: 45, laut: 0.3, ziel: jukeG }); rsch(t + q / 2, 0.04, { filter: "highpass", ff: 7000, laut: 0.05, ziel: jukeG });
        const g = [45, 45, 41, 43][Math.floor(b / 4) % 4]; [0, q / 2].forEach((d, i) => osz("sawtooth", m2f(g + (i ? 12 : 0)), t + d, q * 0.4, { laut: 0.04, filter: "lowpass", ff: 900, ziel: jukeG }));
        const mel = [76, 0, 79, 76, 81, 0, 79, 0, 76, 0, 74, 72, 74, 0, 0, 0][b % 16];
        if (mel && b >= 16) osz("square", m2f(mel), t, q * 0.8, { laut: 0.025, filter: "lowpass", ff: 2400, ziel: jukeG });
      } },
  };
  let juke = null, jukeG = null, jukeB = 0, jukeNext = 0;
  function jukebox(id) {
    if (!ac) return; const t = jetzt();
    if (!jukeG) { jukeG = ac.createGain(); jukeG.gain.value = 0; jukeG.connect(bus.musik); const h = ac.createGain(); h.gain.value = 0.2; jukeG.connect(h); h.connect(hallIn); }
    juke = id && JUKE[id] ? id : null; jukeB = 0; jukeNext = t + 0.3;
    rampe(jukeG.gain, juke ? 1 : 0, juke ? 0.8 : 1.2);
    rampe(musikRaum.gain, juke ? 0 : DORF, 1.5);   // Dorfmusik aus- bzw. wieder einblenden (in Räumen ist sie ohnehin still)
  }
  function jukeTakt() {
    if (!juke) return; const J = JUKE[juke], q = 60 / J.bpm;
    while (jukeNext < jetzt() + 1) { J.spiel(jukeB % J.schlaege, jukeNext, q); jukeB++; jukeNext += q; }
  }

  /* ---------- An/Aus, Hintergrund-Tab ---------- */
  function setzeAn(v) {
    an = v; try { localStorage.setItem(LS, an ? "an" : "aus"); } catch (e) { /* egal */ }
    knopf();
    if (!ac) return;
    if (an) { if (!document.hidden) ac.resume(); rampe(master.gain, PEGEL.master, 0.15); }
    else { rampe(master.gain, 0, 0.1); setTimeout(() => { if (!an && ac) ac.suspend(); }, 160); }
  }
  function knopf() { const b = document.getElementById("ton-knopf"); if (!b) return; b.setAttribute("aria-pressed", String(an)); b.classList.toggle("aus", !an); b.title = an ? "Ton aus (T)" : "Ton an (T)"; b.setAttribute("aria-label", an ? "Ton ausschalten" : "Ton einschalten"); }

  /* ---------- Anbindung an Rätselfeld und Oberfläche (beobachtet nur, ändert keine Fall-Logik) ---------- */
  function anbinden() {
    const $$ = (id) => document.getElementById(id);
    $$("ton-knopf") && $$("ton-knopf").addEventListener("click", () => setzeAn(!an)); knopf();
    // UI-Klick auf Knöpfe (Hinweis-Knöpfe haben einen eigenen Klang)
    addEventListener("pointerdown", (e) => { const b = e.target.closest && e.target.closest("button"); if (b && !b.disabled && !b.classList.contains("hint") && b.id !== "ton-knopf") FX.klick(); }, true);
    // Hinweis kaufen: vor dem Handler der Logik prüfen, ob der Kauf möglich ist
    $$("f-hints").addEventListener("click", (e) => { const b = e.target.closest(".hint"); if (b && !b.disabled && !b.classList.contains("open") && typeof state !== "undefined" && state.funken >= 1) FX.hinweis(); }, true);
    // Antwort: nach der Auswertung an der Rückmeldung ablesen
    $$("f-form").addEventListener("submit", () => setTimeout(() => {
      const fb = $$("f-feedback"), schloss = typeof current !== "undefined" && current && current.p && current.p.ev === "schloss";
      if (fb.classList.contains("bad")) FX.falsch(); else if (fb.classList.contains("good")) { if (schloss) FX.einrasten(); FX.richtig(); }
    }, 0));
    // Zahlenschloss: ein Klick pro getippter Ziffer
    $$("f-answer").addEventListener("input", (e) => { if (typeof current !== "undefined" && current && current.p && current.p.ev === "schloss" && /\d/.test(e.data || "")) FX.ziffer(); });
    // Beweisstück untersuchen (Rätselfeld öffnet sich): Papier
    new MutationObserver(() => { if ($$("overlay").dataset.open === "true") FX.papier(); }).observe($$("overlay"), { attributes: true, attributeFilter: ["data-open"] });
    // Stempel auf der Abschlusskarte (Animation: 0.3 s Verzögerung + 0.45 s) und auf neuen Karten der Fallwand
    new MutationObserver(() => { if ($$("pop").classList.contains("stampin")) setTimeout(FX.stempel, 700); }).observe($$("pop"), { attributes: true, attributeFilter: ["class"] });
    new MutationObserver(() => { if (!$$("view-wall").hidden && document.querySelector(".wk.neu")) setTimeout(FX.stempel, 820); }).observe($$("view-wall"), { attributes: true, attributeFilter: ["hidden"] });
    // Funke: Zähler steigt
    let alt = null; const z = $$("st-funken");
    new MutationObserver(() => { const n = parseInt(z.textContent, 10); if (alt != null && n > alt) FX.funke(); alt = n; }).observe(z, { childList: true, characterData: true, subtree: true });
    alt = parseInt(z.textContent, 10);
  }
  if (!OFFLINE) {
    document.addEventListener("visibilitychange", () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (an) ac.resume(); });
    // AudioContext erst nach der ersten Geste (Klick, Tippen, Taste)
    ["pointerdown", "keydown"].forEach((ev) => addEventListener(ev, start, true));
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", anbinden); else anbinden();
  }

  return Object.assign({ start, lage, orte, welt, dorfStart, kircheBetreten, turmGlocke, fensterGlocke, rodelTempo, jukebox, get juke() { return juke; }, JUKE_TITEL: () => Object.keys(JUKE).map((id) => ({ id, name: JUKE[id].name })), umschalten: () => setzeAn(!an), get an() { return an; }, glockenschlag: (t, l, h) => ac && glockenschlag(T0(t), l, h),
    glockenJetzt: () => { if (ac) laeuten(); },   // Runde 15: Taste G mit ?debug
    info: () => ({ kontext: ac ? ac.state : "keiner", stimmen, schleifen, an, lage: lageKey, juke, glockeIn: ac && glockeAb ? +(glockeAb - jetzt()).toFixed(1) : null, glockeN, glocke: glockenWerte(), orte: Object.keys(ORTE).filter((k) => ORTE[k].pegel > 0.01 || ORTE[k].dauer.length || ORTE[k].bis).map((k) => k + ":" + ORTE[k].pegel.toFixed(2) + (ORTE[k].dauer.length ? "*" : "") + (ORTE[k].innen ? "i" : "") + (ORTE[k].bis ? "~" : "")) }),
    pegel: () => { if (!messer) return 0; const d = new Float32Array(messer.fftSize); messer.getFloatTimeDomainData(d); let q = 0; for (const v of d) q += v * v; return +Math.sqrt(q / d.length).toFixed(4); } }, FX);
}
const Ton = tonFabrik();

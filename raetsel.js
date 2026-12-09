/* =====================================================================
   raetsel.js – Rätsel-Engine für «Das Mobiliar-Dorf» (Umbau 5.12.2026)
   11 Typen über eine Hülle: Kopfzeile «Fall n, Rätsel i von k», Titel, Beweisstück, Frage, Spielfeld/Eingabe,
   Rückmeldung, Knopf «Hinweis aufdecken (1 Funke)».
   Kein Scheitern: Ein Fehler setzt nur zurück oder lässt es noch einmal versuchen.
   Braucht aus index.html: $, esc, state, save, setFunken, norm, t, Ton, current, closeFile, Game.
   ===================================================================== */
const Raetsel = (() => {
  const A = (n) => "assets/" + n + ".png";
  const FEHLT = new Set();
  // Bilder, die noch nicht exportiert sind: nicht laden (keine 404 in der Konsole), sondern als Platzhalter zeichnen
  const NICHT_LADEN = /^$/;   // alle Grafiken werden geladen (die runner-* liegen seit 5.12.2026 in assets/)
  const BILD = {};
  function laden(name) {
    if (BILD[name]) return BILD[name];
    if (NICHT_LADEN.test(name)) { FEHLT.add(name); return (BILD[name] = Promise.resolve(null)); }
    return (BILD[name] = new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => { FEHLT.add(name); ok(null); }; im.src = A(name); }));
  }
  const platzhalter = (name, cls) => { const d = document.createElement("div"); d.className = "r-platz " + (cls || ""); d.textContent = name + ".png"; return d; };
  // <img> mit sichtbarem Platzhalter (Rechteck mit Dateiname), falls die Datei fehlt
  function bild(name, cls) {
    const im = new Image(); im.alt = ""; im.className = cls || ""; im.draggable = false;
    im.onerror = () => { FEHLT.add(name); im.replaceWith(platzhalter(name, cls)); };
    im.src = A(name); return im;
  }
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const knopf = (text, cls, fn) => { const b = el("button", "btn " + (cls || ""), esc(text)); b.type = "button"; b.addEventListener("click", fn); return b; };

  let R = null;   // laufendes Rätsel: { c, i, p, after, falschN, aufraeumen: [] }

  /* ---------- Hülle ---------- */
  function oeffnen(c, i, after) {
    schliessenAufraeumen();
    const p = c.puzzles[i];
    R = { c, i, p, after, falschN: 0, aufraeumen: [] };
    current = R;   // global (index.html): Ton und Esc lesen ihn
    lastFocus = document.activeElement;
    $("f-eyebrow").textContent = "Fall " + c.id + ", Rätsel " + (i + 1) + " von " + c.puzzles.length;
    $("f-title").textContent = p.title;
    const box = $("f-puzzle"); box.innerHTML = ""; box.className = "r-box r-" + p.typ.toLowerCase();
    $("f-feedback").textContent = ""; $("f-feedback").className = "feedback";
    $("f-answer").value = "";
    $("f-play").hidden = false; $("f-solved").hidden = true;
    const mitForm = p.typ === "EINGABE" || p.typ === "CAESAR";
    $("f-form").hidden = !mitForm;
    (TYPEN[p.typ] || TYPEN.EINGABE)(p, box);
    hinweise();
    $("overlay").dataset.open = "true"; $("overlay").scrollTop = 0; document.body.style.overflow = "hidden";
    if (mitForm) setTimeout(() => $("f-answer").focus(), 60);
  }
  function schliessenAufraeumen() { if (R) R.aufraeumen.forEach((f) => { try { f(); } catch (e) { /* egal */ } }); }
  const frage = (box, text) => box.appendChild(el("p", "ask", esc(t(text))));
  function beweis(box, name) { const f = el("figure", "evidence"); f.appendChild(bild(name, "ev-img")); box.appendChild(f); return f; }

  // Rückmeldung. art: "bad" | "good" | "" ; text optional (sonst der nächste der vier Sätze)
  function falsch(text, stumm) {
    const fb = $("f-feedback"); fb.className = "feedback bad"; fb.textContent = text || FALSCH_SAETZE[R.falschN++ % FALSCH_SAETZE.length];
    if (!stumm && Ton.falsch) Ton.falsch();
  }
  function info(text) { const fb = $("f-feedback"); fb.className = "feedback"; fb.textContent = text; }
  function geloest(mitTon) {
    if (!R || R.fertig) return; R.fertig = true;
    const { c, i, p } = R;
    state.step[c.id] = Math.max(state.step[c.id] || 0, i + 1); save();
    const fb = $("f-feedback"); fb.className = "feedback good"; fb.textContent = "Richtig!";
    if (mitTon !== false && Ton.richtig) Ton.richtig();
    setTimeout(() => {
      if (!R || R.p !== p) return;
      $("f-form").hidden = true; $("f-play").hidden = true;
      $("f-outro").innerHTML = '<p class="quote">' + esc(t(p.richtigSatz)) + "</p>";
      $("pin-btn").textContent = i + 1 < c.puzzles.length ? "Weiter" : "Fall abschliessen";
      $("f-solved").hidden = false; setTimeout(() => $("pin-btn").focus(), 60);
      if (typeof Game !== "undefined") Game.refresh();
    }, p.typ === "EINGABE" || p.typ === "CAESAR" ? 0 : 650);
  }

  /* ---------- Hinweise: ein Knopf, darunter die aufgedeckten Hinweise ---------- */
  function hinweise() {
    const key = R.c.id + "-" + R.i, n = state.hints[key] || 0, liste = $("f-hints"), b = $("f-hintbtn");
    liste.innerHTML = R.p.hints.slice(0, n).map((h) => "<li>" + esc(t(h)) + "</li>").join("");
    $("f-hintlabel").hidden = n === 0;
    const alle = n >= R.p.hints.length;
    b.hidden = alle; b.disabled = state.funken < 1;
    $("f-hintnote").textContent = !alle && state.funken < 1 ? "Keine Funken mehr. Das Rätsel bleibt lösbar." : "";
  }
  $("f-hintbtn").addEventListener("click", () => {
    if (!R || state.funken < 1) return; const key = R.c.id + "-" + R.i;
    if ((state.hints[key] || 0) >= R.p.hints.length) return;
    state.hints[key] = (state.hints[key] || 0) + 1; setFunken(state.funken - 1); if (Ton.hinweis) Ton.hinweis(); hinweise();
  });

  // Eingabe (EINGABE und CAESAR)
  $("f-form").addEventListener("submit", (e) => {
    e.preventDefault(); if (!R || R.fertig) return;
    const a = norm($("f-answer").value); if (!a) return;
    const ok = (R.p.accept || []).map(norm).includes(a);
    if (!ok) { falsch(null, true); const f = $("f-form"); f.classList.remove("shake"); void f.offsetWidth; f.classList.add("shake"); return; }
    geloest(false);   // Klang kommt über den Beobachter in audio.js (Klasse «good»)
  });
  $("pin-btn").addEventListener("click", () => { if (!R) return; const { c, i, after } = R; closeFile(); if (after) after(c, i); });

  /* ---------- Hilfen für Ziehen mit Zeiger (Maus und Touch) ---------- */
  function ziehbar(elm, beiLos, beiStart) {
    elm.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || elm.classList.contains("fest")) return;
      const kn = e.target.closest && e.target.closest("button"); if (kn && kn !== elm) return;
      e.preventDefault(); const r = elm.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const geist = elm.cloneNode(true); geist.classList.add("r-geist"); geist.style.width = r.width + "px"; geist.style.left = r.left + "px"; geist.style.top = r.top + "px"; document.body.appendChild(geist);
      elm.classList.add("r-weg"); if (beiStart) beiStart();
      let bewegt = false; const sx = e.clientX, sy = e.clientY;
      const mv = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) bewegt = true; geist.style.left = ev.clientX - dx + "px"; geist.style.top = ev.clientY - dy + "px"; };
      const up = (ev) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); geist.remove(); elm.classList.remove("r-weg");
        const unten = document.elementFromPoint(ev.clientX, ev.clientY); beiLos(unten, bewegt); };
      addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    });
  }

  /* =================================================================== TYPEN */
  const TYPEN = {};

  // EINGABE: Beweisstück, Frage, Eingabefeld. Fall 7, Rätsel 5: zusätzlich das Glockenseil.
  TYPEN.EINGABE = (p, box) => {
    beweis(box, p.assets[0]);
    if (p.seil) {
      box.appendChild(el("p", "r-aufgabe", esc(t(p.aufgabe))));
      const z = el("div", "r-zeile"); let laeutet = false;
      z.appendChild(knopf("Am Seil ziehen", "ghost", () => { if (laeutet) return; laeutet = true; if (Ton.seilzug) Ton.seilzug(); if (Ton.glockeN) Ton.glockeN(p.schlaege); info("Die Glocke schlägt. Zähl mit.");
        setTimeout(() => { laeutet = false; }, 800 + p.schlaege * (Ton.GLOCKE_TAKT || 0.9) * 1000); }));   // gesperrt, bis die Folge durch ist
      box.appendChild(z);
    }
    frage(box, p.q);
  };

  // KLICK: Stellen in einer Szene anklicken (eine oder alle)
  TYPEN.KLICK = (p, box) => {
    const [FW, FH] = p.frame, f = el("div", "r-szene"); f.style.aspectRatio = FW + " / " + FH;
    f.appendChild(bild(p.assets[0], "r-szene-bild")); box.appendChild(f); frage(box, p.q);
    const gefunden = new Set(), zaehler = p.alle ? el("p", "r-zaehler") : null;
    const zeig = () => { if (zaehler) zaehler.textContent = "Gefunden: " + gefunden.size + " von " + p.zonen.length; };
    if (zaehler) { box.appendChild(zaehler); zeig(); }
    // Zone: c (Kreis um Mitte, rad), s [x, y0, y1] (senkrechte Strecke, Abstand bis rad) oder r (Rechteck)
    const trifft = (z, x, y) => z.s ? Math.hypot(x - z.s[0], Math.max(0, z.s[1] - y, y - z.s[2])) <= z.rad : z.c ? Math.hypot(x - z.c[0], y - z.c[1]) <= z.rad : x >= z.r[0] && x <= z.r[0] + z.r[2] && y >= z.r[1] && y <= z.r[1] + z.r[3];
    const mitte = (z) => z.s ? [z.s[0], (z.s[1] + z.s[2]) / 2] : z.c ? z.c : [z.r[0] + z.r[2] / 2, z.r[1] + z.r[3] / 2];
    f.addEventListener("click", (e) => {
      if (R.fertig) return; const r = f.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * FW, y = (e.clientY - r.top) / r.height * FH;
      const k = p.zonen.findIndex((z) => trifft(z, x, y));
      if (k < 0) {
        const fa = (p.fallen || []).find((z) => trifft(z, x, y));   // Runde 3: falsche Stellen mit eigener Meldung
        if (fa) falsch(t(fa.text)); else if (p.alle) info("Da ist nichts. Such weiter."); else falsch(p.daneben ? t(p.daneben) : null);
        return;
      }
      if (gefunden.has(k)) return; gefunden.add(k);
      const [mx, my] = mitte(p.zonen[k]), rad = p.zonen[k].rad || Math.max(p.zonen[k].r[2], p.zonen[k].r[3]) / 2, m = el("span", "r-marke");
      m.style.left = (mx / FW * 100) + "%"; m.style.top = (my / FH * 100) + "%"; m.style.width = (rad * 2 / FW * 100) + "%"; m.style.height = (rad * 2 / FH * 100) + "%"; f.appendChild(m);
      if (Ton.klick) Ton.klick(); zeig();
      if (gefunden.size === p.zonen.length) geloest(); else if (p.alle) info("Gut gesehen.");
    });
  };

  // ROHR: Leitungsstücke drehen. Richtungen 0 oben, 1 rechts, 2 unten, 3 links. Kurve: links–unten, Gerade: links–rechts.
  TYPEN.ROHR = (p, box) => {
    frage(box, p.q);
    const rows = p.raster.length, cols = p.raster[0].length, rot = p.start.map((r) => r.slice());
    const g = el("div", "r-rohr"); g.style.gridTemplateColumns = "repeat(" + (cols + 2) + ", 1fr)"; box.appendChild(g);
    const zellen = [];
    for (let y = 0; y < rows; y++) {
      g.appendChild(y === p.hahnReihe ? bild("rohr-hahn", "r-rohrbild") : el("span", "r-leer"));
      zellen[y] = [];
      for (let x = 0; x < cols; x++) {
        const typ = p.raster[y][x], b = el("button", "r-rohrteil"); b.type = "button"; b.setAttribute("aria-label", "Leitungsstück Reihe " + (y + 1) + ", Spalte " + (x + 1));
        const im = bild(typ === "X" ? "rohr-gesperrt" : typ === "K" ? "rohr-kurve" : "rohr-gerade", "r-rohrbild"); b.appendChild(im);
        if (typ === "X") { b.disabled = true; b.classList.add("gesperrt"); }
        else b.addEventListener("click", () => { if (R.fertig) return; rot[y][x] = (rot[y][x] + 1) % 4; if (Ton.drehen) Ton.drehen(); zeichne(); pruefe(); });
        zellen[y][x] = b; g.appendChild(b);
      }
      g.appendChild(y === p.ablaufReihe ? bild("rohr-ablauf", "r-rohrbild") : el("span", "r-leer"));
    }
    const offen = (y, x) => { const typ = p.raster[y][x]; if (typ === "X") return []; const basis = typ === "K" ? [3, 2] : [3, 1]; return basis.map((d) => (d + rot[y][x]) % 4); };
    const zeichne = () => zellen.forEach((r, y) => r.forEach((b, x) => { const im = b.firstChild; if (im) im.style.transform = "rotate(" + rot[y][x] * 90 + "deg)"; }));
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    function weg() {   // vom Hahn (links an hahnReihe) bis zum Ablauf folgen
      let y = p.hahnReihe, x = 0, von = 3; const pfad = [];
      for (let n = 0; n < rows * cols + 1; n++) {
        if (x < 0 || y < 0 || y >= rows) return null;
        if (x >= cols) return y === p.ablaufReihe && von === 3 ? pfad : null;
        const o = offen(y, x); if (!o.includes(von)) return null;
        const raus = o.find((d) => d !== von); pfad.push([y, x]); x += DX[raus]; y += DY[raus]; von = (raus + 2) % 4;
      }
      return null;
    }
    function pruefe() {
      const pf = weg(); if (!pf) return;
      R.fertig = true; if (Ton.wasser) Ton.wasser();
      pf.forEach(([y, x], k) => setTimeout(() => zellen[y][x].classList.add("nass"), 120 * k));
      setTimeout(() => { R.fertig = false; geloest(); }, 120 * pf.length + 300);
    }
    zeichne();
  };

  // MEMORY: 8 Karten, 4 Paare
  TYPEN.MEMORY = (p, box) => {
    frage(box, p.q);
    const deck = p.karten.concat(p.karten).sort(() => Math.random() - 0.5), g = el("div", "r-memory"); box.appendChild(g);
    let offen = [], sperre = false, paare = 0;
    deck.forEach((k) => {
      const b = el("button", "r-karte"); b.type = "button"; b.setAttribute("aria-label", "Karte");
      const vorne = bild("karte-" + k, "vorne"), hinten = bild("karte-rueckseite", "hinten"); b.append(hinten, vorne);
      b.addEventListener("click", () => {
        if (sperre || R.fertig || b.classList.contains("auf")) return;
        b.classList.add("auf"); b.setAttribute("aria-label", "Karte " + k); if (Ton.klick) Ton.klick(); offen.push([b, k]);
        if (offen.length < 2) return;
        const [[b1, k1], [b2, k2]] = offen; offen = [];
        if (k1 === k2) { b1.classList.add("paar"); b2.classList.add("paar"); paare++; if (paare === p.karten.length) geloest(); else info("Ein Paar."); }
        else { sperre = true; setTimeout(() => { b1.classList.remove("auf"); b2.classList.remove("auf"); sperre = false; }, 900); }
      });
      g.appendChild(b);
    });
  };

  // REIHE: Karten ordnen (Ziehen oder Pfeile), dann prüfen
  TYPEN.REIHE = (p, box) => {
    frage(box, p.q);
    let ord = p.mischung.slice(); const liste = el("ol", "r-reihe"); box.appendChild(liste);
    function zeige() {
      liste.innerHTML = "";
      ord.forEach((k, pos) => {
        const li = el("li", "r-reihe-karte"); li.dataset.pos = pos;
        li.appendChild(el("span", "r-griff", "⋮⋮")); li.appendChild(el("span", "r-text", esc(p.karten[k])));
        const hoch = el("button", "r-pfeil", "↑"), runter = el("button", "r-pfeil", "↓"); hoch.type = runter.type = "button";
        hoch.setAttribute("aria-label", "nach oben"); runter.setAttribute("aria-label", "nach unten");
        hoch.disabled = pos === 0; runter.disabled = pos === ord.length - 1;
        hoch.addEventListener("click", () => tausch(pos, pos - 1)); runter.addEventListener("click", () => tausch(pos, pos + 1));
        li.append(hoch, runter); liste.appendChild(li);
        ziehbar(li, (unten) => { const ziel = unten && unten.closest && unten.closest(".r-reihe-karte"); if (ziel && ziel !== li) { const a = pos, b = +ziel.dataset.pos; const [x] = ord.splice(a, 1); ord.splice(b, 0, x); zeige(); } });
      });
    }
    function tausch(a, b) { if (R.fertig || b < 0 || b >= ord.length) return; [ord[a], ord[b]] = [ord[b], ord[a]]; if (Ton.klick) Ton.klick(); zeige(); }
    zeige();
    const z = el("div", "r-zeile"); z.appendChild(knopf("Prüfen", "", () => { if (R.fertig) return; if (ord.every((k, i) => k === i)) geloest(); else falsch(); })); box.appendChild(z);
  };

  // ZIEHEN: Karten auf Felder ziehen (oder antippen, dann Feld antippen)
  TYPEN.ZIEHEN = (p, box) => {
    frage(box, p.q);
    const wo = {}, felder = {}, karten = {};
    const brett = el("div", "r-ziehen r-" + (p.variante || "x")), ablage = el("div", "r-ablage"); ablage.dataset.feld = "";
    const fl = el("div", "r-felder");
    p.felder.forEach((f) => {
      const d = el("div", "r-feld"); d.dataset.feld = f.id;
      if (f.bild) d.appendChild(bild(f.bild, "r-feldbild"));
      d.appendChild(el("b", "r-feldname", esc(f.name)));
      const inhalt = el("div", "r-feldinhalt"); inhalt.dataset.feld = f.id; d.appendChild(inhalt);
      if (p.variante === "leisten") d.appendChild(el("span", "r-summe", "0 Watt"));
      felder[f.id] = { d, inhalt, f }; fl.appendChild(d);
      d.addEventListener("click", () => { if (gewaehlt) { lege(gewaehlt, f.id); } });
    });
    let gewaehlt = null;
    p.teile.forEach((tl) => {
      const k = el("div", "r-teil"); k.tabIndex = 0; k.dataset.id = tl.id;
      if (tl.bild) k.appendChild(bild(tl.bild, "r-teilbild"));
      k.appendChild(el("span", "r-teiltext", esc(tl.text)));
      if (tl.etikett) k.appendChild(el("small", "r-etikett", esc(tl.etikett)));
      karten[tl.id] = k; wo[tl.id] = ""; ablage.appendChild(k);
      ziehbar(k, (unten, bewegt) => {
        if (!bewegt) { waehle(tl.id); return; }
        const z = unten && unten.closest && unten.closest("[data-feld]"); lege(tl.id, z ? z.dataset.feld : "");
      });
      k.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); waehle(tl.id); } });
    });
    ablage.addEventListener("click", (e) => { if (gewaehlt && e.target === ablage) lege(gewaehlt, ""); });
    function waehle(id) { if (R.fertig) return; Object.values(karten).forEach((k) => k.classList.remove("gewaehlt")); gewaehlt = gewaehlt === id ? null : id; if (gewaehlt) { karten[id].classList.add("gewaehlt"); info("Jetzt ein Feld antippen."); } }
    function lege(id, feld) {
      if (R.fertig) return; gewaehlt = null; karten[id].classList.remove("gewaehlt");
      if (feld) { const f = felder[feld].f, drin = Object.keys(wo).filter((k) => wo[k] === feld && k !== id); if (f.max && drin.length >= f.max) { wo[drin[0]] = ""; ablage.appendChild(karten[drin[0]]); } }
      wo[id] = feld; (feld ? felder[feld].inhalt : ablage).appendChild(karten[id]); if (Ton.plumps) Ton.plumps(); summen(); info("");
    }
    function summen() { if (p.variante !== "leisten") return; Object.values(felder).forEach(({ d, f }) => { const s = p.teile.filter((tl) => wo[tl.id] === f.id).reduce((a, tl) => a + tl.watt, 0); const e = d.querySelector(".r-summe"); e.textContent = s + " Watt"; e.classList.toggle("zuviel", s > p.max); }); }
    brett.append(fl, ablage); box.appendChild(brett);
    const z = el("div", "r-zeile"); z.appendChild(knopf("Prüfen", "", pruefen)); box.appendChild(z);
    function pruefen() {
      if (R.fertig) return;
      if (p.variante === "leisten") {
        if (p.teile.some((tl) => !wo[tl.id])) { falsch("Es fehlen noch Geräte. Alle drei brauchen einen Platz."); return; }
        const zuviel = p.felder.filter((f) => p.teile.filter((tl) => wo[tl.id] === f.id).reduce((a, tl) => a + tl.watt, 0) > p.max);
        if (!zuviel.length) { geloest(); return; }
        zuviel.forEach((f) => p.teile.forEach((tl) => { if (wo[tl.id] === f.id) { wo[tl.id] = ""; ablage.appendChild(karten[tl.id]); } })); summen();
        falsch("Eine Leiste trägt mehr als 2300 Watt. Die Geräte darauf liegen wieder unten."); return;
      }
      const noetig = p.teile.filter((tl) => tl.ziel);
      const falschGelegt = p.teile.filter((tl) => wo[tl.id] && wo[tl.id] !== tl.ziel);
      falschGelegt.forEach((tl) => { wo[tl.id] = ""; ablage.appendChild(karten[tl.id]); });
      if (falschGelegt.length) { falsch(); return; }
      if (noetig.some((tl) => wo[tl.id] !== tl.ziel)) { falsch("Es fehlen noch Karten. Jedes Feld braucht seine Antwort."); return; }
      geloest();
    }
  };

  // SCHERBEN (Runde 4): neun Keil-Scherben aus scherben-fenster.png (1x-Frame 480×320, Datei 2x).
  // Die Risse laufen von der Mitte (240, 160) zum Rand der Glasfläche (28, 28)–(452, 292), Richtung i·40° + 17.2°.
  // Scherben starten verteilt unter und neben dem Fenster, ohne Überlappung, um 30° bis 330° gedreht.
  // Tippen ohne Ziehen dreht um 30° (Ziehen erst ab 6 px), Q/E drehen die zuletzt berührte, Mausrad dreht.
  // Einrasten nur bei Drehung 0° und höchstens 18 px Abstand; sonst wackelt die Scherbe kurz. Kein Fehlerzustand.
  TYPEN.SCHERBEN = (p, box) => {
    frage(box, p.q);
    const W = 760, H = 700, FW = 480, FH = 320, OX = (W - FW) / 2, OY = 14;
    const MX = 240, MY = 160, G = [28, 28, 452, 292], SCHRITT = Math.PI / 6, RASTER = 18, ZIEH_AB = 6;
    const cv = el("canvas", "r-cv"); cv.width = W * 2; cv.height = H * 2; cv.tabIndex = 0; cv.setAttribute("aria-label", "Scherben-Puzzle. Ziehen zum Verschieben, Tippen oder Q und E zum Drehen.");
    box.appendChild(cv); const g = cv.getContext("2d"); g.scale(2, 2);
    // Riss i trifft den Rand der Glasfläche
    const rand = (i) => { const a = (i * 40 + 17.2) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a); let t = Infinity;
      if (dx > 0) t = Math.min(t, (G[2] - MX) / dx); if (dx < 0) t = Math.min(t, (G[0] - MX) / dx); if (dy > 0) t = Math.min(t, (G[3] - MY) / dy); if (dy < 0) t = Math.min(t, (G[1] - MY) / dy);
      return [MX + dx * t, MY + dy * t]; };
    // Ecken der Glasfläche im Uhrzeigersinn (Bildkoordinaten) mit ihrem Winkel ab der Mitte
    const ecken = [[G[2], G[3]], [G[0], G[3]], [G[0], G[1]], [G[2], G[1]]].map((e) => ({ e, w: ((Math.atan2(e[1] - MY, e[0] - MX) * 180 / Math.PI) + 360) % 360 }));
    const teile = [];
    for (let i = 0; i < 9; i++) {
      const w0 = i * 40 + 17.2, w1 = w0 + 40, poly = [[MX, MY], rand(i)];
      ecken.map((k) => ({ e: k.e, w: k.w < w0 ? k.w + 360 : k.w })).filter((k) => k.w > w0 && k.w < w1).sort((a, b) => a.w - b.w).forEach((k) => poly.push(k.e));
      poly.push(rand((i + 1) % 9));
      const cx = poly.reduce((s, q) => s + q[0], 0) / poly.length, cy = poly.reduce((s, q) => s + q[1], 0) / poly.length;
      teile.push({ poly, cx, cy, dx: 0, dy: 0, rot: 0, fest: false, glanz: 0, wackel: 0 });
    }
    // Geometrie: Eckpunkte einer Scherbe im Canvas (mit Verschiebung und Drehung um den Schwerpunkt)
    const ecke = (tl, [x, y], rot) => { const r = (rot == null ? tl.rot : rot) * SCHRITT, c = Math.cos(r), s = Math.sin(r), ux = x - tl.cx, uy = y - tl.cy;
      return [OX + tl.cx + tl.dx + ux * c - uy * s, OY + tl.cy + tl.dy + ux * s + uy * c]; };
    const form = (tl) => tl.poly.map((q) => ecke(tl, q));
    const innen = (P, x, y) => { let ja = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) { const [xa, ya] = P[a], [xb, yb] = P[b]; if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) ja = !ja; } return ja; };
    // Überlappung zweier konvexer Formen (Trennachsen), mit Abstand «luft»
    const trennt = (A, B, luft) => [A, B].some((P) => P.some((q, n) => { const r = P[(n + 1) % P.length], nx = q[1] - r[1], ny = r[0] - q[0], l = Math.hypot(nx, ny) || 1;
      const pr = (Q) => Q.map(([x, y]) => (x * nx + y * ny) / l); const a = pr(A), b = pr(B); return Math.max(...a) + luft <= Math.min(...b) || Math.max(...b) + luft <= Math.min(...a); }));
    const huelle = (P) => [Math.min(...P.map((q) => q[0])), Math.min(...P.map((q) => q[1])), Math.max(...P.map((q) => q[0])), Math.max(...P.map((q) => q[1]))];
    const FENSTER = [[OX - 6, OY - 6], [OX + FW + 6, OY - 6], [OX + FW + 6, OY + FH + 6], [OX - 6, OY + FH + 6]];
    // Startlage: zufällig unter oder neben dem Fenster, ganz im Bild, ohne Überlappung (grösste Scherben zuerst)
    function verteilen() {
      const reihe = teile.slice().sort((a, b) => { const fa = huelle(a.poly), fb = huelle(b.poly); return (fb[2] - fb[0]) * (fb[3] - fb[1]) - (fa[2] - fa[0]) * (fa[3] - fa[1]); });
      for (let runde = 0; runde < 200; runde++) {
        const gesetzt = []; let ok = true;
        for (const tl of reihe) {
          let platz = false;
          for (let v = 0; v < 300 && !platz; v++) {
            tl.rot = 1 + Math.floor(Math.random() * 11);
            const zx = 8 + Math.random() * (W - 16), zy = 8 + Math.random() * (H - 16);
            tl.dx = zx - (OX + tl.cx); tl.dy = zy - (OY + tl.cy);
            const P = form(tl), h = huelle(P);
            if (h[0] < 6 || h[1] < 6 || h[2] > W - 6 || h[3] > H - 6) continue;
            if (!trennt(P, FENSTER, 0)) continue;
            if (gesetzt.some((Q) => !trennt(P, Q, 6))) continue;
            gesetzt.push(P); platz = true;
          }
          if (!platz) { ok = false; break; }
        }
        if (ok) return true;
      }
      return false;   // sollte nicht vorkommen; dann liegen die Scherben eben teilweise übereinander
    }
    const verteilt = verteilen();
    let im = null; laden(p.assets[0]).then((x) => { im = x; male(); });
    const pfad = (P) => { g.beginPath(); P.forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
    function male(jetzt) {
      jetzt = jetzt || performance.now(); let weiter = false;
      g.clearRect(0, 0, W, H);
      // Holzrahmen fest: das Bild ausserhalb der Glasfläche
      g.save(); g.beginPath(); g.rect(OX, OY, FW, FH); g.rect(OX + G[0], OY + G[1], G[2] - G[0], G[3] - G[1]); g.clip("evenodd");
      if (im) g.drawImage(im, OX, OY, FW, FH); else { g.fillStyle = "#8a5c3c"; g.fillRect(OX, OY, FW, FH); }
      g.restore();
      g.fillStyle = "rgba(255,255,255,.04)"; g.fillRect(OX + G[0], OY + G[1], G[2] - G[0], G[3] - G[1]);
      g.setLineDash([6, 6]); g.strokeStyle = "rgba(255,226,170,.28)"; g.lineWidth = 1.5; g.strokeRect(OX + G[0], OY + G[1], G[2] - G[0], G[3] - G[1]); g.setLineDash([]);
      // feste zuerst, die gezogene zuletzt
      teile.filter((tl) => tl.fest).concat(teile.filter((tl) => !tl.fest)).forEach((tl) => {
        let rot = tl.rot; if (tl.wackel > jetzt) { rot += Math.sin((tl.wackel - jetzt) / 32) * 0.12 * ((tl.wackel - jetzt) / 380); weiter = true; }
        const r = rot * SCHRITT;
        g.save(); g.translate(OX + tl.cx + tl.dx, OY + tl.cy + tl.dy); g.rotate(r); g.translate(-(OX + tl.cx), -(OY + tl.cy));
        pfad(tl.poly.map(([x, y]) => [OX + x, OY + y])); g.save(); g.clip();
        if (im) g.drawImage(im, OX, OY, FW, FH); else { g.fillStyle = "#3a4766"; g.fillRect(OX, OY, FW, FH); }
        g.restore();
        if (!tl.fest) { g.strokeStyle = tl === zuletzt ? "rgba(255,240,200,.95)" : "rgba(255,240,200,.55)"; g.lineWidth = tl === zuletzt ? 2.2 : 1.4; g.stroke(); }
        if (tl.glanz > jetzt) { const a = (tl.glanz - jetzt) / 700; g.strokeStyle = "rgba(255,236,150," + a.toFixed(2) + ")"; g.lineWidth = 4; g.shadowColor = "rgba(255,220,120,.9)"; g.shadowBlur = 14; g.stroke(); weiter = true; }
        g.restore();
      });
      if (!im) { g.fillStyle = "#f3e6c4"; g.font = "600 16px sans-serif"; g.textAlign = "center"; g.fillText(FEHLT.has(p.assets[0]) ? p.assets[0] + ".png" : "", W / 2, H - 12); }
      if (weiter && !anim) anim = requestAnimationFrame((t) => { anim = 0; male(t); });
    }
    let anim = 0; R.aufraeumen.push(() => cancelAnimationFrame(anim));
    let ziehe = null, zuletzt = null, start = null, gezogen = false, ax = 0, ay = 0;
    const punkt = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
    const oben = (x, y) => { const L = teile.filter((tl) => !tl.fest && innen(form(tl), x, y)); return L.length ? L[L.length - 1] : null; };   // oberste (zuletzt gezeichnete)
    const nachVorne = (tl) => { const n = teile.indexOf(tl); teile.splice(n, 1); teile.push(tl); };
    function pruefe(tl, ehrlich) {   // ehrlich: nach dem Loslassen; nur dann wackelt eine Scherbe mit falscher Drehung
      if (R.fertig || tl.fest) return;
      if (Math.hypot(tl.dx, tl.dy) > RASTER) return;
      if (tl.rot % 12 !== 0) { if (ehrlich) { tl.wackel = performance.now() + 380; male(); } return; }
      tl.dx = tl.dy = 0; tl.rot = 0; tl.fest = true; tl.glanz = performance.now() + 700; if (zuletzt === tl) zuletzt = null;
      if (Ton.klick) Ton.klick(); male();
      if (teile.every((t) => t.fest)) setTimeout(() => geloest(), 450);
    }
    function drehe(tl, n) { if (!tl || tl.fest || R.fertig) return; tl.rot = ((tl.rot + n) % 12 + 12) % 12; if (Ton.drehen) Ton.drehen(); else if (Ton.klick) Ton.klick(); male(); pruefe(tl, false); }
    cv.addEventListener("pointerdown", (e) => {
      if (R.fertig) return; const [x, y] = punkt(e), tl = oben(x, y); if (!tl) return;
      e.preventDefault(); nachVorne(tl); ziehe = tl; zuletzt = tl; start = [x, y]; gezogen = false; ax = x - tl.dx; ay = y - tl.dy;
      try { cv.setPointerCapture(e.pointerId); } catch (f) { /* egal */ }
      male();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!ziehe) return; const [x, y] = punkt(e);
      if (!gezogen && Math.hypot(x - start[0], y - start[1]) < ZIEH_AB) return;
      gezogen = true; ziehe.dx = x - ax; ziehe.dy = y - ay; male();
    });
    const los = () => { if (!ziehe) return; const tl = ziehe; ziehe = null; if (gezogen) pruefe(tl, true); else drehe(tl, 1); male(); };
    cv.addEventListener("pointerup", los); cv.addEventListener("pointercancel", los);
    let rad = 0;
    cv.addEventListener("wheel", (e) => { const [x, y] = punkt(e), tl = oben(x, y); if (!tl) return; e.preventDefault(); zuletzt = tl;
      rad += e.deltaY; if (Math.abs(rad) >= 40) { drehe(tl, rad > 0 ? 1 : -1); rad = 0; } }, { passive: false });
    const taste = (e) => { if (!zuletzt || R.fertig || e.target.closest && e.target.closest("input, textarea")) return; const k = e.key.toLowerCase();
      if (k === "q") { e.preventDefault(); drehe(zuletzt, -1); } else if (k === "e") { e.preventDefault(); drehe(zuletzt, 1); } };
    document.addEventListener("keydown", taste, true); R.aufraeumen.push(() => document.removeEventListener("keydown", taste, true));
    cv.style.touchAction = "none"; male();
    R.test = { teile, form, OX, OY, W, H, verteilt, trennt, FENSTER };   // nur für automatische Tests
  };

  // CAESAR: zwei Ringe, innerer Ring drehbar (Maus, Touch, Pfeiltasten), 26 Stellen
  TYPEN.CAESAR = (p, box) => {
    const reihe = el("div", "r-caesar-reihe"); box.appendChild(reihe);
    const links = el("div", "r-caesar-links"); reihe.appendChild(links);
    links.appendChild(bild(p.assets[0], "ev-img"));
    links.appendChild(el("p", "r-geheim", esc(p.geheim)));
    links.appendChild(el("p", "r-schluessel", esc(p.schluessel)));
    const sch = el("div", "r-scheibe"); sch.tabIndex = 0; sch.setAttribute("role", "slider"); sch.setAttribute("aria-label", "Innere Scheibe drehen"); sch.setAttribute("aria-valuemin", "0"); sch.setAttribute("aria-valuemax", "25");
    const aussen = bild("caesar-ring-aussen", "r-ring aussen"), innen = bild("caesar-ring-innen", "r-ring innen"), zeiger = bild("caesar-zeiger", "r-zeiger");
    sch.append(aussen, innen, zeiger);
    const rechts = el("div", "r-caesar-rechts"); rechts.appendChild(sch);
    const z = el("div", "r-zeile"); let k = 0;
    const setze = (n) => { k = ((n % 26) + 26) % 26; const im = sch.querySelector(".innen"); if (im) im.style.transform = "translate(-50%,-50%) rotate(" + (k * 360 / 26) + "deg)"; sch.setAttribute("aria-valuenow", String(k)); if (Ton.drehen) Ton.drehen(); };
    z.append(knopf("◀", "ghost", () => setze(k - 1)), knopf("▶", "ghost", () => setze(k + 1))); rechts.appendChild(z); reihe.appendChild(rechts);
    sch.addEventListener("keydown", (e) => { if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); setze(k + 1); } if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); setze(k - 1); } });
    let w0 = null, k0 = 0;
    const winkel = (e) => { const r = sch.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
    sch.addEventListener("pointerdown", (e) => { w0 = winkel(e); k0 = k; sch.setPointerCapture(e.pointerId); e.preventDefault(); });
    sch.addEventListener("pointermove", (e) => { if (w0 == null) return; let d = winkel(e) - w0; const n = Math.round(d / (Math.PI * 2 / 26)); if (((k0 + n) % 26 + 26) % 26 !== k) setze(k0 + n); });
    const los = () => { w0 = null; }; sch.addEventListener("pointerup", los); sch.addEventListener("pointercancel", los); sch.style.touchAction = "none";
    setze(0);
    frage(box, p.q);
  };

  // SIMON: Lichterfolge nachspielen, wächst von 3 auf 5
  TYPEN.SIMON = (p, box) => {
    frage(box, p.q);
    const [FW, FH] = p.frame, f = el("div", "r-szene r-simon"); f.style.aspectRatio = FW + " / " + FH; f.appendChild(bild(p.assets[0], "r-szene-bild")); box.appendChild(f);
    const lampen = p.lampen.map((l, i) => { const b = el("button", "r-lampe"); b.type = "button"; b.setAttribute("aria-label", l.name); b.style.left = (l.c[0] / FW * 100) + "%"; b.style.top = (l.c[1] / FH * 100) + "%"; b.style.setProperty("--f", l.f); f.appendChild(b); b.addEventListener("click", () => drueck(i)); return b; });
    let runde = 0, pos = 0, zeigt = false, gestartet = false; const timer = [];
    R.aufraeumen.push(() => timer.forEach(clearTimeout));
    const blink = (i, ms) => { lampen[i].classList.add("an"); if (Ton.lampe) Ton.lampe(i); timer.push(setTimeout(() => lampen[i].classList.remove("an"), ms || 420)); };
    function zeige() {
      zeigt = true; pos = 0; const n = p.runden[runde]; info("Schau zu. Folge mit " + n + " Lichtern.");
      for (let s = 0; s < n; s++) timer.push(setTimeout(() => blink(p.folge[s]), 700 + s * 650));
      timer.push(setTimeout(() => { zeigt = false; info("Jetzt du."); }, 700 + n * 650));
    }
    function drueck(i) {
      if (R.fertig || zeigt || !gestartet) return; blink(i, 260);
      if (i !== p.folge[pos]) { falsch("Das war nicht die richtige Lampe. Die Folge beginnt von vorn."); zeigt = true; timer.push(setTimeout(zeige, 1200)); return; }
      pos++;
      if (pos === p.runden[runde]) { runde++; if (runde === p.runden.length) { geloest(); return; } zeigt = true; info("Gut. Die Folge wird länger."); timer.push(setTimeout(zeige, 1100)); }
    }
    const z = el("div", "r-zeile"), start = knopf("Folge zeigen", "", () => { if (zeigt || R.fertig) return; gestartet = true; start.textContent = "Folge noch einmal zeigen"; zeige(); });
    z.appendChild(start); box.appendChild(z);
  };

  // SCHALTER: vier Schalter in der richtigen Reihenfolge umlegen; ein Fehler legt alle zurück
  TYPEN.SCHALTER = (p, box) => {
    beweis(box, p.assets[0]); frage(box, p.q);
    const reihe = el("div", "r-schalter"); box.appendChild(reihe); let n = 0; const knoepfe = {};
    p.schalter.forEach((name) => {
      const b = el("button", "r-schaltknopf"); b.type = "button"; b.setAttribute("aria-pressed", "false");
      const aus = bild("schalter-aus", "aus"), an = bild("schalter-an", "an"); b.append(aus, an, el("span", "", esc(name)));
      b.addEventListener("click", () => {
        if (R.fertig || b.classList.contains("ein") || reihe.classList.contains("zurueck")) return;
        b.classList.add("ein"); b.setAttribute("aria-pressed", "true"); if (Ton.schalter) Ton.schalter();
        if (name !== p.reihenfolge[n]) { falsch("Diese Reihenfolge stimmt nicht. Alle Schalter springen zurück."); reihe.classList.add("zurueck");
          setTimeout(() => { Object.values(knoepfe).forEach((x) => { x.classList.remove("ein"); x.setAttribute("aria-pressed", "false"); }); reihe.classList.remove("zurueck"); n = 0; }, 700); return; }
        n++; if (n === p.reihenfolge.length) { if (Ton.kirchenLicht) Ton.kirchenLicht(); geloest(false); }
      });
      knoepfe[name] = b; reihe.appendChild(b);
    });
  };

  // RUNNER: Lawinen-Fahrt (seitwärts, 7936 × 360). Kein Scheitern: Treffer setzt zum letzten Fähnchen zurück.
  TYPEN.RUNNER = (p, box) => {
    frage(box, p.q);
    const W = 760, H = 360, L = 7936, BODEN = 300, V = 300, SPRUNG = -600, G = 1500;
    const cv = el("canvas", "r-cv r-runner"); cv.width = W * 2; cv.height = H * 2; cv.tabIndex = 0; box.appendChild(cv); const g = cv.getContext("2d"); g.scale(2, 2);
    const z = el("div", "r-zeile"), startK = knopf("Los", "", starten); z.append(startK); box.appendChild(z);
    box.appendChild(el("p", "r-aufgabe", "Mit der Leertaste, dem Pfeil nach oben oder einem Tipp auf das Bild springst du über die Schneebrocken."));
    // Grafiken aus Figma: Level 1x (7936 × 360), die übrigen 2x, gezeichnet in den Spielgrössen. Fehlt eine, bleibt das Rechteck.
    const GR = {}; ["runner-level", "runner-figur", "runner-brocken-flach", "runner-brocken-hoch", "runner-faehnchen", "runner-ziel"].forEach((n) => laden(n).then((im) => { GR[n] = im; if (!raf) male(); }));
    const FAHNEN = [1600, 3200, 4800, 6400], ZIEL = 7700;
    const HIND = []; for (let x = 700, n = 0; x < ZIEL - 200; x += 380 + (n * 97) % 160, n++) { if (FAHNEN.some((f) => Math.abs(f - x) < 140)) continue; HIND.push({ x, art: ["flach", "hoch", "fall", "flach", "hoch"][n % 5], y: 0, gefallen: false }); }
    let s = null, raf = 0, last = 0;
    function reset(cp) { s = Object.assign(s || {}, { x: cp, y: 0, vy: 0, cp, schutz: 0.8, punkte: s ? s.punkte : 0, fahnen: s ? s.fahnen : new Set(), zeit: s ? s.zeit : 0, blitz: 0 }); HIND.forEach((h) => { if (h.x > cp && h.art === "fall") { h.y = 0; h.gefallen = false; } }); }
    function starten() { if (raf || R.fertig) return; reset(0); s.punkte = 0; s.fahnen = new Set(); startK.disabled = true; startK.textContent = "Läuft"; cv.focus(); last = performance.now(); raf = requestAnimationFrame(schritt); }
    const springen = () => { if (!raf) { starten(); return; } if (s.y >= 0 && s.vy === 0) { s.vy = SPRUNG; if (Ton.sprung) Ton.sprung(); } };
    const taste = (e) => { if ($("overlay").dataset.open !== "true" || !R || R.p !== p) return;
      if (e.key === " " || e.key === "ArrowUp" || e.key === "w") { e.preventDefault(); e.stopPropagation(); if (e.type === "keydown" && !e.repeat) springen(); }
    };
    addEventListener("keydown", taste, true); addEventListener("keyup", taste, true);
    cv.addEventListener("pointerdown", (e) => { e.preventDefault(); springen(); });
    R.aufraeumen.push(() => { cancelAnimationFrame(raf); raf = 0; removeEventListener("keydown", taste, true); removeEventListener("keyup", taste, true); });
    R.test = { zustand: () => s, HIND, springen };   // nur für automatische Tests
    const figur = () => ({ x: s.x, w: 28, h: 46, y: BODEN + s.y });
    const box_ = (h) => h.art === "hoch" ? [h.x, BODEN - 44, 70, 44] : h.art === "fall" ? [h.x, h.gefallen ? BODEN - 28 : BODEN - 28 + h.y, 56, 28] : [h.x, BODEN - 28, 56, 28];
    function schritt(now) {
      const dt = Math.min(0.033, (now - last) / 1000); last = now; s.zeit += dt;
      s.x += V * dt; s.vy += G * dt; s.y = Math.min(0, s.y + s.vy * dt); if (s.y === 0) s.vy = 0; s.schutz -= dt; s.blitz -= dt;
      HIND.forEach((h) => { if (h.art === "fall" && !h.gefallen && h.x - s.x < 360) { h.y += 520 * dt; if (h.y >= 0) { h.y = 0; h.gefallen = true; } } if (h.art === "fall" && !h.gefallen && h.x - s.x >= 360) h.y = -260; });
      FAHNEN.forEach((f) => { if (s.x >= f && !s.fahnen.has(f)) { s.fahnen.add(f); s.punkte++; s.cp = f; if (Ton.funke) Ton.funke(); } });
      const P = figur();
      if (s.schutz <= 0) for (const h of HIND) { const [hx, hy, hw, hh] = box_(h); if (P.x + P.w > hx + 4 && P.x < hx + hw - 4 && P.y > hy + 4 && P.y - P.h < hy + hh - 2) { if (Ton.plumps) Ton.plumps(); reset(s.cp); s.blitz = 0.6; info(s.cp ? "Getroffen. Weiter ab dem letzten Fähnchen." : "Getroffen. Noch einmal von vorn."); break; } }
      male();
      if (s.x >= ZIEL) { cancelAnimationFrame(raf); raf = 0; startK.textContent = "Geschafft"; geloest(); return; }
      raf = requestAnimationFrame(schritt);
    }
    // Zeichnen: Grafiken aus assets/runner-*.png; fehlt eine Datei, zeichnet der Code an ihrer Stelle Rechtecke
    function male() {
      const cam = s ? Math.max(0, Math.min(L - W, s.x - 180)) : 0;
      if (GR["runner-level"]) g.drawImage(GR["runner-level"], cam, 0, W, H, 0, 0, W, H); else {
      const hg = g.createLinearGradient(0, 0, 0, H); hg.addColorStop(0, "#141b33"); hg.addColorStop(1, "#2a3760"); g.fillStyle = hg; g.fillRect(0, 0, W, H);
      g.fillStyle = "rgba(255,255,255,.5)"; for (let i = 0; i < 40; i++) { const x = ((i * 173 - cam * 0.2) % W + W) % W, y = (i * 61) % 200; g.fillRect(x, y, 2, 2); }
      g.fillStyle = "#3a4766"; for (let x = -((cam * 0.5) % 300); x < W; x += 300) { g.beginPath(); g.moveTo(x, BODEN); g.lineTo(x + 150, BODEN - 120); g.lineTo(x + 300, BODEN); g.fill(); }
      g.fillStyle = "#f4f7fc"; g.fillRect(0, BODEN, W, 8); g.fillStyle = "#6a4a3a"; g.fillRect(0, BODEN + 8, W, H - BODEN - 8);   // Dachkante mit Schnee
      g.fillStyle = "#8a6a5a"; for (let x = -(cam % 40); x < W; x += 40) g.fillRect(x, BODEN + 20, 36, 10); }
      FAHNEN.forEach((f) => { const x = f - cam; if (x < -40 || x > W + 40) return; if (GR["runner-faehnchen"]) { g.globalAlpha = s && s.fahnen.has(f) ? 0.45 : 1; g.drawImage(GR["runner-faehnchen"], x, BODEN - 60, 28, 60); g.globalAlpha = 1; return; } g.fillStyle = "#c9a24a"; g.fillRect(x, BODEN - 60, 4, 60); g.fillStyle = s && s.fahnen.has(f) ? "#5ee07a" : "#D3112A"; g.beginPath(); g.moveTo(x + 4, BODEN - 60); g.lineTo(x + 34, BODEN - 50); g.lineTo(x + 4, BODEN - 40); g.fill(); });
      { const x = ZIEL - cam; if (x < W + 200 && GR["runner-ziel"]) g.drawImage(GR["runner-ziel"], x - 10, BODEN - 160, 220, 160); else if (x < W + 200) { g.fillStyle = "#8a7a6a"; g.fillRect(x, BODEN - 150, 200, 150); g.fillStyle = "#b8c0d0"; g.fillRect(x + 30, BODEN - 110, 140, 110); g.fillStyle = "#f4f7fc"; g.fillRect(x - 10, BODEN - 160, 220, 14); g.fillStyle = "#1b2646"; g.font = "700 16px sans-serif"; g.textAlign = "center"; g.fillText("Ziel", x + 100, BODEN - 120); } }
      HIND.forEach((h) => { const [hx, hy, hw, hh] = box_(h), x = hx - cam; if (x < -80 || x > W + 80) return; const gb = GR[h.art === "hoch" ? "runner-brocken-hoch" : "runner-brocken-flach"]; if (gb) { g.drawImage(gb, x, hy, hw, hh); return; } g.fillStyle = h.art === "hoch" ? "#dfe8f6" : "#f4f7fc"; g.fillRect(x, hy, hw, hh); g.strokeStyle = "#9aaccc"; g.lineWidth = 2; g.strokeRect(x, hy, hw, hh); });
      if (s) { const P = figur(), x = P.x - cam; if (!(s.schutz > 0 && Math.floor(s.schutz * 10) % 2)) { if (GR["runner-figur"]) g.drawImage(GR["runner-figur"], x, P.y - P.h, P.w, P.h); else { g.fillStyle = "#2a9d8f"; g.fillRect(x, P.y - P.h, P.w, P.h); g.fillStyle = "#ffc857"; g.fillRect(x, P.y - P.h + 10, P.w, 6); g.fillStyle = "#f0c7a6"; g.fillRect(x + 6, P.y - P.h - 14, 16, 14); } } }
      // Lawine rollt von links nach
      g.fillStyle = "rgba(244,247,252,.85)"; const lw = 50 + 10 * Math.sin((s ? s.zeit : 0) * 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(lw, 60); g.lineTo(lw - 14, 140); g.lineTo(lw + 8, 220); g.lineTo(lw - 6, BODEN); g.lineTo(0, BODEN); g.fill();
      if (s && s.blitz > 0) { g.fillStyle = "rgba(255,255,255," + s.blitz * 0.5 + ")"; g.fillRect(0, 0, W, H); }
      g.fillStyle = "rgba(10,13,30,.7)"; g.fillRect(W - 210, 10, 200, 30); g.fillStyle = "#ffe19a"; g.font = "700 15px sans-serif"; g.textAlign = "left";
      g.fillText("Fähnchen: " + (s ? s.punkte : 0) + " von " + FAHNEN.length, W - 198, 31);
      if (!s) { g.fillStyle = "rgba(10,13,30,.6)"; g.fillRect(0, 0, W, H); g.fillStyle = "#fff2d6"; g.font = "700 22px sans-serif"; g.textAlign = "center"; g.fillText("Drück «Los», dann geht es los.", W / 2, H / 2); }
    }
    male();
  };

  return { oeffnen, schliessen: schliessenAufraeumen, fehlend: () => [...FEHLT], TYPEN };
})();

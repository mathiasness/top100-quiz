/* Top 100: a party quiz on one screen. The host types each team's answer; the TV shows everything. */
(function () {
  'use strict';

  const BOARD = 100;
  const STORE = 'top100.game.v1';
  const SOUND_STORE = 'top100.sound';
  const COLORS = ['#d62839', '#1e8f50', '#2f6fdf', '#b37400', '#7b4fd6', '#d9620f', '#0f8481', '#c7337f'];
  const CATEGORIES = Array.isArray(window.CATEGORIES) ? window.CATEGORIES : [];
  const CAT = {};
  CATEGORIES.forEach(c => {
    CAT[c.id] = c;
    c.items.forEach((it, i) => {
      if (it.rank == null) it.rank = i + 1;
      if (it.value == null) it.value = it.info || '';
      if (it.note == null) it.note = '';
    });
    // A tie at #100 puts more than 100 answers inside the top 100; the board grows to fit them.
    c.size = c.items.filter(it => it.rank <= BOARD).length;
  });

  const $app = document.getElementById('app');
  const $layer = document.getElementById('layer');
  const $toast = document.getElementById('toast');
  const $confetti = document.getElementById('confetti');

  const storageOk = (() => {
    try { localStorage.setItem('top100.check', '1'); localStorage.removeItem('top100.check'); return true; }
    catch (e) { return false; }
  })();

  let S = load() || fresh();
  let soundOn = readSound();
  let busy = false;           // a reveal is on screen
  let layerKind = null;       // what the overlay shows: 'reveal', 'modal' or null
  let layerKeys = null;       // key handler while the overlay is open
  let layerClick = null;      // click handler for the reveal
  let layerOpenedAt = 0;
  let pendingTyped = '';      // answer waiting for "which one do they mean?"
  let pendingConfirm = null;  // action waiting for a yes in the confirm dialog
  let lastHit = null;         // board cell to pulse after a reveal

  // ---------- state ----------

  function fresh() {
    return {
      v: 1, title: 'New Year\'s Eve', phase: 'setup', prev: null, teams: [], nextId: 1,
      settings: { answers: 3, jokers: true }, rounds: [], adjust: [], draft: null,
    };
  }

  function load() {
    if (!storageOk) return null;
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (!s || s.v !== 1 || !Array.isArray(s.teams) || !Array.isArray(s.rounds)) return null;
      s.rounds = s.rounds.filter(r => CAT[r.cat]);
      return s;
    } catch (e) { return null; }
  }

  function save() {
    if (!storageOk) return;
    try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* storage full: keep playing */ }
  }

  function readSound() {
    try { return localStorage.getItem(SOUND_STORE) !== '0'; } catch (e) { return true; }
  }

  const round = () => S.rounds[S.rounds.length - 1] || null;
  const team = id => S.teams.find(t => t.id === id);
  const teamName = id => (team(id) || { name: 'Removed team' }).name;
  const teamColor = id => (team(id) || { color: '#555' }).color;
  const itemOf = (r, t) => (t.item == null ? null : CAT[r.cat].items[t.item]);
  const isHit = (r, t) => { const it = itemOf(r, t); return !!it && it.rank <= BOARD; };
  const mult = (r, id) => (r.double ? 2 : 1) * (r.jokers.indexOf(id) >= 0 ? 2 : 1);
  const turnPoints = (r, t) => (isHit(r, t) ? itemOf(r, t).rank * mult(r, t.team) : 0);
  const jokerUsed = id => S.rounds.some(r => r.jokers.indexOf(id) >= 0);
  const totalTurns = r => r.answers * S.teams.length;

  function roundPoints(r, id) {
    let sum = 0;
    r.turns.forEach(t => { if (t.team === id) sum += turnPoints(r, t); });
    return sum;
  }

  function score(id) {
    let sum = 0;
    S.rounds.forEach(r => { sum += roundPoints(r, id); });
    S.adjust.forEach(a => { if (a.team === id) sum += a.points; });
    return sum;
  }

  function standings() {
    return S.teams.map(t => ({ t, score: score(t.id) })).sort((a, b) => b.score - a.score);
  }

  // Teams answer in list order; each round the first team moves one place along.
  function playOrder(r) {
    const ids = S.teams.map(t => t.id);
    if (!ids.length) return [];
    const k = r.start % ids.length;
    return ids.slice(k).concat(ids.slice(0, k));
  }

  function currentTeam(r) {
    const order = playOrder(r);
    return order.length ? order[r.turns.length % order.length] : null;
  }

  function home() {
    const r = round();
    if (!S.teams.length) return 'setup';
    return r && !r.done ? 'round' : 'picker';
  }

  // ---------- matching what the host types against a list ----------

  function norm(s) {
    return String(s).toLowerCase()
      .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ß/g, 'ss')
      .replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ı/g, 'i')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ')
      .replace(/['’‘`´.]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/^the /, '');
  }

  const indexes = {};
  function indexFor(cat) {
    if (indexes[cat.id]) return indexes[cat.id];
    const full = new Map();   // whole names and aliases
    const tail = new Map();   // trailing words of names: "de bruyne", "bruyne"
    const words = [];         // every word of every name, per item
    const add = (map, key, i) => {
      if (!key) return;
      // Also without spaces, so "debruyne" and "vandijk" count as written.
      [key, key.replace(/ /g, '')].forEach(k => {
        if (!map.has(k)) map.set(k, new Set());
        map.get(k).add(i);
      });
    };
    cat.items.forEach((item, i) => {
      const w = new Set();
      [item.name].concat(item.aliases || []).forEach(n => {
        const k = norm(n);
        add(full, k, i);
        k.split(' ').forEach(x => { if (x) w.add(x); });
      });
      words[i] = w;
      if (cat.match !== 'exact') {
        const parts = norm(item.name).split(' ');
        for (let j = 1; j < parts.length; j++) {
          const k = parts.slice(j).join(' ');
          if (k.length >= 3) add(tail, k, i);
        }
      }
    });
    return (indexes[cat.id] = { full, tail, words });
  }

  // What the typed text could mean. items: candidate indexes (several = ambiguous);
  // confirm: ask the host even for one candidate, e.g. a first name on its own ("Harry").
  function lookup(cat, text) {
    const q = norm(text);
    if (!q) return { items: [], confirm: false };
    const ix = indexFor(cat);
    if (ix.full.has(q)) return { items: Array.from(ix.full.get(q)), confirm: false };
    if (cat.match !== 'exact') {
      // Surnames ("cole") plus names containing every typed word ("kevin bruyne", "harry").
      const qw = q.split(' ');
      const tail = ix.tail.get(q);
      const items = tail ? Array.from(tail) : [];
      ix.words.forEach((w, i) => {
        if (items.indexOf(i) < 0 && qw.every(x => w.has(x))) items.push(i);
      });
      if (items.length) return { items, confirm: items.length === 1 && !tail && qw.length === 1 };
    }
    // Typos. Whole names: one wrong letter from 5 letters, two from 9.
    // Surnames alone need more letters (6 and 10), so "Harry" never turns into "Barry".
    // The host always confirms a typo match: real names can be one letter apart (Hernández, Fernández).
    let best = 3;
    let found = [];
    const scan = (map, one, two) => map.forEach((set, key) => {
      const allowed = key.length >= two ? 2 : key.length >= one ? 1 : 0;
      if (!allowed) return;
      const d = distance(q, key, allowed);
      if (d > allowed || d > best) return;
      if (d < best) { best = d; found = []; }
      set.forEach(i => { if (found.indexOf(i) < 0) found.push(i); });
    });
    scan(ix.full, 5, 9);
    scan(ix.tail, 6, 10);
    return { items: found, confirm: found.length > 0, typo: found.length > 0 };
  }

  // Edit distance with swapped letters counted as one edit; gives up once it exceeds max.
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null;
    let prev = [];
    for (let j = 0; j <= b.length; j++) prev.push(j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur.push(v);
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      prev2 = prev;
      prev = cur;
    }
    return prev[b.length];
  }

  // ---------- sound (generated, so the file works offline) ----------

  let audioCtx = null;
  function audio() {
    if (!soundOn) return null;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }

  function tone(freq, start, dur, type, vol) {
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime + start;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  const sfx = {
    tick(n) { tone(220 * Math.pow(2, n / 36), 0, 0.05, 'square', 0.03); },
    hit(rank) {
      const notes = rank >= 90 ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
      notes.forEach((f, i) => tone(f, i * 0.09, 0.4, 'triangle', 0.22));
      if (rank === BOARD) [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.55 + i * 0.13, 0.6, 'triangle', 0.18));
    },
    bust() {
      tone(196, 0, 0.32, 'sawtooth', 0.14);
      tone(147, 0.3, 0.65, 'sawtooth', 0.14);
    },
    nope() {
      tone(330, 0, 0.12, 'square', 0.05);
      tone(262, 0.12, 0.2, 'square', 0.05);
    },
  };

  // ---------- helpers ----------

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, ch => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  // Shrink long names so they fit beside their number on the board.
  function sizeClass(name, value) {
    const len = name.length + (value ? value.length + 1 : 0);
    return len > 25 ? 'xxl' : len > 21 ? 'xl' : len > 17 ? 'l' : '';
  }

  // sizeClass guesses from the name's length; screens differ, so measure each name and shrink any that
  // doesn't fit its cell. Widths are read exactly: the browser cuts a name with "..." for a fraction of a pixel.
  function fitNames() {
    const names = Array.from(document.querySelectorAll('.cell .nm'));
    if (!names.length) return;
    names.forEach(el => { el.style.fontSize = ''; });
    const base = names.map(el => parseFloat(getComputedStyle(el).fontSize));
    const room = names.map(el => el.getBoundingClientRect().width);
    document.body.classList.add('measuring');                // each name at its natural one-line width
    const need = names.map(el => el.getBoundingClientRect().width);
    document.body.classList.remove('measuring');
    names.forEach((el, i) => {
      if (el.classList.contains('xxl') || need[i] <= room[i] + 0.1) return;
      el.style.fontSize = `${(base[i] * Math.max(0.6, (room[i] / need[i]) * 0.98)).toFixed(2)}px`;
    });
    // The longest names wrap onto two lines instead: shrink any that would need a third, and any name
    // taller than its cell (a big tie makes more rows, so shorter cells). + 2: rounding, not a line.
    names.forEach((el, i) => {
      const start = parseFloat(el.style.fontSize) || base[i];
      const tooBig = () => (el.classList.contains('xxl') && el.scrollHeight > el.clientHeight + 2)
        || el.getBoundingClientRect().height > el.parentElement.clientHeight + 0.5;
      for (let k = 0.94; k > 0.5 && tooBig(); k -= 0.06) el.style.fontSize = `${(start * k).toFixed(2)}px`;
    });
  }

  // Big plain numbers get a short form on the board: 5,723,363,628 -> 5.72B. Anything else is shown as written.
  function compact(value) {
    const v = String(value || '');
    const money = v.match(/^([$€£]?)(\d+)\.\d+([kMB])$/);   // $102.5M -> $103M
    if (money && Number(money[2]) >= 10) return money[1] + Math.round(parseFloat(v.slice(money[1].length))) + money[3];
    if (!/^\d{1,3}(,\d{3})+$|^\d{5,}$/.test(v)) return v;
    const n = Number(v.replace(/,/g, ''));
    const fmt = (x, d) => String(Number(x.toFixed(d)));
    if (n >= 1e9) return fmt(n / 1e9, 2) + 'B';
    if (n >= 1e6) return fmt(n / 1e6, n >= 1e8 ? 0 : 1) + 'M';
    return fmt(n / 1e3, n >= 1e5 ? 0 : 1) + 'k';
  }

  // "260 goals · England": the item's number and note, for the reveal.
  function statLine(cat, item) {
    if (!item || (!item.value && !item.note)) return '';
    const value = item.value ? `<b>${esc(item.value)}</b>${cat.unit ? ' ' + esc(cat.unit) : ''}` : '';
    return `<span class="info">${value}${value && item.note ? ' · ' : ''}${esc(item.note)}</span>`;
  }

  let toastTimer = null;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.className = 'toast';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $toast.className = 'toast hidden'; }, 3500);
  }

  function focusAnswer(select) {
    const input = document.getElementById('answer');
    if (!input) return;
    input.focus();
    if (select) input.select();
  }

  function go(phase) {
    S.phase = phase;
    save();
    render();
  }

  function commit() {
    save();
    render();
  }

  function openLayer(kind, html, onKey, onClick) {
    layerKind = kind;
    layerKeys = onKey || null;
    layerClick = onClick || null;
    layerOpenedAt = Date.now();
    $layer.innerHTML = html;
    $layer.className = 'layer';
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function closeLayer() {
    layerKind = null;
    layerKeys = null;
    layerClick = null;
    $layer.className = 'layer hidden';
    $layer.innerHTML = '';
  }

  function confirmThen(title, text, yes, fn) {
    pendingConfirm = fn;
    openLayer('modal', `
      <div class="modal">
        <h2>${esc(title)}</h2>
        <p>${esc(text)}</p>
        <div class="row">
          <button class="btn ghost" data-act="close-layer">Cancel</button>
          <button class="btn danger" data-act="confirm-yes">${esc(yes)}</button>
        </div>
      </div>`, e => { if (e.key === 'Escape') { closeLayer(); focusAnswer(); } });
  }

  function toggleFullscreen() {
    const d = document;
    const el = d.documentElement;
    try {
      const p = d.fullscreenElement || d.webkitFullscreenElement
        ? (d.exitFullscreen || d.webkitExitFullscreen).call(d)
        : (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      if (p && p.catch) p.catch(() => toast('Use the browser menu or F11 for full screen'));
    } catch (e) {
      toast('Use the browser menu or F11 for full screen');
    }
  }

  // ---------- answering ----------

  function submit(text) {
    const r = round();
    if (!r || r.done || busy || layerKind) return;
    const typed = text.trim();
    if (!typed) return;
    const found = lookup(CAT[r.cat], typed);
    if (found.items.length > 1 || found.confirm) showChoice(r, typed, found.items, found.typo);
    else commitAnswer(typed, found.items.length ? found.items[0] : null);
  }

  function commitAnswer(typed, item) {
    const r = round();
    const cat = CAT[r.cat];
    const q = norm(typed);
    const dupe = item != null
      ? r.turns.find(t => t.item === item)
      : r.turns.find(t => t.item == null && !t.skipped && norm(t.input) === q);
    if (dupe) {
      sfx.nope();
      const what = item != null ? cat.items[item].name : `"${typed}"`;
      toast(`${what} was already said by ${teamName(dupe.team)}. Try another answer.`);
      focusAnswer(true);
      return;
    }
    const turn = { team: currentTeam(r), input: typed, item };
    r.turns.push(turn);
    if (r.turns.length >= totalTurns(r)) r.done = true;
    save();
    reveal(r, turn);
  }

  function pass() {
    const r = round();
    if (!r || r.done || busy) return;
    r.turns.push({ team: currentTeam(r), input: '', item: null, skipped: true });
    if (r.turns.length >= totalTurns(r)) r.done = true;
    commit();
  }

  function undo() {
    const r = round();
    if (busy || !r || S.phase !== 'round') return;
    if (!r.turns.length) { toast('Nothing to undo in this round'); return; }
    const t = r.turns.pop();
    r.done = false;
    commit();
    toast(`Undid ${teamName(t.team)}'s ${t.skipped ? 'pass' : `answer "${t.input}"`}`);
  }

  function reveal(r, t) {
    const cat = CAT[r.cat];
    const item = itemOf(r, t);
    const rank = item ? item.rank : null;
    const hit = rank != null && rank <= BOARD;
    const m = mult(r, t.team);
    const target = hit ? rank : BOARD + 1;
    let n = 0;
    let timer = null;
    let finished = false;

    busy = true;
    openLayer('reveal', `
      <div class="reveal" style="--team:${teamColor(t.team)}">
        <div class="pill">${esc(teamName(t.team))}</div>
        <div class="answer">${esc(t.input)}</div>
        <div class="count" id="rv-count">?</div>
        <div class="result" id="rv-result"></div>
        <div class="hint" id="rv-hint">Enter skips ahead</div>
      </div>`,
      e => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
          e.preventDefault();
          if (finished) close(); else finish();
        }
      },
      () => { if (finished) close(); else finish(); });

    const $count = document.getElementById('rv-count');
    const $result = document.getElementById('rv-result');
    const $hint = document.getElementById('rv-hint');

    // Same speed whatever the answer, slowing down near 100, so the pace gives nothing away.
    const delay = k => (k <= 85 ? 32 : 32 + (k - 85) * 8);

    function step() {
      n += 1;
      $count.textContent = n;
      $count.className = 'count' + (n > BOARD ? ' over' : n > 80 ? ' hot' : '');
      sfx.tick(n);
      if (n >= target) finish();
      else timer = setTimeout(step, delay(n + 1));
    }

    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const info = statLine(cat, item);
      if (hit) {
        $count.textContent = rank;
        $count.className = 'count win';
        $result.innerHTML = `${esc(item.name)} <span class="pts">+${rank * m}</span>` +
          (m > 1 ? ` <span class="mult">×${m}</span>` : '') + info;
        sfx.hit(rank);
        if (rank >= 90) confetti(rank === BOARD ? 280 : 150);
      } else {
        $count.textContent = rank != null ? rank : '✗';
        $count.className = 'count bust';
        $result.innerHTML = item
          ? `${esc(item.name)} is #${rank}: outside the top 100, 0 points${info}`
          : 'Not in the top 100: 0 points';
        sfx.bust();
      }
      $hint.textContent = 'Press Enter to continue';
    }

    function close() {
      busy = false;
      closeLayer();
      lastHit = hit ? t.item : null;
      render();
    }

    timer = setTimeout(step, 800);
  }

  function showChoice(r, typed, items, typo) {
    const cat = CAT[r.cat];
    pendingTyped = typed;
    openLayer('modal', `
      <div class="modal">
        <h2>${items.length > 1 ? 'Which one do they mean?' : 'Do they mean this one?'}</h2>
        <p class="muted">"${esc(typed)}" ${typo ? `isn't on the list as written, but ${items.length > 1 ? 'these are' : 'this is'} close`
          : items.length > 1 ? 'matches more than one answer' : 'is only part of a name'}.</p>
        <div class="choices">
          ${items.map((i, k) => `<button class="btn ghost" data-act="choose" data-item="${i}">${
            k < 9 ? `<span class="key">${k + 1}</span>` : ''}${esc(cat.items[i].name)}</button>`).join('')}
          <button class="btn ghost" data-act="choose" data-item="none"><span class="key">0</span>Someone else (0 points)</button>
        </div>
        <div class="row"><button class="btn" data-act="close-layer">Back to typing</button></div>
      </div>`,
      e => {
        if (e.key === 'Escape') { closeLayer(); focusAnswer(true); return; }
        if (!/^[0-9]$/.test(e.key)) return;
        const k = Number(e.key);
        if (k === 0) choose('none');
        else if (k <= items.length && k <= 9) choose(items[k - 1]);
      });
  }

  function choose(item) {
    const typed = pendingTyped;
    closeLayer();
    commitAnswer(typed, item === 'none' ? null : Number(item));
  }

  function showAdjust(id) {
    openLayer('modal', `
      <form class="modal" data-form="adjust" data-team="${id}">
        <h2>Adjust ${esc(teamName(id))}</h2>
        <p class="muted">Points to add. Use a minus sign to take points away.</p>
        <input class="field" name="points" type="number" step="1" placeholder="e.g. 25 or -10" required>
        <div class="row">
          <button class="btn ghost" type="button" data-act="close-layer">Cancel</button>
          <button class="btn" type="submit">Apply</button>
        </div>
      </form>`, e => { if (e.key === 'Escape') { closeLayer(); focusAnswer(); } });
    $layer.querySelector('input').focus();
  }

  // ---------- confetti ----------

  let parts = [];
  let confettiRunning = false;
  function confetti(count) {
    const w = ($confetti.width = window.innerWidth);
    const h = ($confetti.height = window.innerHeight);
    const colors = ['#ffcc4d', '#ffe6a8', '#d9a02b', '#ffffff', '#c9d2e6', '#ff8fa0'];
    for (let i = 0; i < count; i++) {
      parts.push({
        x: w / 2 + (Math.random() - 0.5) * w * 0.4, y: h * 0.4,
        vx: (Math.random() - 0.5) * 20, vy: -Math.random() * 17 - 6,
        size: Math.random() * 6 + 4, color: colors[i % colors.length],
        angle: Math.random() * 6, spin: (Math.random() - 0.5) * 0.3, age: 0,
      });
    }
    if (!confettiRunning) {
      confettiRunning = true;
      requestAnimationFrame(confettiFrame);
    }
  }

  function confettiFrame() {
    const g = $confetti.getContext('2d');
    g.clearRect(0, 0, $confetti.width, $confetti.height);
    parts = parts.filter(p => p.y < $confetti.height + 40 && p.age < 400);
    parts.forEach(p => {
      p.age += 1;
      p.vy += 0.35;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.angle += p.spin;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.angle);
      g.fillStyle = p.color;
      g.fillRect(-p.size, -p.size / 2, p.size * 2, p.size);
      g.restore();
    });
    if (parts.length) requestAnimationFrame(confettiFrame);
    else { confettiRunning = false; g.clearRect(0, 0, $confetti.width, $confetti.height); }
  }

  // ---------- screens ----------

  function corner() {
    const inGame = S.teams.length > 0;
    return `<div class="corner">
      ${inGame && S.phase !== 'scores' ? '<button class="icon" data-act="menu-scores">Scores</button>' : ''}
      ${S.phase !== 'setup' ? '<button class="icon" data-act="menu-teams">Teams</button>' : ''}
      <button class="icon" data-act="sound">${soundOn ? 'Sound on' : 'Sound off'}</button>
      <button class="icon" data-act="fullscreen">Full screen</button>
    </div>`;
  }

  function miniStandings() {
    if (!S.rounds.length) return '';
    return `<div class="mini">${standings().map(x =>
      `<span class="chip static" style="--team:${x.t.color}">${esc(x.t.name)} <b>${x.score}</b></span>`).join('')}</div>`;
  }

  const screens = {};
  const after = {};

  screens.setup = () => {
    const inGame = S.rounds.length > 0;
    const a = S.settings.answers;
    return `
    <div class="page setup">
      ${corner()}
      <div class="brand">
        <div class="logo">TOP <span>100</span></div>
        <input class="event-title" data-field="title" value="${esc(S.title)}" maxlength="40" placeholder="Event name">
      </div>
      <div class="cols">
        <section class="card">
          <h2>Teams</h2>
          <form class="add-team" data-form="add-team">
            <input class="field" name="name" placeholder="Team name" maxlength="24" autocomplete="off">
            <button class="btn" type="submit">Add team</button>
          </form>
          <ul class="team-list">
            ${S.teams.map(t => `
              <li style="--team:${t.color}">
                <button class="swatch" data-act="color" data-team="${t.id}" title="Change colour"></button>
                <input class="field" data-field="team-name" data-team="${t.id}" value="${esc(t.name)}" maxlength="24">
                ${inGame ? `<span class="muted">${score(t.id)} pts</span>` : ''}
                <button class="icon" data-act="remove-team" data-team="${t.id}" title="Remove team">✕</button>
              </li>`).join('') || '<li class="muted">Add at least two teams. Click a colour dot to change it.</li>'}
          </ul>
        </section>
        <section class="card">
          <h2>Rules</h2>
          <div class="setting">
            <div><b>Answers per team per round</b><div class="muted">Teams take turns until each has answered this many times.</div></div>
            <div class="stepper">
              <button class="btn small ghost" data-act="answers-minus">−</button><span>${a}</span><button class="btn small ghost" data-act="answers-plus">+</button>
            </div>
          </div>
          <div class="setting">
            <div><b>Jokers</b><div class="muted">Each team can double its points in one round of its choice.</div></div>
            <button class="btn small toggle ${S.settings.jokers ? 'on' : 'ghost'}" data-act="toggle-jokers">${S.settings.jokers ? 'On' : 'Off'}</button>
          </div>
          <ul class="howto">
            <li>Points = the answer's rank. Outside the top 100 = 0.</li>
            <li>Type what the team says and press Enter. Enter again moves on.</li>
            <li>Ctrl+Z (or Undo) takes back the last answer. Click a score to adjust it.</li>
            <li>You can make any round the double-points final when you pick it.</li>
          </ul>
          <div class="actions">
            ${inGame
              ? '<button class="btn ghost" data-act="new-game">New game</button><button class="btn big" data-act="resume">Back to the game</button>'
              : `<button class="btn big" data-act="start-game" ${S.teams.length ? '' : 'disabled'}>Start game</button>`}
          </div>
          <p class="muted small">${CATEGORIES.length} ${CATEGORIES.length === 1 ? 'category' : 'categories'} loaded. ${storageOk
            ? 'The game is saved in this browser as you play.'
            : '<b>This browser is not saving the game, so avoid reloading the page mid-game.</b>'}</p>
        </section>
      </div>
    </div>`;
  };

  after.setup = () => {
    if (S.teams.length < 2) {
      const input = document.querySelector('.add-team input');
      if (input) input.focus();
    }
  };

  screens.picker = () => {
    const played = {};
    S.rounds.forEach((r, i) => { played[r.cat] = i + 1; });
    return `
    <div class="page picker">
      ${corner()}
      <header class="top"><div class="logo small">TOP <span>100</span></div><div class="event">${esc(S.title)}</div></header>
      <h1>Round ${S.rounds.length + 1}: pick a category</h1>
      <div class="cats">
        ${CATEGORIES.map(c => `
          <button class="cat ${played[c.id] ? 'played' : ''}" data-act="pick" data-cat="${esc(c.id)}">
            <span class="cat-title">${esc(c.title)}</span>
            ${c.description ? `<span class="cat-desc">${esc(c.description)}</span>` : ''}
            <span class="cat-meta">${played[c.id]
              ? `Played in round ${played[c.id]}`
              : esc([c.source, c.updated].filter(Boolean).join(' · '))}</span>
          </button>`).join('')}
      </div>
      ${miniStandings()}
    </div>`;
  };

  screens.intro = () => {
    const d = S.draft;
    const c = CAT[d.cat];
    const a = S.settings.answers;
    return `
    <div class="page intro">
      ${corner()}
      <div class="round-no">Round ${S.rounds.length + 1}${d.double ? ' · <span class="badge gold">Double points</span>' : ''}</div>
      <h1 class="big-title">${esc(c.title)}</h1>
      ${c.description ? `<p class="lead">${esc(c.description)}</p>` : ''}
      <p class="rules">Each team gives <b>${a}</b> answer${a === 1 ? '' : 's'}. Points = the answer's rank. Outside the top 100 = <b>0</b>.</p>
      ${S.settings.jokers ? `
        <div class="jokers">
          <span class="muted">Play a joker this round (double points):</span>
          ${S.teams.map(t => {
            const used = jokerUsed(t.id);
            const on = d.jokers.indexOf(t.id) >= 0;
            return `<button class="chip ${on ? 'on' : ''}" style="--team:${t.color}" data-act="toggle-joker" data-team="${t.id}" ${used ? 'disabled' : ''}>${
              esc(t.name)}${used ? ' · used' : on ? ' · JOKER' : ''}</button>`;
          }).join('')}
        </div>` : ''}
      <div class="actions">
        <button class="btn ghost" data-act="back-to-picker">Back</button>
        <button class="btn ${d.double ? 'gold' : 'ghost'}" data-act="toggle-double">${d.double ? 'Double points: on' : 'Make it the double-points final'}</button>
        <button class="btn big" data-act="start-round">Start round</button>
      </div>
    </div>`;
  };

  screens.round = () => {
    const r = round();
    const c = CAT[r.cat];
    const byItem = {};
    r.turns.forEach(t => { if (isHit(r, t)) byItem[t.item] = t; });
    const rows = Math.max(20, Math.ceil(c.size / 5));
    const cells = [];
    for (let i = 0; i < c.size; i++) {
      const t = byItem[i];
      const it = c.items[i];
      const val = compact(it.value);
      const rk = `<span class="rk">${it.rank}</span>`;
      const tier = (it.rank === BOARD ? ' gold c100' : it.rank > 80 ? ' gold' : '');
      const body = `<span class="nm ${sizeClass(it.name, val)}">${esc(it.name)}</span>` +
        (val ? `<span class="val">${esc(val)}</span>` : '');
      if (t) {
        cells.push(`<div class="cell hit${lastHit === i ? ' last' : ''}${tier}" style="--team:${teamColor(t.team)}">${rk}${body}</div>`);
      } else if (r.revealAll) {
        const delay = Math.floor(i / rows) * 120 + (i % rows) * 25;
        cells.push(`<div class="cell rest${tier}" style="animation-delay:${delay}ms">${rk}${body}</div>`);
      } else {
        cells.push(`<div class="cell${tier}">${rk}</div>`);
      }
    }
    const cur = r.done ? null : currentTeam(r);
    const misses = r.turns.filter(t => !isHit(r, t) && !t.skipped).reverse();
    return `
    <div class="round-screen">
      <header class="top">
        <div class="logo small">TOP <span>100</span></div>
        <div class="cat-name">${esc(c.title)}</div>
        ${r.double ? '<span class="badge gold">Double points</span>' : ''}
        <div class="progress">Round ${S.rounds.length} · ${r.done ? 'round over' : `answer ${r.turns.length + 1} of ${totalTurns(r)}`}</div>
        ${corner()}
      </header>
      <main class="board" style="--rows:${rows}">${cells.join('')}</main>
      <aside class="side">
        ${S.teams.map(t => {
          const rp = roundPoints(r, t.id);
          const joker = r.jokers.indexOf(t.id) >= 0;
          return `
          <div class="team${t.id === cur ? ' current' : ''}" style="--team:${t.color}">
            <div class="team-row">
              <span class="tname">${esc(t.name)}</span>
              <button class="tscore" data-act="adjust" data-team="${t.id}" title="Adjust score">${score(t.id)}</button>
            </div>
            <div class="tmeta">${rp ? `+${rp} this round` : ''}${joker ? ' <span class="badge">JOKER ×2</span>' : ''}</div>
          </div>`;
        }).join('')}
        ${misses.length ? `
          <div class="misses">
            <div class="muted">Not in the top 100</div>
            ${misses.map(t => `<div class="miss" style="--team:${teamColor(t.team)}">${esc(t.item != null
              ? `${c.items[t.item].name} (#${c.items[t.item].rank})` : t.input)}</div>`).join('')}
          </div>` : ''}
      </aside>
      <footer class="bar">
        ${r.done ? `
          <div class="over">Round over</div>
          <button class="btn ghost" data-act="undo">Undo</button>
          <button class="btn ghost" data-act="more-lap">One more lap</button>
          <button class="btn ghost" data-act="reveal-all">${r.revealAll ? 'Hide the rest' : 'Show the whole list'}</button>
          <button class="btn big" data-act="to-scores">Scores</button>` : `
          <div class="who" style="--team:${teamColor(cur)}">${esc(teamName(cur))}</div>
          <input id="answer" class="answer-input" style="--team:${teamColor(cur)}" placeholder="Type their answer, then Enter"
            autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
          <button class="btn ghost" data-act="pass" title="No answer: 0 points">Pass</button>
          ${r.turns.length
            ? '<button class="btn ghost" data-act="undo" title="Take back the last answer (Ctrl+Z)">Undo</button>'
            : '<button class="btn ghost" data-act="change-category">Change category</button>'}
          <button class="btn ghost" data-act="end-round">End round</button>`}
      </footer>
    </div>`;
  };

  after.round = () => {
    fitNames();
    const input = document.getElementById('answer');
    if (!input) return;
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submit(input.value); }
    });
    if (!layerKind) input.focus();
  };

  screens.scores = () => {
    const r = round();
    const st = standings();
    const max = Math.max(1, ...st.map(x => x.score));
    return `
    <div class="page scores">
      ${corner()}
      <h1>${S.rounds.length ? `Scores after round ${S.rounds.length}` : 'Scores'}</h1>
      <div class="bars">
        ${st.map((x, i) => {
          const rp = r ? roundPoints(r, x.t.id) : 0;
          return `
          <div class="bar-row" style="--team:${x.t.color}">
            <div class="place">${i + 1}</div>
            <div class="bar-name">${esc(x.t.name)}</div>
            <div class="bar-track"><div class="bar-fill" style="--w:${Math.max(1.5, (Math.max(0, x.score) / max) * 100)}%"></div></div>
            <div class="bar-score">${x.score}${rp ? `<small>+${rp}</small>` : ''}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="actions">
        ${S.prev
          ? '<button class="btn big" data-act="back">Back</button>'
          : '<button class="btn ghost" data-act="finish">Finish the game</button><button class="btn big" data-act="next-category">Next category</button>'}
      </div>
    </div>`;
  };

  screens.final = () => {
    const st = standings();
    const best = st.length ? st[0].score : 0;
    const winners = st.filter(x => x.score === best);
    const color = winners.length === 1 ? winners[0].t.color : 'var(--gold)';
    return `
    <div class="page final">
      ${corner()}
      <div class="crown">🏆</div>
      <div class="muted">${winners.length > 1 ? "It's a tie!" : 'The winner is'}</div>
      <h1 class="winner" style="--team:${color}">${winners.map(x => esc(x.t.name)).join(' &amp; ')}</h1>
      <div class="winner-score">${best} points</div>
      <ol class="podium">
        ${st.filter(x => winners.indexOf(x) < 0).map((x, i) => `
          <li style="--team:${x.t.color}"><span>${winners.length + i + 1}.</span> ${esc(x.t.name)} <b>${x.score}</b></li>`).join('')}
      </ol>
      <div class="actions">
        <button class="btn ghost" data-act="back-to-scores">Scores</button>
        <button class="btn ghost" data-act="new-game">New game</button>
      </div>
    </div>`;
  };

  after.final = () => confetti(320);

  function noCategories() {
    return `
    <div class="page">
      <div class="logo">TOP <span>100</span></div>
      <h1>No categories found</h1>
      <p>Put category files in the <b>categories</b> folder and run <b>python3 build.py</b>.</p>
    </div>`;
  }

  function render() {
    if (!CATEGORIES.length) { $app.innerHTML = noCategories(); return; }
    if (!S.teams.length && S.phase !== 'setup') S.phase = 'setup';
    if (S.phase === 'round' && !round()) S.phase = 'picker';
    if (S.phase === 'intro' && !(S.draft && CAT[S.draft.cat])) S.phase = 'picker';
    if (!screens[S.phase]) S.phase = 'setup';
    document.body.className = 'phase-' + S.phase;
    $app.innerHTML = screens[S.phase]();
    if (after[S.phase]) after[S.phase]();
    lastHit = null;
  }

  // ---------- actions ----------

  function resume() {
    const p = S.prev && S.prev !== 'setup' && S.prev !== 'scores' ? S.prev : home();
    S.prev = null;
    go(p);
  }

  function openFromMenu(phase) {
    if (S.phase !== 'setup' && S.phase !== 'scores') S.prev = S.phase;
    go(phase);
  }

  const act = {
    color(d) {
      const t = team(Number(d.team));
      if (!t) return;
      const used = S.teams.map(x => x.color);
      const start = COLORS.indexOf(t.color);
      for (let k = 1; k <= COLORS.length; k++) {
        const c = COLORS[(start + k) % COLORS.length];
        if (used.indexOf(c) < 0 || k === COLORS.length) { t.color = c; break; }
      }
      commit();
    },
    'remove-team'(d) {
      const id = Number(d.team);
      const remove = () => { S.teams = S.teams.filter(t => t.id !== id); closeLayer(); commit(); };
      if (S.rounds.length) confirmThen(`Remove ${teamName(id)}?`, 'Their points disappear from the scoreboard.', 'Remove', remove);
      else remove();
    },
    'answers-minus'() { S.settings.answers = Math.max(1, S.settings.answers - 1); commit(); },
    'answers-plus'() { S.settings.answers = Math.min(20, S.settings.answers + 1); commit(); },
    'toggle-jokers'() { S.settings.jokers = !S.settings.jokers; commit(); },
    'start-game'() { if (S.teams.length) go('picker'); },
    resume,
    'new-game'() {
      confirmThen('Start a new game?', 'All scores are wiped. The teams and settings stay.', 'New game', () => {
        const keep = S;
        S = fresh();
        S.title = keep.title;
        S.teams = keep.teams;
        S.nextId = keep.nextId;
        S.settings = keep.settings;
        closeLayer();
        go('setup');
      });
    },
    pick(d) { S.draft = { cat: d.cat, double: false, jokers: [] }; go('intro'); },
    'toggle-double'() { S.draft.double = !S.draft.double; commit(); },
    'toggle-joker'(d) {
      const id = Number(d.team);
      const j = S.draft.jokers;
      const k = j.indexOf(id);
      if (k >= 0) j.splice(k, 1); else j.push(id);
      commit();
    },
    'back-to-picker'() { S.draft = null; go('picker'); },
    'start-round'() {
      const d = S.draft;
      S.rounds.push({
        cat: d.cat, double: d.double, jokers: S.settings.jokers ? d.jokers.filter(id => !jokerUsed(id)) : [],
        start: S.rounds.length, answers: S.settings.answers, turns: [], done: false, revealAll: false,
      });
      S.draft = null;
      go('round');
    },
    pass,
    undo,
    'change-category'() {
      const r = round();
      if (!r || r.turns.length) return;
      S.rounds.pop();
      go('picker');
    },
    'end-round'() {
      confirmThen('End this round now?', "Teams that haven't answered yet lose their turn.", 'End round', () => {
        round().done = true;
        closeLayer();
        commit();
      });
    },
    'more-lap'() { const r = round(); r.answers += 1; r.done = false; commit(); },
    'reveal-all'() { const r = round(); r.revealAll = !r.revealAll; commit(); },
    'to-scores'() { S.prev = null; go('scores'); },
    adjust(d) { showAdjust(Number(d.team)); },
    'next-category'() { go('picker'); },
    finish() {
      confirmThen('Finish the game?', 'This shows the winner. You can still go back to the scores.', 'Finish', () => {
        closeLayer();
        go('final');
      });
    },
    back: resume,
    'back-to-scores'() { go('scores'); },
    'menu-scores'() { openFromMenu('scores'); },
    'menu-teams'() { openFromMenu('setup'); },
    sound() {
      soundOn = !soundOn;
      try { localStorage.setItem(SOUND_STORE, soundOn ? '1' : '0'); } catch (e) { /* ignore */ }
      render();
    },
    fullscreen: toggleFullscreen,
    choose(d) { choose(d.item); },
    'close-layer'() { closeLayer(); focusAnswer(true); },
    'confirm-yes'() {
      const fn = pendingConfirm;
      pendingConfirm = null;
      if (fn) fn(); else closeLayer();
    },
  };

  // ---------- wiring ----------

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = act[el.dataset.act];
    if (!fn) return;
    e.preventDefault();
    fn(el.dataset, el);
  });

  $layer.addEventListener('click', e => {
    if (layerKind === 'reveal' && layerClick && !e.target.closest('[data-act]')) layerClick();
  });

  document.addEventListener('submit', e => {
    const form = e.target;
    e.preventDefault();
    if (form.dataset.form === 'add-team') {
      const name = form.elements.name.value.trim();
      if (!name) return;
      if (S.teams.length >= COLORS.length) { toast(`At most ${COLORS.length} teams`); return; }
      const used = S.teams.map(t => t.color);
      S.teams.push({ id: S.nextId++, name, color: COLORS.find(c => used.indexOf(c) < 0) || COLORS[0] });
      commit();
      const input = document.querySelector('.add-team input');
      if (input) input.focus();
    } else if (form.dataset.form === 'adjust') {
      const id = Number(form.dataset.team);
      const points = parseInt(form.elements.points.value, 10);
      closeLayer();
      if (!isNaN(points) && points !== 0) {
        S.adjust.push({ team: id, points });
        toast(`${teamName(id)} ${points > 0 ? '+' : ''}${points}`);
      }
      commit();
    }
  });

  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.field === 'team-name') {
      const t = team(Number(el.dataset.team));
      if (t && el.value.trim()) t.name = el.value.trim();
      save();
    } else if (el.dataset.field === 'title') {
      S.title = el.value.trim() || 'New Year\'s Eve';
      save();
    }
  });

  document.addEventListener('keydown', e => {
    if (layerKind) {
      // Ignore the keypress that opened the layer (the Enter that submitted the answer).
      if (layerKeys && Date.now() - layerOpenedAt > 250) layerKeys(e);
      return;
    }
    if (S.phase === 'round' && (e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      const input = document.getElementById('answer');
      if (!input || !input.value) { e.preventDefault(); undo(); }
    }
  });

  let fitTimer = null;
  window.addEventListener('resize', () => {
    if (parts.length) { $confetti.width = window.innerWidth; $confetti.height = window.innerHeight; }
    clearTimeout(fitTimer);
    if (S.phase === 'round') fitTimer = setTimeout(fitNames, 120);
  });

  render();
})();

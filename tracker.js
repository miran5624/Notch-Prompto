/* Script <-> speech aligner. Pure logic, no DOM, works in browser and Node.
   Feed it Vosk hypotheses (partial or final); it returns how many script words are done. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScriptTracker = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STOP = new Set(('a an the of to in on at and or but is are was were be been it its that this i you he she we they ' +
    'my your our their for with as by from so if then than not do does did have has had will would can could').split(' '));

  const ONES = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen',
    'fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
  const TENS = ['', '', 'twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
  const ORD = { one:'first', two:'second', three:'third', five:'fifth', eight:'eighth', nine:'ninth', twelve:'twelfth' };

  function below1000(n) {
    const w = [];
    if (n >= 100) { w.push(ONES[Math.floor(n / 100)], 'hundred'); n %= 100; }
    if (n >= 20) { w.push(TENS[Math.floor(n / 10)]); n %= 10; if (n) w.push(ONES[n]); }
    else if (n > 0 || w.length === 0) { if (n > 0 || !w.length) w.push(ONES[n]); }
    return w;
  }
  function cardinal(n) {
    if (n === 0) return ['zero'];
    const scales = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
    let w = [];
    for (const [v, name] of scales) {
      if (n >= v) { w = w.concat(below1000(Math.floor(n / v)), name); n %= v; }
    }
    if (n > 0) w = w.concat(below1000(n));
    return w;
  }
  function yearWords(n) { // 1100-1999, 2010-2099 spoken as pairs: "twenty twenty six"
    const hi = Math.floor(n / 100), lo = n % 100;
    const w = cardinal(hi);
    if (lo === 0) return w.concat('hundred');
    if (lo < 10) return w.concat('oh', ONES[lo]);
    return w.concat(below1000(lo));
  }
  function ordinal(n) {
    const w = cardinal(n); const last = w[w.length - 1];
    w[w.length - 1] = ORD[last] || (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th');
    return w;
  }
  function numberTokenToWords(tok) {
    // handles 5, 1,200, 3.5, 2026, 50%, $20, 1st
    let t = tok.replace(/,/g, '');
    let suffix = [], prefix = [];
    if (/%$/.test(t)) { suffix.push('percent'); t = t.slice(0, -1); }
    if (/^\$/.test(t)) { suffix.push('dollars'); t = t.slice(1); }
    let m;
    if ((m = t.match(/^(\d+)(st|nd|rd|th)$/i))) return ordinal(parseInt(m[1], 10));
    if ((m = t.match(/^(\d+)\.(\d+)$/))) {
      return cardinal(parseInt(m[1], 10)).concat('point', m[2].split('').map(d => ONES[+d])).concat(suffix);
    }
    if (/^\d+$/.test(t)) {
      const n = parseInt(t, 10);
      if (t.length > 9) return t.split('').map(d => ONES[+d]);
      if (t.length === 4 && n >= 1100 && n <= 2099 && !(n >= 2000 && n < 2010) && n % 100 !== 0) return yearWords(n).concat(suffix);
      return cardinal(n).concat(suffix);
    }
    return null;
  }

  const norm = (w) => w.toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9]/g, '');
  const rawForm = (w) => w.toLowerCase().replace(/\u2019/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');

  /* Expand display words into speakable units. Each unit remembers which display word it belongs to. */
  function buildUnits(displayWords) {
    const units = []; let bracket = 0;
    displayWords.forEach((tok, wi) => {
      // stage directions in [brackets] (e.g. [slide 1], [use pointer]) are never spoken
      let clean = '';
      for (let i = 0; i < tok.length; i++) {
        const ch = tok[i];
        if (ch === '[') { bracket++; clean += ' '; continue; }
        if (ch === ']') { if (bracket > 0) bracket--; clean += ' '; continue; }
        if (bracket === 0) clean += ch;
      }
      const pieces = clean.trim().split(/[\s\-\u2013\u2014\/_]+/).filter(Boolean);
      if (!pieces.length) return;
      const spoken = [];
      for (let piece of pieces) {
        piece = piece.replace(/^[("“‘']+|[)"”’'.,;:!?]+$/g, (m) => /^[%$]/.test(m) ? m : '');
        if (piece === '&') { spoken.push('and'); continue; }
        if (piece === '+') { spoken.push('plus'); continue; }
        if (piece === '%') { spoken.push('percent'); continue; }
        const stripped = piece.replace(/[.,;:!?)"”’]+$/g, '').replace(/^[("“‘]+/, '');
        if (/\d/.test(stripped)) {
          const nums = numberTokenToWords(stripped.replace(/^\$/, '$'));
          if (nums) { spoken.push(...nums); continue; }
          // mixed letters+digits, e.g. B2B, mp3: speak digit runs digit by digit
          (stripped.match(/[a-zA-Z']+|\d/g) || []).forEach(r => spoken.push(/\d/.test(r) ? ONES[+r] : r));
          continue;
        }
        const r = rawForm(stripped); if (r) spoken.push(r);
      }
      spoken.forEach((s, i) => {
        const n = norm(s); if (!n) return;
        units.push({ n, raw: s.replace(/[^a-z']/g, '') || n, wi, last: i === spoken.length - 1 });
      });
    });
    return units;
  }

  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }
  function pkey(w) {
    let s = w.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k')
      .replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/^wh/, 'w').replace(/^kn/, 'n')
      .replace(/gh/g, '').replace(/(tion|sion)/g, 'shn');
    s = s[0] + s.slice(1).replace(/[aeiouyhw]/g, '');
    s = s.replace(/b/g, 'p').replace(/d/g, 't').replace(/g/g, 'k').replace(/v/g, 'f').replace(/(.)\1+/g, '$1');
    return s;
  }
  /* 0 = no match, 1 = exact, else fuzzy score */
  function wordScore(h, u, partialLast) {
    if (h === u) return 1;
    const L = Math.max(h.length, u.length), s = h.length >= 1 && u.length >= 1 ? 1 - lev(h, u) / L : 0;
    if (partialLast && h.length >= 3 && u.startsWith(h)) return 0.9;       // word still being spoken
    if (h.length >= 4 && u.length >= 4 && ((u.startsWith(h) && (h.length >= 5 || h.length * 2 >= u.length)) ||
      (h.startsWith(u) && (u.length >= 5 || u.length * 2 >= h.length)))) return 0.78; // split OOV word (e.g. "shiva" <-> "shivapreetham")
    if (h.length <= 2 || u.length <= 2) return 0;
    if (h.length === 3 || u.length === 3) return (h[0] === u[0] && pkey(h) === pkey(u)) ? 0.8 : 0;
    if (s >= 0.72) return s;
    if (pkey(h) === pkey(u) && h[0] === u[0]) return 0.78;
    return 0;
  }

  class Tracker {
    constructor(displayWords) {
      this.displayWords = displayWords;
      this.units = buildUnits(displayWords);
      this.pos = 0;            // next unit expected
      this.streams = {};
      this.listeners = [];
    }
    reset() { this.pos = 0; this.streams = {}; }
    setWord(wi) {              // manual jump to display word wi
      let p = this.units.findIndex(u => u.wi >= wi); if (p < 0) p = this.units.length;
      this.pos = p; this.streams = {};
    }
    get finished() { return this.pos >= this.units.length; }
    /* number of display words considered spoken (skipping bracketed stage directions) */
    get doneWords() {
      if (this.pos >= this.units.length) return this.displayWords.length;
      if (this.pos === 0) return this.units[0].wi;
      const u = this.units[this.pos - 1];
      return u.last ? this.units[this.pos].wi : u.wi;
    }
    grammar() {                 // word list for a script-locked recognizer
      return Array.from(new Set(this.units.map(u => u.raw).filter(Boolean)));
    }
    _tokens(text) {
      return (text || '').split(/\s+/).map(norm).filter(w => w && w !== 'unk');
    }
    _find(h, partialLast) {
      const U = this.units, n = U.length, pos = this.pos;
      const stop = STOP.has(h);
      const maxAhead = stop ? 2 : (h.length >= 5 ? 10 : 6);
      let best = null;
      let contentSkipped = 0;
      for (let off = 0; off <= maxAhead && pos + off < n; off++) {
        const p = pos + off;
        if (off > 0 && !STOP.has(U[p - 1].n)) contentSkipped++;
        const sc = wordScore(h, U[p].n, partialLast);
        if (!sc) continue;
        const allowed = stop ? 0 : (sc === 1 ? 2 : 1);      // short words never hop over real words; bigger jumps need a confirmed bigram
        if (contentSkipped > allowed) break;
        const eff = sc - off * 0.05;
        if (!best || eff > best.eff) best = { p, eff };
        if (sc === 1 && off === 0) break;
      }
      return best && best.eff >= 0.55 ? best.p : -1;
    }
    _exactRun(words, k, len, from, to, fuzzy = false) { // find run words[k-len+1..k] in units within [from,to)
      const U = this.units;
      for (let p = Math.max(0, from); p + len <= Math.min(U.length, to); p++) {
        let ok = true;
        for (let i = 0; i < len; i++) {
          const hw = words[k - len + 1 + i], uw = U[p + i].n;
          if (hw === uw) continue;
          if (!fuzzy || hw.length < 4 || uw.length < 4 || wordScore(hw, uw, false) < 0.78) { ok = false; break; }
        }
        if (ok) return p;
      }
      return -1;
    }
    _subseqResync(words, k, partialLast = false, missed = 0) {
      // Local in-order subsequence match across OOV/[unk] gaps (e.g. "at the [mvi] lab", "the [mvi] lab")
      const U = this.units, from = this.pos, to = Math.min(U.length, from + 20);
      const hw = words[k];
      for (let lastP = from; lastP < to; lastP++) {
        const lastOk = U[lastP].n === hw || (!partialLast && hw.length >= 4 && U[lastP].n.length >= 4 && wordScore(hw, U[lastP].n, false) >= 0.78);
        if (!lastOk) continue;
        let matched = 1;
        let contentMatched = (!STOP.has(hw) && hw.length >= 3) ? 1 : 0;
        let cursor = lastP, firstP = lastP;
        const minP = Math.max(from, lastP - 7);
        for (let wi = k - 1; wi >= Math.max(0, k - 8) && cursor > minP; wi--) {
          const w = words[wi];
          for (let p = cursor - 1; p >= minP; p--) {
            if (U[p].n === w || (w.length >= 4 && U[p].n.length >= 4 && wordScore(w, U[p].n, false) >= 0.8)) {
              matched++;
              if (!STOP.has(w) && w.length >= 3) contentMatched++;
              cursor = p;
              firstP = p;
              break;
            }
          }
        }
        if (contentMatched >= 2 || (matched >= 3 && contentMatched >= 1)) return lastP + 1;
        if (missed >= 1 && matched >= 2 && contentMatched >= 1 && lastP <= from + 10 && (lastP - firstP) <= 4) return lastP + 1;
      }
      return -1;
    }
    _resync(words, k, partialLast = false, missed = 0) {
      const content = (a) => a.filter(w => !STOP.has(w) && w.length >= 3).length;
      if (k >= 1) {                                   // jump forward on a confident bigram
        const bi = words.slice(k - 1, k + 1);
        if (content(bi) === 2) {
          const p = this._exactRun(words, k, 2, this.pos, this.pos + 150, !partialLast);
          if (p >= 0) return p + 2;
        }
        // local OOV bridge: e.g. "our project", "is titled", "start with" right after unrecognized names
        if (bi.some(w => !STOP.has(w) && w.length >= 5) && (!partialLast || words[k].length >= 5)) {
          const p = this._exactRun(words, k, 2, this.pos, this.pos + 20, false);
          if (p >= 0) return p + 2;
        }
      }
      if (k >= 2) {                                   // trigram: forward (exact or fuzzy)
        const tri = words.slice(k - 2, k + 1);
        if (content(tri) >= 1) {
          const f = this._exactRun(words, k, 3, this.pos, this.pos + 250, !partialLast);
          if (f >= 0) return f + 3;
        }
      }
      if (!partialLast || (words[k].length >= 3 && !STOP.has(words[k]))) {
        const s = this._subseqResync(words, k, partialLast, missed);
        if (s >= 0) return s;
      }
      return -1;
    }
    /* Feed one hypothesis from stream `id`. Returns true if position changed. */
    feed(id, text, isFinal) {
      if (this.finished) return false;
      const words = this._tokens(text);
      const st = this.streams[id] || (this.streams[id] = { consumed: 0, prev: [], missed: 0 });
      if (this.pos > 0 && /\bunk\b/i.test(text)) st.missed = Math.max(st.missed, 1);
      if (st.consumed > words.length) st.consumed = Math.max(0, words.length - 1);
      const before = this.pos;
      const resetMissed = () => { for (const s of Object.values(this.streams)) s.missed = 0; };
      const hist = st.prev.length ? st.prev.concat(words) : words;
      for (let k = st.consumed; k < words.length; k++) {
        const partialLast = !isFinal && k === words.length - 1;
        let p = this._find(words[k], partialLast);
        if (p >= 0) { this.pos = p + 1; st.consumed = k + 1; resetMissed(); continue; }
        // vosk sometimes splits one script word into two ("off line", "sam ran", "all right"): try joining
        if (k + 1 < words.length || isFinal) {
          const joined = words[k] + (words[k + 1] || '');
          if (words[k + 1]) {
            const pj = this._find(joined, false);
            if (pj >= 0 && wordScore(joined, this.units[pj].n, false) >= 0.75) { this.pos = pj + 1; st.consumed = k + 2; k++; resetMissed(); continue; }
          }
        }
        if (!partialLast || (words[k].length >= 3 && !STOP.has(words[k]))) {
          const hk = st.prev.length + k;
          const r = this._resync(hist, hk, partialLast, st.missed);
          if (r >= 0) { this.pos = r; st.consumed = k + 1; resetMissed(); continue; }
        }
        if (!partialLast) {
          st.consumed = k + 1;
          st.missed++;
        } else break;      // last word of a partial may still change; don't consume it yet
        if (this.finished) break;
      }
      if (isFinal) {
        st.prev = st.prev.concat(words).slice(-8);
        st.consumed = 0;
      }
      return this.pos !== before;
    }
  }
  return { Tracker, buildUnits, wordScore, norm };
});

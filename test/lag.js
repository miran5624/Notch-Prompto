const { Tracker } = require('../tracker.js'); const fs = require('fs');
const words = fs.readFileSync(__dirname + '/fixtures/script.txt','utf8').trim().split(/\s+/);
// oracle: when each script word actually finished being spoken
const o = JSON.parse(fs.readFileSync(__dirname + '/fixtures/oracle_words.json')).filter(w => w.word !== '[unk]');
const ot = new Tracker(words); const spokenAt = new Array(words.length).fill(null); let prev = 0;
for (const w of o) { ot.feed('o', w.word, true); for (let i = prev; i < ot.doneWords; i++) spokenAt[i] = w.end; prev = ot.doneWords; }
function measure(streams, label) {
  const t = new Tracker(words); const all = [];
  for (const [id, f] of Object.entries(streams)) for (const e of JSON.parse(fs.readFileSync(f))) all.push({ ...e, id });
  all.sort((a, b) => a.t - b.t);
  const doneAt = new Array(words.length).fill(null); let prevd = 0;
  for (const e of all) { t.feed(e.id, e.text, e.final); for (let i = prevd; i < t.doneWords; i++) doneAt[i] = e.t; prevd = Math.max(prevd, t.doneWords); }
  const lags = []; let early = 0, missing = 0;
  words.forEach((w, i) => { if (spokenAt[i] == null) return; if (doneAt[i] == null) { missing++; return; } const lag = doneAt[i] - spokenAt[i]; lags.push(lag); if (lag < -0.35) early++; });
  lags.sort((a, b) => a - b);
  const q = p => lags[Math.floor(p * (lags.length - 1))].toFixed(2);
  console.log(`${label}: words ${lags.length}, median lag ${q(.5)}s, p90 ${q(.9)}s, earliest ${q(0)}s, advanced >0.35s early: ${early}, never reached: ${missing}`);
}
measure({ open: __dirname + '/fixtures/events_open.json' }, 'open only  ');
measure({ lock: __dirname + '/fixtures/events_wordlist.json' }, 'locked only');
measure({ lock: __dirname + '/fixtures/events_wordlist.json', open: __dirname + '/fixtures/events_open.json' }, 'both       ');

// detail: list words advanced early by > 0.6 s
function detail(streams) {
  const t = new Tracker(words); const all = [];
  for (const [id, f] of Object.entries(streams)) for (const e of JSON.parse(fs.readFileSync(f))) all.push({ ...e, id });
  all.sort((a, b) => a.t - b.t);
  const doneAt = new Array(words.length).fill(null); let prevd = 0;
  for (const e of all) { const b = t.pos; t.feed(e.id, e.text, e.final); for (let i = prevd; i < t.doneWords; i++) doneAt[i] = { t: e.t, id: e.id, h: e.text, f: e.final }; prevd = Math.max(prevd, t.doneWords); }
  words.forEach((w, i) => { if (spokenAt[i] != null && doneAt[i] && doneAt[i].t - spokenAt[i] < -0.6) console.log(`  #${i} "${w}" spoken@${spokenAt[i].toFixed(2)} done@${doneAt[i].t} via ${doneAt[i].id}${doneAt[i].f ? ' final' : ' partial'}: "${doneAt[i].h}"`); });
}
console.log('early >0.6s (both):'); detail({ lock: __dirname + '/fixtures/events_wordlist.json', open: __dirname + '/fixtures/events_open.json' });
console.log('early >0.6s (locked):'); detail({ lock: __dirname + '/fixtures/events_wordlist.json' });

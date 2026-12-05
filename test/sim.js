const { Tracker } = require('../tracker.js');
const fs = require('fs');
function run(scriptFile, streams, label, verbose) {
  const words = fs.readFileSync(scriptFile, 'utf8').trim().split(/\s+/);
  const t = new Tracker(words);
  const all = [];
  for (const [id, file] of Object.entries(streams)) for (const e of JSON.parse(fs.readFileSync(file))) all.push({ ...e, id });
  all.sort((a, b) => a.t - b.t);
  const log = [];
  for (const e of all) { t.feed(e.id, e.text, e.final); log.push([e.t, e.id, e.final ? 'F' : 'p', t.doneWords, e.text.split(' ').slice(-4).join(' ')]); }
  if (verbose) log.filter((l, i) => i % 3 === 0).forEach(l => console.log(l.join(' | ')));
  console.log(`${label}: done ${t.doneWords}/${words.length}, finished=${t.finished}`);
  return t;
}
module.exports = { run };
if (require.main === module) {
  const S = __dirname + '/fixtures/script.txt';
  run(S, { open: __dirname + '/fixtures/events_open.json' }, 'open only   ');
  run(S, { lock: __dirname + '/fixtures/events_wordlist.json' }, 'locked only ');
  run(S, { lock: __dirname + '/fixtures/events_wordlist.json', open: __dirname + '/fixtures/events_open.json' }, 'both        ');
  console.log('--- timeline (both) ---');
  run(S, { lock: __dirname + '/fixtures/events_wordlist.json', open: __dirname + '/fixtures/events_open.json' }, 'both', true);
}

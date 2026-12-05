const { Tracker } = require('../tracker.js'); const fs = require('fs');
const words = fs.readFileSync(__dirname + '/fixtures/script.txt','utf8').trim().split(/\s+/);
function go(name, ids) {
  const t = new Tracker(words), all = [];
  for (const id of ids) for (const e of JSON.parse(fs.readFileSync(__dirname + `/fixtures/${name}_${id}.json`))) all.push({ ...e, id });
  all.sort((a, b) => a.t - b.t);
  let maxJump = 0, prev = 0;
  for (const e of all) { t.feed(e.id, e.text, e.final); maxJump = Math.max(maxJump, t.doneWords - prev); prev = t.doneWords; }
  return `${t.doneWords}/${words.length}${t.finished ? ' (finished)' : ''}, biggest single jump ${maxJump}`;
}
for (const name of ['skip', 'adlib', 'repeat', 'unrelated']) {
  console.log(name.padEnd(10), 'locked:', go(name, ['lock']).padEnd(40), '| both:', go(name, ['lock', 'open']));
}

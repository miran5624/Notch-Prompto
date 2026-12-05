const assert = require('assert');
const { Tracker } = require('../tracker.js');

const script = `
[SLIDE 1 - SMILE, RELAXED PACE]
Hello everyone, and respected Sir. Today we are presenting our Machine Learning project carried out under the guidance of Shivapreetham Sir at the MVI Lab, NIT Jamshedpur.
Our project is titled, Identifiable Hyperspectral Unmixing with Learned Decoders: When Can Endmembers Be Recovered?
[NEXT SLIDE - SLIDE 2]
I am Miran Rahman, along with my teammates Samran Ul Haque, Irfan Hashmi, and Adnan Hammad.
[PAUSE 1 SEC, THEN NEXT SLIDE - SLIDE 3]
Alright, let's start with the core problem we are trying to solve.
[PAUSE - HANDOVER]
With that problem established, I will now hand it over to [TEAMMATE NAME] to walk you through our objectives and how we solved this.
`;

// Tokenize same way overlay.html does
function tokenize(text) {
  const out = [];
  let i = 0, n = text.length;
  while (i < n) {
    if (/\s/.test(text[i])) {
      while (i < n && /\s/.test(text[i])) i++;
    } else if (text[i] === '[') {
      let d = 1, j = i + 1;
      while (j < n && d > 0) { if (text[j] === '[') d++; else if (text[j] === ']') d--; j++; }
      out.push(text.slice(i, j));
      i = j;
    } else {
      let j = i + 1;
      while (j < n && !/\s/.test(text[j]) && text[j] !== '[') j++;
      out.push(text.slice(i, j));
      i = j;
    }
  }
  return out;
}

const words = tokenize(script);

// Case 1: locked-only recognizer emitting [unk] for OOV names (Shivapreetham, MVI, NIT, Jamshedpur, Miran, Rahman, Samran, Ul, Haque, Irfan, Hashmi, Adnan, Hammad)
{
  const t = new Tracker(words);
  const lockedPartials = [
    'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of',
    'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of [unk] [unk] at the [unk] [unk] [unk] [unk] our project',
    'our project is titled [unk] [unk] [unk] with learned [unk] when can [unk] be recovered',
    'i am [unk] [unk] along with my teammates [unk] [unk] [unk] [unk] [unk] and [unk] [unk]',
    'i am [unk] [unk] along with my teammates [unk] [unk] [unk] [unk] [unk] and [unk] [unk] [unk] [unk] start with the core problem we are trying to solve',
    'with that problem established i will now hand it over to walk you through our objectives and how we solved this'
  ];
  for (const text of lockedPartials) t.feed('lock', text, false);
  t.feed('lock', lockedPartials[lockedPartials.length - 1], true);
  assert.strictEqual(t.finished, true, `locked OOV script stalled at ${t.doneWords}/${words.length}`);
}

// Case 2: open + locked ("both") with phonetic splits like "shiva preetham" and "some ran"
{
  const t = new Tracker(words);
  t.feed('lock', 'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of', true);
  const idxBeforeShiva = t.doneWords;
  t.feed('open', 'shiva rhythm sir at the envy i lab and i teach them short', false);
  assert.ok(t.doneWords > idxBeforeShiva + 1, 'should advance past Shivapreetham');
  t.feed('open', 'our project is title identifiable hyper spectral un mixing with learned decoder when can end member be recovered', true);
  t.feed('open', 'i am miran rahman along with my teammates some ran all hack if an hash me and add none ham mad', false);
  const idxAfterNames = t.doneWords;
  t.feed('open', 'all right lets start with the core problem we are trying to solve', true);
  assert.ok(t.doneWords > idxAfterNames, 'should advance past Samran Ul Haque Irfan Hashmi Adnan Hammad');
  t.feed('lock', 'with that problem established i will now hand it over to walk you through our objectives and how we solved this', true);
  assert.strictEqual(t.finished, true, `both OOV script stalled at ${t.doneWords}/${words.length}`);
}

// Case 3: immediate recovery right at "Shivapreetham Sir at the MVI Lab" even when Sir and MVI are dropped in locked mode
{
  const t = new Tracker(words);
  t.feed('lock', 'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of', true);
  const atShiva = t.doneWords;
  t.feed('lock', '[unk] at the [unk] lab', false);
  assert.ok(t.doneWords > atShiva + 3, `expected jump past Shivapreetham Sir at the MVI Lab, got ${t.doneWords} vs ${atShiva}`);
}

// Case 4: "shiva preetham" (split in open mode) immediately advances Shivapreetham
{
  const t = new Tracker(words);
  t.feed('open', 'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of', true);
  const atShiva = t.doneWords;
  t.feed('open', 'shiva preetham', false);
  assert.ok(t.doneWords > atShiva, 'expected "shiva preetham" to advance past Shivapreetham');
}

// Case 5: Utterance split across isFinal ("at the [unk]" final, then "lab") and open split ("at the m v i lab")
{
  const t = new Tracker(words);
  t.feed('lock', 'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of', true);
  const atShiva = t.doneWords;
  t.feed('lock', '[unk] at the [unk]', true);
  t.feed('lock', 'lab', false);
  assert.ok(t.doneWords > atShiva + 3, `expected cross-final "at the" + "lab" to skip Shivapreetham, got ${t.doneWords} vs ${atShiva}`);

  const t2 = new Tracker(words);
  t2.feed('open', 'hello everyone and respected sir today we are presenting our machine learning project carried out under the guidance of', true);
  t2.feed('open', 'sheila pre them at the m v i lab', false);
  assert.ok(t2.doneWords > atShiva + 3, `expected "at the m v i lab" to skip Shivapreetham + MVI, got ${t2.doneWords} vs ${atShiva}`);
}

console.log('OOV name & resync tests passed');

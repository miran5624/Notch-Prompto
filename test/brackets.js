const assert = require('assert');
const { Tracker } = require('../tracker.js');

// 1. Multi-word bracketed cues as single tokens or split tokens
{
  const words = ['[slide 1]', 'Hello', '[use pointer]', 'world', '[end]'];
  const t = new Tracker(words);
  assert.deepStrictEqual(t.grammar(), ['hello', 'world']);
  assert.strictEqual(t.doneWords, 1, 'leading bracket skipped immediately');

  t.feed('s', 'hello', true);
  assert.strictEqual(t.doneWords, 3, 'middle [use pointer] skipped after hello');
  assert.strictEqual(t.finished, false);

  t.feed('s', 'world', true);
  assert.strictEqual(t.doneWords, 5, 'trailing [end] skipped when last spoken word finishes');
  assert.strictEqual(t.finished, true);
}

// 2. Bracketed cues split across whitespace tokens
{
  const words = ['Welcome', '[slide', '1]', 'everyone', '[use', 'pointer]', 'today'];
  const t = new Tracker(words);
  assert.deepStrictEqual(t.grammar(), ['welcome', 'everyone', 'today']);
  assert.strictEqual(t.doneWords, 0);

  t.feed('s', 'welcome', true);
  assert.strictEqual(t.doneWords, 3);

  t.feed('s', 'everyone', true);
  assert.strictEqual(t.doneWords, 6);

  t.feed('s', 'today', true);
  assert.strictEqual(t.doneWords, 7);
  assert.strictEqual(t.finished, true);
}

// 3. Inline brackets touching adjacent words
{
  const words = ['Hello[pause]world', 'next[slide 2]'];
  const t = new Tracker(words);
  assert.deepStrictEqual(t.grammar(), ['hello', 'world', 'next']);
  t.feed('s', 'hello world', true);
  assert.strictEqual(t.doneWords, 1);
  t.feed('s', 'next', true);
  assert.strictEqual(t.doneWords, 2);
  assert.strictEqual(t.finished, true);
}

// 4. Only bracketed cues in script
{
  const words = ['[slide 1]', '[use pointer]'];
  const t = new Tracker(words);
  assert.deepStrictEqual(t.grammar(), []);
  assert.strictEqual(t.finished, true);
  assert.strictEqual(t.doneWords, 2);
}

console.log('bracket skipping tests passed');

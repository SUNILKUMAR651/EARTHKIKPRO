import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isRetryableRateLimitCode,
  matchChunkItemToQuestionId,
  preserveVerbatimOptions,
  resolveCorrectOptionKey,
  scoreParsedQuestionSet,
} from './mcqAccuracy.ts';

test('preserveVerbatimOptions keeps exact original PYQ options untouched when >= 2 options exist', () => {
  const input = [
    { key: 'A', text: 'अनुच्छेद 14' },
    { key: 'B', text: 'अनुच्छेद 19' },
    { key: 'C', text: 'अनुच्छेद 21' },
    { key: 'D', text: 'अनुच्छेद 32' },
  ];
  const aiModified = [
    { key: 'A', text: 'Article 14 rewritten' },
    { key: 'B', text: 'Article 19 rewritten' },
    { key: 'C', text: 'Article 21 rewritten' },
    { key: 'D', text: 'Article 32 rewritten' },
  ];
  assert.deepEqual(preserveVerbatimOptions(input, aiModified), input);
});

test('preserveVerbatimOptions fills missing options only when source was incomplete', () => {
  const partialInput = [{ key: 'A', text: 'a-2, b-1, c-4, d-3' }];
  const aiOptions = [
    { key: 'A', text: 'a-2, b-1, c-4, d-3' },
    { key: 'B', text: 'a-1, b-2, c-3, d-4' },
    { key: 'C', text: 'a-3, b-4, c-1, d-2' },
    { key: 'D', text: 'a-4, b-3, c-2, d-1' },
  ];
  assert.deepEqual(preserveVerbatimOptions(partialInput, aiOptions), aiOptions);

  const threeOpts = [
    { key: 'A', text: 'First exact' },
    { key: 'B', text: 'Second exact' },
    { key: 'C', text: 'Third exact' },
  ];
  const aiFour = [
    { key: 'A', text: 'First changed' },
    { key: 'B', text: 'Second changed' },
    { key: 'C', text: 'Third changed' },
    { key: 'D', text: 'Fourth added' },
  ];
  assert.deepEqual(preserveVerbatimOptions(threeOpts, aiFour), [
    { key: 'A', text: 'First exact' },
    { key: 'B', text: 'Second exact' },
    { key: 'C', text: 'Third exact' },
    { key: 'D', text: 'Fourth added' },
  ]);
});

test('resolveCorrectOptionKey handles prefixes, Hindi letters, and answer text fallback', () => {
  const opts = [
    { key: 'A', text: 'Earth' },
    { key: 'B', text: 'Mars' },
    { key: 'C', text: 'Jupiter' },
    { key: 'D', text: 'Venus' },
  ];
  assert.equal(resolveCorrectOptionKey('Option B', '', opts), 'B');
  assert.equal(resolveCorrectOptionKey('(C)', '', opts), 'C');
  assert.equal(resolveCorrectOptionKey('ख', '', opts), 'B');
  assert.equal(resolveCorrectOptionKey('', 'Mars', opts), 'B');
  assert.equal(resolveCorrectOptionKey('D. Venus', '', opts), 'D');
});

test('matchChunkItemToQuestionId handles numeric ID, string number, and exact-length positional fallback', () => {
  const items = [
    { questionId: 101, originalNumber: '1' },
    { questionId: 102, originalNumber: '2' },
    { questionId: 103, originalNumber: 'Q3.' },
  ];
  assert.equal(matchChunkItemToQuestionId({ question_id: 102 }, 0, items, 3), 102);
  assert.equal(matchChunkItemToQuestionId({ question_id: 'Q3' }, 0, items, 2), 103);
  assert.equal(matchChunkItemToQuestionId({}, 1, items, 3), 102);
  assert.equal(matchChunkItemToQuestionId({}, 1, items, 2), null);
});

test('isRetryableRateLimitCode recognizes both quota_exceeded and rate_limited', () => {
  assert.equal(isRetryableRateLimitCode('quota_exceeded'), true);
  assert.equal(isRetryableRateLimitCode('rate_limited'), true);
  assert.equal(isRetryableRateLimitCode('timeout'), false);
});

test('scoreParsedQuestionSet prefers complete 4-option questions over incomplete ones', () => {
  const poor = [{ options: [{ text: 'A' }] }, { options: [] }];
  const complete = [
    { options: [{ text: '1' }, { text: '2' }, { text: '3' }, { text: '4' }] },
  ];
  assert.ok(scoreParsedQuestionSet(complete) > scoreParsedQuestionSet(poor));
});

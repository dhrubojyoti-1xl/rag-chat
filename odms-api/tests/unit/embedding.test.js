import test from 'node:test';
import assert from 'node:assert/strict';
import { quantise, cosineQuantised, isEmbeddingEnabled } from '../../src/services/assistant/embedding.service.js';

test('embeddings are off by default, so no second AI vendor is required', () => {
  // The default configuration is provider "none"; the assistant must run
  // lexically rather than erroring.
  assert.equal(isEmbeddingEnabled(), false);
});

test('quantise produces one signed byte per dimension', () => {
  const buffer = quantise([1, 0, 0, 0]);
  assert.ok(Buffer.isBuffer(buffer));
  assert.equal(buffer.length, 4);
});

test('quantise normalises, so vector magnitude does not affect similarity', () => {
  const short = quantise([3, 4]);
  const long = quantise([300, 400]); // same direction, 100x the magnitude
  assert.deepEqual([...short], [...long]);
});

test('identical directions score ~1', () => {
  const a = quantise([0.2, 0.5, 0.31, 0.9]);
  const b = quantise([0.4, 1.0, 0.62, 1.8]);
  assert.ok(cosineQuantised(a, b) > 0.999);
});

test('opposite directions score ~-1', () => {
  const a = quantise([1, 2, 3]);
  const b = quantise([-1, -2, -3]);
  assert.ok(cosineQuantised(a, b) < -0.999);
});

test('orthogonal vectors score ~0', () => {
  const a = quantise([1, 0]);
  const b = quantise([0, 1]);
  assert.ok(Math.abs(cosineQuantised(a, b)) < 0.01);
});

test('int8 quantisation preserves ranking order', () => {
  // The whole point of quantising is retrieval ranking; a rounding error that
  // reordered near neighbours would silently degrade every answer.
  const query = quantise([1, 0, 0, 0, 0, 0, 0, 0]);
  const near = quantise([0.95, 0.1, 0.05, 0, 0, 0, 0, 0]);
  const mid = quantise([0.5, 0.5, 0.5, 0.2, 0, 0, 0, 0]);
  const far = quantise([0, 0.2, 0.9, 0.4, 0.1, 0, 0, 0]);

  const scores = [near, mid, far].map((v) => cosineQuantised(query, v));
  assert.ok(scores[0] > scores[1], 'near must outrank mid');
  assert.ok(scores[1] > scores[2], 'mid must outrank far');
});

test('quantisation error stays small enough for ranking', () => {
  const raw = Array.from({ length: 512 }, (_, i) => Math.sin(i) * (i % 7));
  const magnitude = Math.sqrt(raw.reduce((sum, v) => sum + v * v, 0));
  const unit = raw.map((v) => v / magnitude);

  const self = cosineQuantised(quantise(raw), quantise(unit));
  assert.ok(self > 0.9999, `a vector against its own unit form scored ${self}`);
});

test('a zero vector is rejected rather than stored', () => {
  // An all-zero vector has no direction; storing it would score 0 against
  // everything and pollute the index.
  assert.equal(quantise([0, 0, 0]), null);
  assert.equal(quantise([]), null);
  assert.equal(quantise(null), null);
  assert.equal(quantise('not a vector'), null);
});

test('cosine similarity is safe against missing or mismatched vectors', () => {
  const a = quantise([1, 2, 3]);
  // A dimension mismatch happens when the embedding model changes; it must
  // score 0 (ignored, prompting a re-index) rather than throw.
  assert.equal(cosineQuantised(a, quantise([1, 2])), 0);
  assert.equal(cosineQuantised(a, null), 0);
  assert.equal(cosineQuantised(null, a), 0);
  assert.equal(cosineQuantised(null, null), 0);
});

test('quantised values never wrap past the int8 boundary', () => {
  const buffer = quantise([1, -1, 0.999999, -0.999999]);
  const values = [...new Int8Array(buffer.buffer, buffer.byteOffset, buffer.length)];
  for (const value of values) {
    assert.ok(value >= -127 && value <= 127, `value ${value} escaped the clamped range`);
  }
});

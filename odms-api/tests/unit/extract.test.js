import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText, isExtractable, extractFromBuffer, pagesToText } from '../../src/services/assistant/extract.service.js';

test('htmlToText strips markup but keeps readable text', () => {
  const text = htmlToText('<h1>Leave Policy</h1><p>Employees get <b>25</b> days.</p>');
  assert.ok(text.includes('Leave Policy'));
  assert.ok(text.includes('25'));
  assert.ok(!text.includes('<'));
});

test('htmlToText removes scripts and styles entirely', () => {
  // Editor-authored policies are stored as HTML; script content is neither
  // readable text nor something to feed a model.
  const text = htmlToText('<p>Real text.</p><script>alert("x")</script><style>.a{color:red}</style>');
  assert.ok(text.includes('Real text.'));
  assert.ok(!text.includes('alert'));
  assert.ok(!text.includes('color:red'));
});

test('htmlToText turns block elements into paragraph breaks', () => {
  // Block boundaries are what let the chunker detect headings and paragraphs.
  const text = htmlToText('<p>One</p><p>Two</p>');
  assert.ok(text.includes('One\n\nTwo'), `got: ${JSON.stringify(text)}`);
});

test('htmlToText decodes the common entities', () => {
  assert.equal(htmlToText('<p>R&amp;D &lt;team&gt; &quot;A&quot;&nbsp;B</p>'), 'R&D <team> "A" B');
});

test('isExtractable accepts the document types the app stores', () => {
  for (const name of ['policy.pdf', 'handbook.docx', 'rates.xlsx', 'notes.txt', 'page.html', 'readme.md']) {
    assert.ok(isExtractable(name), `${name} should be extractable`);
  }
});

test('isExtractable rejects types with no readable text', () => {
  for (const name of ['scan.png', 'photo.jpg', 'bundle.zip', 'deck.pptx', 'file']) {
    assert.equal(isExtractable(name), false, `${name} should not be extractable`);
  }
});

test('extractFromBuffer reports unsupported types instead of guessing', () => {
  return extractFromBuffer(Buffer.from('binary'), 'image.png').then((result) => {
    assert.equal(result.status, 'unsupported');
    assert.deepEqual(result.pages, []);
  });
});

test('extractFromBuffer reads plain text into a single page-less entry', async () => {
  const result = await extractFromBuffer(Buffer.from('Office hours are 9am to 5pm.'), 'hours.txt');
  assert.equal(result.status, 'ok');
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].page, null, 'a text file has no page number to claim');
  assert.ok(result.pages[0].text.includes('Office hours'));
});

test('extractFromBuffer reports an empty file as empty, not as text', async () => {
  // This is the scanned-PDF case: no text is a real outcome, and the indexer
  // records it so the file is not re-downloaded every night.
  const result = await extractFromBuffer(Buffer.from('   \n  '), 'blank.txt');
  assert.equal(result.status, 'empty');
  assert.deepEqual(result.pages, []);
});

test('extractFromBuffer reads HTML through the same sanitiser', async () => {
  const result = await extractFromBuffer(Buffer.from('<p>Reimbursement claims within 30 days.</p>'), 'policy.html');
  assert.equal(result.status, 'ok');
  assert.ok(result.pages[0].text.includes('Reimbursement claims within 30 days.'));
});

test('pagesToText joins pages in order', () => {
  assert.equal(
    pagesToText([{ page: 1, text: 'First' }, { page: 2, text: 'Second' }]),
    'First\n\nSecond',
  );
  assert.equal(pagesToText([]), '');
  assert.equal(pagesToText(null), '');
});

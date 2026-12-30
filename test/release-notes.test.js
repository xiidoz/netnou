// The name and the sentences of a release in CHANGELOG.md, and the description
// of the release pull request, as the Release workflow reads and writes them
// (tools/release-notes.mjs).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { MODEL, aboutPart, buildRequest, describeRelease, nameFor, originalDescription, publishedNotes, readAnswer, readRelease, repeated, writeRelease } from '../tools/release-notes.mjs';

const COMPARE = 'https://github.com/xiidoz/netnou/compare';
const COMMIT = 'https://github.com/xiidoz/netnou/commit';
const ISSUES = 'https://github.com/xiidoz/netnou/issues';

// As release-please writes it into the release pull request.
const CHANGELOG = `# Changelog

All notable changes to Netnou, newest first.

## [0.29.0](${COMPARE}/v0.28.0...v0.29.0) (2026-11-18)


### Features

* **page:** a start without a connection shows what was open, as the page held it ([#371](${ISSUES}/371)) ([13a54f0](${COMMIT}/13a54f0)), closes [#362](${ISSUES}/362)


### Bug Fixes

* **page:** offline, the note gives the time of the data and known delays stay grey ([#368](${ISSUES}/368)) ([bdccb47](${COMMIT}/bdccb47)), closes [#361](${ISSUES}/361)

## [0.28.0](${COMPARE}/v0.27.3...v0.28.0) (2026-11-16)


### Features

* **timetable:** a bus the feed gives as a tram or U-Bahn is a bus ([#359](${ISSUES}/359)) ([7022a3d](${COMMIT}/7022a3d)), closes [#358](${ISSUES}/358)
`;

// The same, with the day taken off the heading of 0.29.0.
const UNDATED = CHANGELOG.replace(" (2026-11-18)", "");

const TEXT = 'Riders keep what they had open when the connection drops.\nKnown delays stay, in grey.';

test('a section without a name has none, and lists its pull requests, not the issues they close', () => {
  const release = readRelease(CHANGELOG, '0.29.0');
  assert.equal(release.name, '');
  assert.equal(release.text, '');
  assert.equal(release.date, '2026-11-18');
  assert.deepEqual(release.pulls, [371, 368]);
  // as it is published: without the day
  assert.equal(release.section.split('\n')[0], `## [0.29.0](${COMPARE}/v0.28.0...v0.29.0)`);
  assert.ok(release.section.endsWith('closes [#361](https://github.com/xiidoz/netnou/issues/361)'));
  assert.ok(!release.section.includes('0.28.0)'), 'the section ends before the next one');
  assert.deepEqual(readRelease(CHANGELOG, '0.28.0').pulls, [359]);
  assert.equal(readRelease(CHANGELOG, '0.27.0'), null);
});

test('a name goes behind the heading and the sentences under it, and are read back', () => {
  const named = writeRelease(CHANGELOG, '0.29.0', { name: 'The Offline Release', text: TEXT });
  const lines = named.split('\n');
  const heading = lines.findIndex(line => line.startsWith('## [0.29.0]'));
  assert.equal(lines[heading], `## [0.29.0](${COMPARE}/v0.28.0...v0.29.0) – The Offline Release`);
  assert.deepEqual(lines.slice(heading + 1, heading + 7), [
    '',
    'Riders keep what they had open when the connection drops.',
    'Known delays stay, in grey.',
    '',
    '',
    '### Features',
  ]);

  const release = readRelease(named, '0.29.0');
  assert.equal(release.name, 'The Offline Release');
  assert.equal(release.text, TEXT);
  assert.equal(release.date, '');
  assert.deepEqual(release.pulls, [371, 368]);
  assert.ok(release.section.startsWith(`## [0.29.0](${COMPARE}/v0.28.0...v0.29.0) – The Offline Release\n\n${TEXT}\n\n\n### Features`));
  // nothing else moves
  assert.equal(named.replace(' – The Offline Release', '').replace(`${TEXT}\n\n`, ''), UNDATED);
  assert.deepEqual(readRelease(named, '0.28.0'), readRelease(CHANGELOG, '0.28.0'));
});

test('a new name takes the place of the old one, and no name still takes the day off', () => {
  const named = writeRelease(CHANGELOG, '0.29.0', { name: 'The Offline Release', text: TEXT });
  const renamed = writeRelease(named, '0.29.0', { name: '  The   Tunnel Release ', text: 'One sentence.' });
  assert.deepEqual(
    { name: readRelease(renamed, '0.29.0').name, text: readRelease(renamed, '0.29.0').text },
    { name: 'The Tunnel Release', text: 'One sentence.' },
  );
  assert.equal(renamed.split('\n').filter(line => line.startsWith('## [0.29.0]')).length, 1);
  assert.equal(writeRelease(named, '0.29.0', {}), UNDATED);
  assert.equal(writeRelease(CHANGELOG, '0.29.0', { name: '', text: '' }), UNDATED);
  assert.equal(writeRelease(UNDATED, '0.29.0', {}), UNDATED);
  // only the release written loses its day
  assert.equal(readRelease(UNDATED, '0.28.0').date, '2026-11-16');
  assert.throws(() => writeRelease(CHANGELOG, '0.27.0', { name: 'X' }), /no section for 0\.27\.0/);
});

test('the sentences of a later release are not those of an older one', () => {
  const named = writeRelease(CHANGELOG, '0.28.0', { name: 'The Kinds Release', text: 'Buses are buses.' });
  assert.equal(readRelease(named, '0.29.0').text, '');
  assert.equal(readRelease(named, '0.29.0').name, '');
  assert.equal(readRelease(named, '0.28.0').text, 'Buses are buses.');
  assert.ok(named.endsWith('closes [#358](https://github.com/xiidoz/netnou/issues/358)\n'));
});

// As release-please writes the description of its pull request.
const FOOTER = 'This PR was generated with [Release Please](https://github.com/googleapis/release-please). See [documentation](https://github.com/googleapis/release-please#release-please).';
const DESCRIPTION = `:robot: I have created a release *beep* *boop*
---


${CHANGELOG.slice(CHANGELOG.indexOf('## [0.29.0]'), CHANGELOG.indexOf('## [0.28.0]')).trim()}

---
${FOOTER}`;

// What release-please takes from a merged release pull request: the version,
// and the notes it publishes the release with (PullRequestBody.parse, in its
// src/util/pull-request-body.ts).
function publishedFrom(description) {
  const lines = description.trim().replace(/\r\n/g, '\n').split('\n');
  const first = lines.indexOf('---');
  let last = lines.lastIndexOf('---');
  if (last === first) last = lines.length - 1;
  const notes = lines.slice(first + 1, last).join('\n').trim();
  return { version: /^#{2,} \[?(?<version>\d+\.\d+\.\d+[^\]]*)\]?/.exec(notes)?.groups.version, notes };
}

test('the description of the release pull request shows the release as it is published', () => {
  const release = readRelease(writeRelease(CHANGELOG, '0.29.0', { name: 'The Offline Release', text: TEXT }), '0.29.0');
  const described = describeRelease(DESCRIPTION, '0.29.0', release);
  assert.ok(described.startsWith('Merging this pull request publishes the release **v0.29.0 – The Offline Release**, with these notes:\n---\n\n\n## [0.29.0]('));
  assert.ok(!described.includes('2026-11-18'));
  // release-please still finds the version in it, and publishes the section of the changelog
  assert.deepEqual(publishedFrom(DESCRIPTION), { version: '0.29.0', notes: readRelease(CHANGELOG, '0.29.0').section.replace(')\n', ') (2026-11-18)\n') });
  assert.deepEqual(publishedFrom(described), { version: '0.29.0', notes: release.section });
  // below the notes: release-please's line, where to change the name, and release-please's description
  const footer = described.slice(described.lastIndexOf('\n---\n') + 5);
  assert.ok(footer.startsWith(`${FOOTER}\n\nThe name and the sentences come from the section of this release in the pull request's \`CHANGELOG.md\``));
  assert.match(footer, /\n<!-- release-please's own description, put back before each run of the Release workflow: [A-Za-z0-9+/=]+ -->$/);
  assert.equal(originalDescription(described), DESCRIPTION);
  assert.equal(originalDescription(DESCRIPTION), DESCRIPTION);
  // described again: the same, also from what it shows
  assert.equal(describeRelease(described, '0.29.0', release), described);
  // a later name is described from release-please's description, not from the one shown before
  const renamed = describeRelease(described, '0.29.0', { name: 'The Tunnel Release', section: release.section });
  assert.ok(renamed.startsWith('Merging this pull request publishes the release **v0.29.0 – The Tunnel Release**'));
  assert.equal(originalDescription(renamed), DESCRIPTION);
});

test('a release without a name is described by its version, and what is not release-please\'s is left as it is', () => {
  const release = readRelease(CHANGELOG, '0.29.0');
  const described = describeRelease(DESCRIPTION, '0.29.0', release);
  assert.ok(described.startsWith('Merging this pull request publishes the release **v0.29.0**, with these notes:\n'));
  assert.deepEqual(publishedFrom(described), { version: '0.29.0', notes: release.section });
  assert.equal(describeRelease('Written by hand.', '0.29.0', release), 'Written by hand.');
  assert.equal(describeRelease('', '0.29.0', release), '');
  // GitHub takes no longer description
  const long = { name: '', section: `## [0.29.0](${COMPARE}/v0.28.0...v0.29.0)\n\n${'* a change\n'.repeat(6000)}` };
  assert.equal(describeRelease(DESCRIPTION, '0.29.0', long), DESCRIPTION);
});

test('the notes on GitHub leave out the heading, which the title above them says already', () => {
  const list = `### Features\n\n* **page:** offline ([#371](${ISSUES}/371))`;
  const changes = `**All changes:** [v0.28.0...v0.29.0](${COMPARE}/v0.28.0...v0.29.0)`;
  const heading = `## [0.29.0](${COMPARE}/v0.28.0...v0.29.0)`;
  assert.equal(publishedNotes(`${heading} – The Offline Release\n\nRiders keep it.\n\n\n${list}`), `Riders keep it.\n\n\n${list}\n\n${changes}`);
  assert.equal(publishedNotes(`${heading}\n\n\n${list}\n`), `${list}\n\n${changes}`, 'without a name');
  assert.equal(publishedNotes(`#${heading} (2026-11-18)\n\n${list}`), `${list}\n\n${changes}`, 'as release-please writes it');
  assert.equal(publishedNotes('## 0.1.0 (2026-10-05)\n\n* initial public release'), '* initial public release', 'the first release has nothing to compare with');
  assert.equal(publishedNotes(`${list}\n\n${changes}`), `${list}\n\n${changes}`, 'notes without a heading stay');
});

test('what a description says about its pull request is all of it before the pictures', () => {
  const description = [
    '<!--\r\nWhat does this change?\r\n-->\r\n',
    'The card said at all times how many vehicles there are.\r\n',
    '**While all is well, the card says nothing.** When something is not, a band says it:',
    '- no delay data;\n- no connection.\n',
    '| Before | After |\n|---|---|\n| ![](https://example.org/before.webp) | ![](https://example.org/after.webp) |\n',
    '## Measured\n\n| | |\n| --- | --- |\n| Blocking time | 120 ms |\n',
    '```sh\n# a setting, not a heading\nNETNOU_SEARCH_PAGES=home\n```\n',
    '## Pictures\n\n![](https://example.org/phone.webp)\n',
    '## Checklist\n\n- [x] `npm test` passes',
  ].join('\n');
  assert.equal(aboutPart(description), [
    'The card said at all times how many vehicles there are.',
    '**While all is well, the card says nothing.** When something is not, a band says it:\n- no delay data;\n- no connection.',
    '## Measured',
    '| | |\n| --- | --- |\n| Blocking time | 120 ms |',
    '```sh\n# a setting, not a heading\nNETNOU_SEARCH_PAGES=home\n```',
  ].join('\n\n'));
  // whichever comes first ends it, and a picture in the text goes
  assert.equal(aboutPart('One.\n\n### Checklist\n\n- [x] this\n\n## Pictures'), 'One.');
  assert.equal(aboutPart('One.\n\n## Merging\n\nAfter #12.'), 'One.');
  assert.equal(aboutPart('One.\n<img src="a.webp" width="300">\nTwo.'), 'One.\n\nTwo.');
  assert.equal(aboutPart('A pull request without headings.\n\nAll of it.'), 'A pull request without headings.\n\nAll of it.');
  assert.equal(aboutPart(''), '');
});

test('the request gives Claude the list, what its pull requests are about, and the name it had', () => {
  const { section } = readRelease(CHANGELOG, '0.29.0');
  const request = buildRequest({
    version: '0.29.0',
    section,
    pulls: [{ number: 371, about: 'Riders on a train lose the connection for minutes at a time.' }, { number: 368, about: '' }],
    previous: { name: 'The Offline Release', text: 'Known delays stay.' },
  });
  assert.equal(request.model, MODEL);
  assert.equal(request.fallbacks, 'default');
  assert.equal(request.output_config.format.type, 'json_schema');
  assert.equal(request.output_config.format.schema.additionalProperties, false);
  assert.equal(request.messages.length, 1);
  const asked = request.messages[0].content;
  assert.ok(asked.startsWith('Version 0.29.0.'));
  assert.ok(asked.includes(section));
  assert.ok(asked.includes('<pull_request number="371">\nRiders on a train lose the connection for minutes at a time.\n</pull_request>'));
  assert.ok(!asked.includes('number="368"'), 'a pull request without a description is left out');
  assert.ok(asked.includes('was called "The Offline Release", with these sentences:\n\nKnown delays stay.'));
  assert.match(request.system, /"The … Release"/);

  const first = buildRequest({ version: '0.29.0', section }).messages[0].content;
  assert.ok(!first.includes('pull requests are about'));
  assert.ok(!first.includes('was called'));
});

test('Claude weighs every change, then says what the whole is, and only then names it', () => {
  const { section } = readRelease(CHANGELOG, '0.29.0');
  const { system, output_config: { format: { schema } } } = buildRequest({ version: '0.29.0', section });
  // The answer is written in the order of the schema, so the name comes last but for the sentences.
  assert.deepEqual(Object.keys(schema.properties), ['changes', 'whole', 'name', 'text']);
  assert.deepEqual(schema.required, ['changes', 'whole', 'name', 'text']);
  const change = schema.properties.changes.items;
  assert.deepEqual(change.required, ['pull_request', 'new', 'weight']);
  assert.deepEqual(change.properties.weight.enum, ['large', 'medium', 'small']);
  assert.equal(change.additionalProperties, false);
  assert.match(system, /Weigh the whole release before you name it/);
  assert.match(system, /leaving out what was there already/);
  assert.match(system, /Keep that name, exactly, only where it stands for the whole/);
});

test('a patch version is a fix, any other a release', () => {
  assert.equal(nameFor('0.35.1', 'The Every Stop Release'), 'The Every Stop Fix');
  assert.equal(nameFor('0.35.1', 'The Every Stop Fix'), 'The Every Stop Fix');
  assert.equal(nameFor('0.36.0', 'The Plan Ahead Release'), 'The Plan Ahead Release');
  assert.equal(nameFor('1.0.0', 'The Plan Ahead fix'), 'The Plan Ahead Release');
  assert.equal(nameFor('0.35.10', 'The Every Stop'), 'The Every Stop Fix');
  assert.equal(nameFor('0.36.0', 'The Release Notes Release'), 'The Release Notes Release');
  assert.equal(nameFor('0.36.0', ''), '');

  const { section } = readRelease(CHANGELOG, '0.29.0');
  const fix = buildRequest({ version: '0.29.1', section });
  assert.match(fix.system, /"The … Fix"/);
  assert.doesNotMatch(fix.system, /"The … Release"/);
  assert.match(fix.output_config.format.schema.properties.name.description, /"The … Fix"/);
  assert.match(buildRequest({ version: '0.29.0', section }).system, /"The … Release"/);
  // Fixes alone make a patch version, a feature merged after them a minor one:
  // the name it had is shown as it would now be, so that it can be kept.
  const grown = buildRequest({ version: '0.33.0', section, previous: { name: 'The Follow Fix', text: 'The map follows.' } });
  assert.ok(grown.messages[0].content.includes('was called "The Follow Release"'));

  const response = (name) => ({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ name, text: 'Every stop has them.' }) }] });
  assert.equal(readAnswer(response('The Every Stop Release'), [], '0.35.1').name, 'The Every Stop Fix');
  assert.equal(readAnswer(response('The Every Stop Fix'), [], '0.36.0').name, 'The Every Stop Release');
  assert.throws(() => readAnswer(response('Fix'), [], '0.35.1'), /name does not fit/);
  // "The Offline Fix" says no more than "The Offline Release" did
  assert.equal(repeated('The Offline Fix', [{ version: '0.29.0', name: 'The Offline Release', text: '' }])?.version, '0.29.0');
});

test('an answer is taken only whole and in shape', () => {
  const response = (json, stop = 'end_turn') => ({ type: 'message', stop_reason: stop, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: json }] });
  assert.deepEqual(
    readAnswer(response('{"name": " The  Offline Release", "text": "Riders keep what they had open.\\nKnown delays stay grey."}')),
    { name: 'The Offline Release', text: 'Riders keep what they had open. Known delays stay grey.', whole: '', changes: [] },
  );
  // what it weighed goes with it, for the log of the run, each on one line
  const weighed = readAnswer(response(JSON.stringify({ changes: [{ pull_request: 371, new: 'a start\nwithout a connection', weight: 'large' }], whole: 'The page works\noffline.', name: 'The Offline Release', text: 'Riders keep it.' })));
  assert.equal(weighed.whole, 'The page works offline.');
  assert.deepEqual(weighed.changes, [{ pull_request: 371, new: 'a start without a connection', weight: 'large' }]);
  assert.throws(() => readAnswer(response('{"name": "The Offline Release", "text": "Rid', 'max_tokens')), /stopped with "max_tokens"/);
  assert.throws(() => readAnswer({ type: 'message', stop_reason: 'refusal', content: [] }), /stopped with "refusal"/);
  assert.throws(() => readAnswer({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), /authentication_error/);
  assert.throws(() => readAnswer(response('The Offline Release')), /not JSON/);
  assert.throws(() => readAnswer(response('{"name": "", "text": "Something."}')), /name does not fit/);
  assert.throws(() => readAnswer(response(JSON.stringify({ name: 'The Offline Release', text: 'x'.repeat(601) }))), /sentences do not fit/);
});

// Released before, with their names, as the changelog holds them.
const NAMED = `# Changelog

## [0.31.0](${COMPARE}/v0.30.0...v0.31.0) – The Language Release


### Features

* **i18n:** the page in Arabic, Hebrew, Persian and Urdu ([#403](${ISSUES}/403)) ([3d16c17](${COMMIT}/3d16c17))

## [0.30.0](${COMPARE}/v0.29.0...v0.30.0) – The European Languages Release

Riders can read the page in 35 languages.


### Features

* **i18n:** 35 languages ([#387](${ISSUES}/387)) ([fcfb00b](${COMMIT}/fcfb00b))

## [0.29.1](${COMPARE}/v0.29.0...v0.29.1)

## [0.29.0](${COMPARE}/v0.28.0...v0.29.0) – The Offline Release

Riders keep what they had open.


### Features

* **page:** offline ([#371](${ISSUES}/371)) ([13a54f0](${COMMIT}/13a54f0))
`;

test('a release knows the names before it, and a name that says no more than one of them repeats it', () => {
  const release = readRelease(NAMED, '0.31.0');
  assert.deepEqual(release.earlier, [
    { version: '0.30.0', name: 'The European Languages Release', text: 'Riders can read the page in 35 languages.' },
    { version: '0.29.0', name: 'The Offline Release', text: 'Riders keep what they had open.' },
  ]);
  assert.equal(release.repeats, 'The European Languages Release');
  // (only those below it: a release is not repeated by those after it)
  assert.deepEqual(readRelease(NAMED, '0.30.0').earlier.map((r) => r.version), ['0.29.0']);
  assert.equal(readRelease(NAMED, '0.30.0').repeats, '');
  // the words of an earlier name, in any order, plural or not, capitals or not
  assert.equal(repeated('The Language Release', release.earlier)?.version, '0.30.0');
  assert.equal(repeated('the european language release', release.earlier)?.version, '0.30.0');
  assert.equal(repeated('The Offline Release', release.earlier)?.version, '0.29.0');
  assert.equal(repeated('The Right-to-Left Release', release.earlier), null);
  assert.equal(repeated('The World Languages Release', release.earlier), null);
  assert.equal(repeated('The Offline Map Release', release.earlier), null);
  assert.equal(repeated('', release.earlier), null);

  // Claude is shown them, told why, and an answer that repeats one is turned down
  const request = buildRequest({ version: '0.31.0', section: release.section, earlier: release.earlier });
  assert.ok(request.messages[0].content.includes('0.30.0: "The European Languages Release" – Riders can read the page in 35 languages.'));
  assert.ok(request.messages[0].content.includes('0.29.0: "The Offline Release"'));
  assert.match(request.system, /no earlier release has had/);
  const response = (name) => ({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ name, text: 'Riders read it from the right.' }) }] });
  assert.throws(() => readAnswer(response('The Language Release'), release.earlier), /repeats that of release 0\.30\.0, "The European Languages Release"/);
  assert.equal(readAnswer(response('The Right-to-Left Release'), release.earlier).name, 'The Right-to-Left Release');
  assert.equal(readAnswer(response('The Language Release')).name, 'The Language Release', 'without the changelog nothing to compare');
});

test('the script reads and writes CHANGELOG.md as the workflow calls it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-release-notes-'));
  try {
    const file = path.join(dir, 'CHANGELOG.md');
    fs.writeFileSync(file, CHANGELOG);
    const script = path.join(import.meta.dirname, '..', 'tools', 'release-notes.mjs');
    execFileSync(process.execPath, [script, 'write', file, '0.29.0'], { input: JSON.stringify({ name: 'The Offline Release', text: TEXT }) });
    const read = JSON.parse(execFileSync(process.execPath, [script, 'read', file, '0.29.0'], { encoding: 'utf8' }));
    assert.equal(read.name, 'The Offline Release');
    assert.equal(read.text, TEXT);
    assert.equal(read.date, '');
    assert.ok(read.section.startsWith('## [0.29.0]'), 'the changelog keeps its heading');
    assert.equal(read.notes, publishedNotes(read.section));
    assert.ok(read.notes.startsWith(TEXT));
    // the description exactly, without a line break added: the workflow compares it
    const described = execFileSync(process.execPath, [script, 'describe', file, '0.29.0'], { input: DESCRIPTION, encoding: 'utf8' });
    assert.equal(described, describeRelease(DESCRIPTION, '0.29.0', read));
    assert.equal(execFileSync(process.execPath, [script, 'original'], { input: described, encoding: 'utf8' }), DESCRIPTION);
    assert.equal(execFileSync(process.execPath, [script, 'original'], { input: DESCRIPTION, encoding: 'utf8' }), DESCRIPTION);
    assert.equal(execFileSync(process.execPath, [script, 'excerpt'], { input: 'First.\n\nSecond.\n\n## Pictures\n\nThird.', encoding: 'utf8' }), 'First.\n\nSecond.\n');
    assert.throws(() => execFileSync(process.execPath, [script, 'read', file, '0.1.0'], { stdio: 'pipe' }));
    // the name the release had, which a pull request that was only just opened has not
    const asked = (...previous) => JSON.parse(execFileSync(process.execPath, [script, 'request', ...previous], { input: JSON.stringify({ version: '0.29.0', section: 'The list.', pulls: [], earlier: [] }), encoding: 'utf8' })).messages[0].content;
    const previous = path.join(dir, 'previous.json');
    assert.ok(!asked().includes('was called'));
    assert.ok(!asked(previous).includes('was called'), 'no file');
    fs.writeFileSync(previous, '');
    assert.ok(!asked(previous).includes('was called'), 'an empty file');
    fs.writeFileSync(previous, JSON.stringify({ name: '', text: '' }));
    assert.ok(!asked(previous).includes('was called'), 'a release without a name');
    fs.writeFileSync(previous, JSON.stringify({ name: 'The Offline Release', text: 'Known delays stay.' }));
    assert.ok(asked(previous).includes('was called "The Offline Release"'));
    // the answer, checked against the names before it in the changelog given
    fs.writeFileSync(file, NAMED);
    const answer = (name) => JSON.stringify({ type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ name, text: 'Riders read it from the right.' }) }] });
    assert.throws(() => execFileSync(process.execPath, [script, 'answer', file, '0.31.0'], { input: answer('The Language Release'), stdio: 'pipe' }));
    assert.equal(JSON.parse(execFileSync(process.execPath, [script, 'answer', file, '0.31.0'], { input: answer('The Right-to-Left Release'), encoding: 'utf8' })).name, 'The Right-to-Left Release');
    assert.equal(JSON.parse(execFileSync(process.execPath, [script, 'answer', file, '0.29.1'], { input: answer('The Right-to-Left Release'), encoding: 'utf8' })).name, 'The Right-to-Left Fix');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Opening a MIDI file as a song on the composition page. The file's
// tracks and channels are listed, the player chooses each part's kind,
// and which is the melody, as with tools/midi-to-song.js, and the
// converter (js/convert.js)
// makes the song's text, with a report of what it changed. See "MIDI files" under "Composition tool" in section 9 of
// docs/design.md.

import { ConvertError, convertMidi, likelyKind, midiSources, noteName } from './convert.js';
import { MidiError, readMidi } from './midi.js';
import { LIMITS, checkSongText } from './own-songs.js';
import { WriteError, writeSong } from './notation-write.js';

const KINDS = [
  ['', 'Leave out'],
  ['scale', 'Single notes'],
  ['chords', 'Chords'],
  ['drums', 'Drums'],
];

const $ = (id) => document.getElementById(id);

let current = null;

// Shows the import for `file`, a .mid file. `onAdd(text, title, report)`
// takes the song's text, with the conversion's report as lines.
export async function openMidiImport(file, onAdd) {
  let midi;
  try {
    midi = readMidi(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof MidiError) {
      return `${file.name}: ${error.message}`;
    }
    throw error;
  }
  const sources = midiSources(midi);
  if (sources.length === 0) {
    return `${file.name}: the file has no notes.`;
  }
  current = { midi, sources, onAdd, name: file.name };
  $('midi-file-name').textContent = file.name;
  $('midi-title').value = midi.tracks[0]?.name || file.name.replace(/\.midi?$/i, '');
  $('midi-composer').value = '';
  $('midi-message').textContent = '';
  const flats = (midi.keySignatures[0]?.sharps ?? 0) < 0;
  $('midi-sources').replaceChildren(...sources.map((source, index) => {
    const kind = index < LIMITS.parts ? likelyKind(source) : '';
    const row = document.createElement('li');
    const where = source.drums ? 'drums channel' : `channel ${source.channel + 1}`;
    const instrument = source.drums || source.program === null ? '' : `, plays as ${source.sound ?? 'the default for its kind'}`;
    row.append(Object.assign(document.createElement('div'), {
      className: 'source',
      textContent: `Track ${source.track + 1}${source.trackName ? ` “${source.trackName}”` : ''}, ${where}: `
        + `${source.notes} notes, ${noteName(source.lowest, flats)} to ${noteName(source.highest, flats)}, `
        + `up to ${source.atOnce} at once${instrument}`,
    }));
    const select = Object.assign(document.createElement('select'), { className: 'kind' });
    select.setAttribute('aria-label', 'Kind of part');
    for (const [value, label] of KINDS) {
      select.append(new Option(label, value));
    }
    select.value = kind;
    select.addEventListener('change', listMelodies);
    const controls = Object.assign(document.createElement('div'), { className: 'buttons' });
    controls.append(select);
    row.append(controls);
    return row;
  }));
  listMelodies();
  $('midi-import').hidden = false;
  $('midi-import').scrollIntoView({ block: 'start', behavior: 'smooth' });
  return null;
}

// The melody can be any source brought in as single notes, or none, which
// is chosen at first: the writer says which part is the tune. A choice
// still possible is kept as the kinds change.
function listMelodies() {
  const select = $('midi-melody');
  const chosen = select.value;
  const options = [new Option('None', '')];
  [...$('midi-sources').children].forEach((row, index) => {
    if (row.querySelector('.kind').value === 'scale') {
      const source = current.sources[index];
      const where = source.drums ? 'drums channel' : `channel ${source.channel + 1}`;
      options.push(new Option(`Track ${source.track + 1}${source.trackName ? ` “${source.trackName}”` : ''}, ${where}`, String(index)));
    }
  });
  select.replaceChildren(...options);
  select.value = options.some((option) => option.value === chosen) ? chosen : '';
}

function close() {
  current = null;
  $('midi-import').hidden = true;
}

// The parts chosen, or a message saying what to change.
function chosenParts() {
  const parts = [];
  const melody = $('midi-melody').value;
  [...$('midi-sources').children].forEach((row, index) => {
    const kind = row.querySelector('.kind').value;
    if (!kind) {
      return;
    }
    const source = current.sources[index];
    parts.push({
      kind,
      source: { track: source.track, channel: source.channel },
      ...(kind === 'scale' && melody === String(index) ? { melody: true } : {}),
    });
  });
  if (parts.length === 0) {
    return { error: 'Choose a kind for at least one part.' };
  }
  if (parts.length > LIMITS.parts) {
    return { error: `A song has at most ${LIMITS.parts} parts. Leave out ${parts.length - LIMITS.parts}.` };
  }
  return { parts };
}

function add() {
  const title = $('midi-title').value.trim();
  if (!title) {
    $('midi-message').textContent = 'The song needs a title.';
    return;
  }
  const chosen = chosenParts();
  if (chosen.error) {
    $('midi-message').textContent = chosen.error;
    return;
  }
  const composer = $('midi-composer').value.trim();
  let result;
  try {
    result = convertMidi(current.midi, { title, composer: composer || undefined, parts: chosen.parts });
  } catch (error) {
    if (error instanceof ConvertError) {
      $('midi-message').textContent = error.message;
      return;
    }
    throw error;
  }
  let text;
  try {
    text = writeSong(result.song);
  } catch (error) {
    if (error instanceof WriteError) {
      $('midi-message').textContent = error.message;
      return;
    }
    throw error;
  }
  const checked = checkSongText(text);
  if (checked.error) {
    $('midi-message').textContent = checked.error;
    return;
  }
  const report = [...current.midi.warnings];
  for (const [part, messages] of Object.entries(result.report)) {
    report.push(...messages.map((message) => (part === 'song' ? message : `${part}: ${message}`)));
  }
  const onAdd = current.onAdd;
  close();
  onAdd(text, title, report);
}

$('midi-add').addEventListener('click', add);
$('midi-cancel').addEventListener('click', close);

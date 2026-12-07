// Reading SFZ mappings: which recording a sampler plays for a key and
// velocity, with its root note, tuning, loop and level. Only what preparing
// sounds needs is read (see docs/sounds-plan.md). Pure: files are read
// through the function passed in.

const HEADERS = ['control', 'global', 'master', 'group', 'region'];

// The levels each header resets: a new <global> starts with no master,
// group or region opcodes, and so on.
const LEVEL = { control: 0, global: 1, master: 2, group: 3, region: 4 };

const NOTE_STEPS = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

// A key as an SFZ opcode gives it: a MIDI number, or a name such as c4,
// C#4 or db4, where c4 is 60.
export function sfzKey(value) {
  if (value === undefined) {
    return undefined;
  }
  const text = String(value).trim();
  if (/^-?\d+$/.test(text)) {
    return Number(text);
  }
  const match = /^([a-g])([#b]?)(-?\d+)$/i.exec(text);
  if (!match) {
    throw new Error(`Not a key: ${text}`);
  }
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + NOTE_STEPS[match[1].toLowerCase()] + accidental;
}

// The files a text includes, in order, as written.
export function sfzIncludes(text) {
  return [...stripComments(text).matchAll(/#include\s+"([^"]+)"/g)].map((match) => match[1]);
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '');
}

// The text with every #include replaced by the included text and every
// #define applied, in the order a sampler reads them: a variable takes the
// value it was last defined with before it is used.
export function expandSfz(text, read, defines = new Map()) {
  const out = [];
  for (const line of stripComments(text).split(/\r?\n/)) {
    const define = /^\s*#define\s+(\$\w+)\s+(.*?)\s*$/.exec(line);
    if (define) {
      defines.set(define[1], substitute(define[2], defines));
      continue;
    }
    // A line may hold headers and opcodes around its includes.
    const pieces = line.split(/#include\s+"([^"]+)"/);
    pieces.forEach((piece, i) => {
      if (i % 2 === 1) {
        out.push(expandSfz(read(piece), read, defines));
      } else {
        out.push(substitute(piece, defines));
      }
    });
  }
  return out.join('\n');
}

function substitute(text, defines) {
  return text.replace(/\$\w+/g, (name) => (defines.has(name) ? defines.get(name) : name));
}

// Every header and its opcodes, in order. A value runs to the next opcode
// or header, so a sample's path may hold spaces.
export function sfzSections(text) {
  const sections = [];
  const tokens = text.split(/(<\w+>)/);
  let current = null;
  for (const token of tokens) {
    const header = /^<(\w+)>$/.exec(token);
    if (header) {
      current = { header: header[1], opcodes: {} };
      sections.push(current);
      continue;
    }
    if (!current) {
      continue;
    }
    for (const line of token.split(/\n/)) {
      const parts = line.split(/(?:^|\s+)([A-Za-z_][\w]*)=/);
      for (let i = 1; i < parts.length; i += 2) {
        current.opcodes[parts[i]] = parts[i + 1].trim();
      }
    }
  }
  return sections;
}

// The regions of an SFZ file, each with the opcodes it inherits from its
// global, master and group, and the control's default path applied to its
// sample. Opcodes that only matter to other headers, such as <curve>, are
// left out.
export function parseSfz(text, read = () => '') {
  const sections = sfzSections(expandSfz(text, read));
  const levels = [{}, {}, {}, {}];
  const control = {};
  const regions = [];
  for (const { header, opcodes } of sections) {
    if (!HEADERS.includes(header)) {
      continue;
    }
    if (header === 'control') {
      Object.assign(control, opcodes);
      levels.fill({}, 1);
      continue;
    }
    const level = LEVEL[header];
    if (header === 'region') {
      const merged = Object.assign({}, levels[1], levels[2], levels[3], opcodes);
      // A sample such as *silence or *sine is made by the sampler, and
      // has no recording.
      if (merged.sample !== undefined && !merged.sample.startsWith('*')) {
        const path = (control.default_path ?? '') + merged.sample;
        regions.push({ ...merged, sample: path.replace(/\\/g, '/') });
      }
      continue;
    }
    levels[level] = { ...opcodes };
    for (let deeper = level + 1; deeper < levels.length; deeper += 1) {
      levels[deeper] = {};
    }
  }
  return { control, regions };
}

// The default value of each controller, from the control's set_cc and
// set_hdcc opcodes, in MIDI values 0 to 127.
export function defaultControllers(control) {
  const values = new Map();
  for (const [name, value] of Object.entries(control)) {
    const cc = /^set_cc(\d+)$/.exec(name);
    const hdcc = /^set_hdcc(\d+)$/.exec(name);
    if (cc) {
      values.set(Number(cc[1]), Number(value));
    } else if (hdcc) {
      values.set(Number(hdcc[1]), Number(value) * 127);
    }
  }
  return values;
}

// The regions a sampler plays when a key is struck at a velocity, with the
// controllers at their defaults, the default keyswitch, the first round
// robin unless `sequence` says another, and the lowest random value.
export function regionsFor(parsed, key, velocity, { sequence = 1, random = 0 } = {}) {
  const controllers = defaultControllers(parsed.control);
  return parsed.regions.filter((region) => {
    const [lowKey, highKey] = keyRange(region);
    if (key < lowKey || key > highKey) {
      return false;
    }
    if (velocity < Number(region.lovel ?? 1) || velocity > Number(region.hivel ?? 127)) {
      return false;
    }
    if (region.trigger !== undefined && region.trigger !== 'attack' && region.trigger !== 'first') {
      return false;
    }
    if (region.sw_last !== undefined && region.sw_default !== undefined
      && sfzKey(region.sw_last) !== sfzKey(region.sw_default)) {
      return false;
    }
    if (region.sw_last !== undefined && region.sw_default === undefined) {
      // With no default keyswitch, a region waiting for one is not heard
      // until it is pressed. The lowest keyswitch is taken as the default.
      const lowest = sfzKey(region.sw_lokey ?? region.sw_last);
      if (sfzKey(region.sw_last) !== lowest) {
        return false;
      }
    }
    for (const [name, value] of Object.entries(region)) {
      const condition = /^(lo|hi)cc(\d+)$/.exec(name);
      if (condition) {
        const current = controllers.get(Number(condition[2])) ?? 0;
        if (condition[1] === 'lo' ? current < Number(value) : current > Number(value)) {
          return false;
        }
      }
    }
    if (region.seq_position !== undefined && Number(region.seq_position) !== sequence) {
      return false;
    }
    if (region.lorand !== undefined || region.hirand !== undefined) {
      const low = Number(region.lorand ?? 0);
      const high = Number(region.hirand ?? 1);
      if (random < low || random >= high) {
        return false;
      }
    }
    return true;
  });
}

export function keyRange(region) {
  if (region.key !== undefined) {
    const key = sfzKey(region.key);
    return [key, key];
  }
  return [sfzKey(region.lokey ?? 0), sfzKey(region.hikey ?? 127)];
}

// A region's root note and tuning in cents. The root is pitch_keycenter,
// which key also sets and which is 60 when neither is given, and
// transpose moves it.
export function regionPitch(region) {
  const centre = region.pitch_keycenter ?? region.key;
  const root = centre !== undefined ? sfzKey(centre) : 60;
  const tune = Number(region.tune ?? 0) + Number(region.transpose ?? 0) * 100;
  return { note: root, tune };
}

// The number of round robins a region set cycles through.
export function sequenceLength(regions) {
  return regions.reduce((length, region) => Math.max(length, Number(region.seq_length ?? 1)), 1);
}

// A region's level in dB, from its volume and amplitude opcodes, with the
// controllers at their defaults. Each amplitude_ccN (or amplitude_onccN)
// scales it by the controller's value, as a library's mixer of microphones
// does; a curve the library defines for it is taken as a straight line.
// A region that a controller silences is at -Infinity.
export function regionGain(region, controllers = new Map()) {
  const volume = Number(region.volume ?? 0);
  let amplitude = Number(region.amplitude ?? 100) / 100;
  for (const [name, value] of Object.entries(region)) {
    const cc = /^amplitude_(?:on)?cc(\d+)$/.exec(name);
    if (cc) {
      amplitude *= ((controllers.get(Number(cc[1])) ?? 0) / 127) * (Number(value) / 100);
    }
  }
  return volume + (amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity);
}

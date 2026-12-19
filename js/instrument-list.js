// The instruments in sounds/, from their descriptions. Written by
// node tools/prepare-sounds.js --chosen: change the instruments there,
// not here. See "Sounds" in section 9 of docs/design.md.

export const INSTRUMENTS = [
  { name: 'piano', label: 'Piano', kind: 'pitched', program: 0, description: 'an acoustic grand piano' },
  { name: 'strings', label: 'Strings', kind: 'pitched', program: 48, description: 'a string section: violins, violas and cellos' },
  { name: 'flute', label: 'Flute', kind: 'pitched', program: 73, description: 'a concert flute' },
  { name: 'trumpet', label: 'Trumpet', kind: 'pitched', program: 56, description: 'a trumpet' },
  { name: 'electric-bass', label: 'Electric bass', kind: 'pitched', program: 33, description: 'an electronic bass with a steady, buzzing tone' },
  { name: 'acoustic-bass', label: 'Double bass', kind: 'pitched', program: 32, description: 'a plucked double bass, as in jazz' },
  { name: 'pop-kit', label: 'Drum kit', kind: 'drums', program: 0, description: 'a drum kit for pop' },
];

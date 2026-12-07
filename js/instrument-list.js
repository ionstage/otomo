// The instruments in sounds/, from their descriptions. Written by
// node tools/prepare-sounds.js --chosen: change the instruments there,
// not here. See "Sounds" in section 9 of docs/design.md.

export const INSTRUMENTS = [
  { name: 'piano', kind: 'pitched', program: 0, description: 'an acoustic grand piano' },
  { name: 'strings', kind: 'pitched', program: 48, description: 'a string section: violins, violas and cellos' },
  { name: 'flute', kind: 'pitched', program: 73, description: 'a concert flute' },
  { name: 'trumpet', kind: 'pitched', program: 56, description: 'a trumpet' },
  { name: 'electric-bass', kind: 'pitched', program: 33, description: 'a bass guitar, played with the fingers' },
  { name: 'acoustic-bass', kind: 'pitched', program: 32, description: 'a plucked double bass, as in jazz' },
  { name: 'pop-kit', kind: 'drums', program: 0, description: 'a drum kit for pop' },
];

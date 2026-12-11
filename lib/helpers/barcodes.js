// Linear barcode encoders used by the HTML preview.
// Each encoder returns { modules, text }: modules is a string of "1" (bar) and "0" (space), one character per
// narrowest bar, and text is the human readable text. Invalid data throws.

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_R = EAN_L.map(p => p.replace(/[01]/g, c => (c === '0' ? '1' : '0')));
const EAN_G = EAN_R.map(p => p.split('').reverse().join(''));
const EAN13_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

// 12 modules per character: narrow = 1 module, wide = 2 modules. Characters are separated by one narrow space.
const CODE39 = {
  '0': '101001101101', '1': '110100101011', '2': '101100101011', '3': '110110010101', '4': '101001101011',
  '5': '110100110101', '6': '101100110101', '7': '101001011011', '8': '110100101101', '9': '101100101101',
  'A': '110101001011', 'B': '101101001011', 'C': '110110100101', 'D': '101011001011', 'E': '110101100101',
  'F': '101101100101', 'G': '101010011011', 'H': '110101001101', 'I': '101101001101', 'J': '101011001101',
  'K': '110101010011', 'L': '101101010011', 'M': '110110101001', 'N': '101011010011', 'O': '110101101001',
  'P': '101101101001', 'Q': '101010110011', 'R': '110101011001', 'S': '101101011001', 'T': '101011011001',
  'U': '110010101011', 'V': '100110101011', 'W': '110011010101', 'X': '100101101011', 'Y': '110010110101',
  'Z': '100110110101', '-': '100101011011', '.': '110010101101', ' ': '100110101101', '$': '100100100101',
  '/': '100100101001', '+': '100101001001', '%': '101001001001', '*': '100101101101',
};

// Interleaved 2 of 5: n = narrow, w = wide for each digit (5 elements).
const ITF = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn'];

// Codabar (NW7): 7 elements per character, bar/space alternating starting with a bar.
const CODABAR = {
  '0': 'nnnnnww', '1': 'nnnnwwn', '2': 'nnnwnnw', '3': 'wwnnnnn', '4': 'nnwnnwn', '5': 'wnnnnwn',
  '6': 'nwnnnnw', '7': 'nwnnwnn', '8': 'nwwnnnn', '9': 'wnnwnnn', '-': 'nnnwwnn', '$': 'nnwwnnn',
  ':': 'wnnnwnw', '/': 'wnwnnnw', '.': 'wnwnwnn', '+': 'nnwnwnw',
  'A': 'nnwwnwn', 'B': 'nwnwnnw', 'C': 'nnnwnww', 'D': 'nnnwwwn',
};

// Code 128 bar/space widths for values 0-105, then the stop pattern.
const CODE128 = ('212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,' +
  '122231,113222,123122,123221,223211,221132,221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,' +
  '212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,231113,231311,112133,112331,132131,113123,' +
  '113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,314111,221411,' +
  '431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,' +
  '241112,134111,111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,' +
  '131141,114113,114311,411113,411311,113141,114131,311141,411131,211412,211214,211232,2331112').split(',');

function widthsToModules (widths) {
  let bar = true;
  let out = '';
  for (const w of widths) {
    out += (bar ? '1' : '0').repeat(w);
    bar = !bar;
  }
  return out;
}

function digitsOnly (data, name) {
  if (!/^\d+$/.test(data)) throw new Error(`${name} needs digits only`);
  return data;
}

function checkDigit (digits) {
  // Weights 3,1,3,1... starting from the rightmost digit of the data without the check digit.
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits[digits.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function ean13 (data) {
  digitsOnly(data, 'EAN13');
  if (data.length !== 12 && data.length !== 13) throw new Error('EAN13 needs 12 or 13 digits');
  const digits = data.slice(0, 12) + checkDigit(data.slice(0, 12));
  const parity = EAN13_PARITY[digits[0]];
  let modules = '101';
  for (let i = 1; i <= 6; i++) modules += (parity[i - 1] === 'L' ? EAN_L : EAN_G)[digits[i]];
  modules += '01010';
  for (let i = 7; i <= 12; i++) modules += EAN_R[digits[i]];
  modules += '101';
  return { modules, text: digits };
}

function upcA (data) {
  digitsOnly(data, 'UPC-A');
  if (data.length !== 11 && data.length !== 12) throw new Error('UPC-A needs 11 or 12 digits');
  // UPC-A is EAN-13 with a leading 0.
  const result = ean13('0' + data.slice(0, 11));
  return { modules: result.modules, text: result.text.slice(1) };
}

function ean8 (data) {
  digitsOnly(data, 'EAN8');
  if (data.length !== 7 && data.length !== 8) throw new Error('EAN8 needs 7 or 8 digits');
  const digits = data.slice(0, 7) + checkDigit(data.slice(0, 7));
  let modules = '101';
  for (let i = 0; i < 4; i++) modules += EAN_L[digits[i]];
  modules += '01010';
  for (let i = 4; i < 8; i++) modules += EAN_R[digits[i]];
  modules += '101';
  return { modules, text: digits };
}

function code39 (data) {
  const text = data.replace(/^\*(.*)\*$/, '$1').toUpperCase();
  if (!text.length) throw new Error('CODE39 needs data');
  const chars = ('*' + text + '*').split('');
  chars.forEach(c => {
    if (!CODE39[c] || (c === '*' && text.includes('*'))) throw new Error(`CODE39 cannot encode '${c}'`);
  });
  return { modules: chars.map(c => CODE39[c]).join('0'), text };
}

function itf (data) {
  digitsOnly(data, 'ITF');
  const text = data.length % 2 ? '0' + data : data; // ITF encodes pairs of digits
  let modules = '1010';
  for (let i = 0; i < text.length; i += 2) {
    const bars = ITF[text[i]];
    const spaces = ITF[text[i + 1]];
    for (let j = 0; j < 5; j++) {
      modules += (bars[j] === 'w' ? '11' : '1') + (spaces[j] === 'w' ? '00' : '0');
    }
  }
  modules += '11101';
  return { modules, text };
}

function nw7 (data) {
  const text = data.toUpperCase();
  if (!/^[A-D].*[A-D]$/.test(text)) throw new Error('NW7 needs a start and stop character (A-D)');
  const chars = text.split('');
  chars.forEach(c => {
    if (!CODABAR[c]) throw new Error(`NW7 cannot encode '${c}'`);
  });
  const modules = chars.map(c => {
    let out = '';
    CODABAR[c].split('').forEach((e, i) => {
      out += (i % 2 === 0 ? '1' : '0').repeat(e === 'w' ? 3 : 1);
    });
    return out;
  }).join('0');
  return { modules, text };
}

// Code 128 subset B, which is what the printers are told to use ({B).
function code128 (data) {
  if (!data.length) throw new Error('CODE128 needs data');
  const values = [104]; // start B
  let checksum = 104;
  for (let i = 0; i < data.length; i++) {
    const value = data.charCodeAt(i) - 32;
    if (value < 0 || value > 95) throw new Error(`CODE128 cannot encode '${data[i]}'`);
    values.push(value);
    checksum += value * (i + 1);
  }
  values.push(checksum % 103, 106); // checksum, stop
  const modules = values.map(v => widthsToModules(CODE128[v].split('').map(Number))).join('');
  return { modules, text: data };
}

// Epson `GS k` barcode types as passed to printBarcode(data, type).
const EPSON_TYPES = {
  0: upcA,
  2: ean13,
  3: ean8,
  4: code39,
  5: itf,
  6: nw7,
  73: code128,
};

/**
 * Encodes data with an Epson barcode type number.
 * @param {string} data
 * @param {number} type Epson barcode type (0 UPC-A, 2 EAN13, 3 EAN8, 4 CODE39, 5 ITF, 6 NW7, 73 CODE128).
 * @returns {{modules: string, text: string}}
 */
function encodeEpson (data, type = 0) {
  const encoder = EPSON_TYPES[type];
  if (!encoder) throw new Error(`Barcode type ${type} cannot be previewed`);
  return encoder(String(data));
}

module.exports = { encodeEpson, code128 };

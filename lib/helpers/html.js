// Builds an HTML preview of a receipt, mimicking how an Epson printer lays it out.
// ThermalPrinter feeds it everything it prints; render() returns the finished document.
const { encodeEpson, code128 } = require('./barcodes');
const { encodeQR } = require('./qr');

// Heights are fixed so the preview is exactly as tall as it is drawn: every block gets its pixel height
// when it is added and the receipt is set to the sum. A text row is 30 dots high (24 dot font + 6 dot gap).
const ROW_HEIGHT = 30;
const NOTE_HEIGHT = 36;
const CUT_HEIGHT = 26;

class HtmlPreview {
  /**
   * @param {number} [width=48] Characters per line (font A), used to tell when text wraps.
   * @param {boolean} [enabled=true] When false nothing is recorded and render() throws.
   */
  constructor (width = 48, enabled = true) {
    this.width = width;
    this.enabled = enabled;
    this.reset();
  }

  /** Clears everything recorded so far and resets all text styles. */
  reset () {
    this.blocks = []; // finished lines / notes / images / cuts as { html, height }
    this.line = []; // spans of the line currently being built
    this.lineNotes = []; // notes added while a line is open, shown right after it
    this.align = 'left';
    this.size = { h: 1, w: 1 };
    this.style = { bold: false, underline: 0, upsideDown: false, invert: false, font: 'A' };
  }

  // ------------------------------ State ------------------------------
  /** @param {boolean} enabled */
  setBold (enabled) {
    if (!this.enabled) return;
    this.style.bold = !!enabled;
  }

  /** @param {number} level 0 = off, 1 = thin, 2 = thick. */
  setUnderline (level) {
    if (!this.enabled) return;
    this.style.underline = level;
  }

  /** @param {boolean} enabled */
  setUpsideDown (enabled) {
    if (!this.enabled) return;
    this.style.upsideDown = !!enabled;
  }

  /** @param {boolean} enabled White on black text. */
  setInvert (enabled) {
    if (!this.enabled) return;
    this.style.invert = !!enabled;
  }

  /** @param {'A'|'B'} font Font A is 12x24 dots, font B is 9x17. */
  setFont (font) {
    if (!this.enabled) return;
    this.style.font = font;
  }

  /** @param {'left'|'center'|'right'} align */
  setAlign (align) {
    if (!this.enabled) return;
    this.align = align;
  }

  /**
   * Sets the character size for the following text.
   * @param {number} h Height multiplier (1-8).
   * @param {number} w Width multiplier (1-8).
   */
  setSize (h, w) {
    if (!this.enabled) return;
    this.size = { h: Math.max(1, Math.min(8, parseInt(h) || 1)), w: Math.max(1, Math.min(8, parseInt(w) || 1)) };
  }

  // ------------------------------ Content ------------------------------
  /**
   * Adds text to the current line. A "\n" in the text starts a new line.
   * @param {string} text
   */
  print (text) {
    if (!this.enabled) return;
    const parts = String(text).split('\n');
    parts.forEach((part, i) => {
      if (i > 0) this.newLine();
      if (part !== '') this._span(part);
    });
  }

  /**
   * Adds a table cell padded to cellWidth characters.
   * @param {string} text
   * @param {number} cellWidth Width of the cell in characters.
   * @param {'LEFT'|'CENTER'|'RIGHT'} [align='LEFT']
   */
  tableCell (text, cellWidth, align) {
    if (!this.enabled) return;
    const pad = Math.max(0, Math.round(cellWidth) - text.length);
    let left = 0;
    if (align == 'CENTER') left = Math.floor(pad / 2);
    else if (align == 'RIGHT') left = pad;
    const right = pad - left;
    this._span(' '.repeat(left) + text + ' '.repeat(right));
  }

  /** Ends the current line. */
  newLine () {
    if (!this.enabled) return;
    this.blocks.push(this._renderLine(this.line, this.align));
    this.line = [];
    this.lineNotes.forEach(text => this._pushNote(text));
    this.lineNotes = [];
  }

  /**
   * Adds a boxed note for things that have no visual, or cannot be drawn: cash drawer, beep, unsupported codes.
   * Notes only show up in the preview when render() is asked to show hidden elements. A note never ends the
   * line that is being built, so it does not change the layout of the receipt when hidden.
   * @param {string} text
   */
  note (text) {
    if (!this.enabled) return;
    if (this.line.length) this.lineNotes.push(text);
    else this._pushNote(text);
  }

  /**
   * Adds a PNG image, embedded as base64.
   * @param {Buffer} buffer PNG file contents.
   */
  image (buffer) {
    if (!this.enabled) return;
    const png = Buffer.from(buffer);
    const src = `data:image/png;base64,${png.toString('base64')}`;
    // Size from the PNG header, scaled down to the paper width like the printer does.
    const naturalWidth = png.readUInt32BE(16);
    const naturalHeight = png.readUInt32BE(20);
    const width = Math.min(naturalWidth, this.width * 12);
    const height = Math.round(naturalHeight * width / naturalWidth);
    this._block(`<img src="${src}" style="display:inline-block;vertical-align:top;width:${width}px;height:${height}px">`, height);
  }

  /**
   * Adds a barcode drawn as SVG. Falls back to a note when the data or type cannot be previewed.
   * @param {string} data
   * @param {number} [type] Epson barcode type, see printBarcode. Use 73 for CODE128.
   * @param {{width?: number, height?: number, hriPos?: number, hriFont?: number}} [settings]
   */
  barcode (data, type, settings = {}) {
    if (!this.enabled) return;
    let code;
    try {
      code = type === 'code128' ? code128(String(data)) : encodeEpson(data, type);
    } catch {
      this.note(`Barcode: ${data}`);
      return;
    }
    const { width = 3, height = 162, hriPos = 0, hriFont = 0 } = settings;
    const bars = this._barsPath(code.modules, width, height);
    const svg = this._svg(code.modules.length * width, height, bars);
    const fontSize = hriFont % 2 === 1 ? 15 : 20;
    const hri = `<div style="text-align:center;font-size:${fontSize}px;line-height:${ROW_HEIGHT}px;height:${ROW_HEIGHT}px">` +
      `${this._escape(code.text)}</div>`;
    const hriRows = (hriPos & 1 ? 1 : 0) + (hriPos & 2 ? 1 : 0);
    this._block(
      `<div style="display:inline-block;vertical-align:top">${hriPos & 1 ? hri : ''}${svg}${hriPos & 2 ? hri : ''}</div>`,
      height + hriRows * ROW_HEIGHT
    );
  }

  /**
   * Adds a QR code drawn as SVG.
   * @param {string} data
   * @param {{cellSize?: number, correction?: 'L'|'M'|'Q'|'H'}} [settings] cellSize is the module size in dots.
   */
  qr (data, settings = {}) {
    if (!this.enabled) return;
    let matrix;
    try {
      matrix = encodeQR(data, settings.correction || 'M');
    } catch {
      this.note(`QR code: ${data}`);
      return;
    }
    const cell = settings.cellSize || 3;
    const size = matrix.length * cell;
    let path = '';
    matrix.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue;
        let end = x;
        while (end + 1 < row.length && row[end + 1]) end++;
        path += `M${x * cell} ${y * cell}h${(end - x + 1) * cell}v${cell}h-${(end - x + 1) * cell}z`;
        x = end;
      }
    });
    // Inline wrapper so the line's text-align can position it.
    this._block(`<div style="display:inline-block;vertical-align:top">${this._svg(size, size, path)}</div>`, size);
  }

  /** Adds a paper cut divider. Like notes, it only shows when hidden elements are shown. */
  cut () {
    if (!this.enabled) return;
    this._flush();
    this.blocks.push({ html: '<div class="cut"></div>', height: CUT_HEIGHT, hidden: true });
  }

  // ------------------------------ Render ------------------------------
  /**
   * Renders the receipt as HTML.
   * @param {number} width Characters per line (font A).
   * @param {boolean} [fragment=false] When true, returns only the preview <div> (with its <style>), ready to inject
   * into a page. Otherwise a complete HTML document.
   * @param {boolean} [showHidden=false] When true, also shows elements that have no visual or cannot be drawn
   * (paper cut, cash drawer, beep, unsupported codes) as a divider or dashed notes.
   * @returns {string}
   */
  render (width, fragment = false, showHidden = false) {
    if (!this.enabled) throw new Error('HTML preview is disabled. Create the printer with generateHtml: true.');
    let blocks = this.blocks.slice();
    if (this.line.length) {
      blocks.push(this._renderLine(this.line, this.align));
      this.lineNotes.forEach(text => blocks.push(this._noteBlock(text)));
    }
    if (!showHidden) blocks = blocks.filter(block => !block.hidden);
    const height = blocks.reduce((sum, block) => sum + block.height, 0);
    // Everything lives inside .nice-thermal-printer-preview and every rule is scoped to it,
    // so injecting it cannot restyle the host page.
    const root = '.nice-thermal-printer-preview';
    const receipt = `<div class="nice-thermal-printer-preview">
<style>
  /* Epson font A: 12x24 dot cell (20px monospace has a 12px advance) with 30 dot line pitch, so 48 columns = 576 dots (80mm).
     The extra 1px keeps a full row from wrapping because of font rounding. */
  ${root} .receipt { background: #fff; box-sizing: content-box; width: calc(${width}ch + 1px); padding: 16px; color: #000;
    font-size: 20px; font-family: Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace; }
  /* Text wraps at any character, like the printer does, so row counts (and heights) are predictable. */
  ${root} .line { white-space: pre-wrap; word-break: break-all; }
  ${root} .note { box-sizing: border-box; height: ${NOTE_HEIGHT}px; padding: 2px 0; }
  ${root} .note div { box-sizing: border-box; height: ${NOTE_HEIGHT - 4}px; border: 1px dashed #888; color: #555;
    line-height: ${ROW_HEIGHT}px; white-space: pre; overflow: hidden; }
  ${root} .cut { position: relative; height: ${CUT_HEIGHT}px; margin: 0 -16px; }
  ${root} .cut::after { content: ''; position: absolute; left: 0; right: 0; top: 12px; border-top: 2px dashed #999; }
</style>
<div class="receipt" style="height:${height}px">
${blocks.map(block => block.html).join('\n')}
</div>
</div>`;
    if (fragment) return receipt;
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Receipt preview</title>
</head>
<body>
${receipt}
</body>
</html>
`;
  }

  // ------------------------------ Internals ------------------------------
  _escape (text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _span (text) {
    const { style, size } = this;
    const css = [];
    if (style.bold) css.push('font-weight:bold');
    if (style.underline) css.push(`text-decoration:underline${style.underline === 2 ? ';text-decoration-thickness:2px' : ''}`);
    if (style.invert) css.push('background:#000;color:#fff');
    // Epson font A is a 12x24 dot cell and font B is 9x17, so B is 3/4 the width of A.
    const scale = size.w * (style.font === 'B' ? 0.75 : 1);
    if (size.w > 1 || size.h > 1) css.push('display:inline-block');
    if (scale !== 1) css.push(`font-size:${scale}em`);
    // Top-align resized text so its baseline cannot make the row taller than the fixed row height.
    if (scale !== 1 || size.w > 1 || size.h > 1) css.push('vertical-align:top');
    // Not square (double height, double width): scale the cell by the larger factor, then stretch it vertically
    // to the real height. Double width is wide but not tall, so it is squashed back to a single row height.
    if (size.h !== size.w) {
      const lineHeight = style.font === 'B' ? 2 : 1.5;
      css.push(`line-height:${lineHeight};transform:scaleY(${size.h / size.w});transform-origin:0 0`);
      // Reserve the real row height (30 dots per row) when the text fits on one row. Wrapped text keeps its own height.
      if (size.w > size.h && Math.ceil(text.length * scale / this.width) <= 1) css.push(`height:${30 * size.h}px`);
    }
    // The printer flips the whole line, so text that was on the left ends up on the right.
    this.line.push({ text, css: css.join(';'), h: size.h, cells: text.length * scale, flip: style.upsideDown });
  }

  // Returns { html, height }. A row is 30 dots high per size step; text that is wider than the paper wraps to more rows.
  _renderLine (line, align) {
    const spans = line.map(s => `<span${s.css ? ` style="${s.css}"` : ''}>${this._escape(s.text)}</span>`).join('');
    const h = line.reduce((max, s) => Math.max(max, s.h), 1);
    const cells = line.reduce((sum, s) => sum + s.cells, 0);
    const rows = Math.max(1, Math.ceil(cells / this.width - 1e-9));
    const height = rows * ROW_HEIGHT * h;
    const flip = line.some(s => s.flip) ? ';transform:rotate(180deg)' : '';
    return {
      html: `<div class="line" style="text-align:${align};height:${height}px;line-height:${ROW_HEIGHT * h}px${flip}">` +
        `${spans || '&nbsp;'}</div>`,
      height,
    };
  }

  _noteBlock (text) {
    return {
      html: `<div class="note" style="text-align:${this.align}"><div>[${this._escape(text)}]</div></div>`,
      height: NOTE_HEIGHT,
      hidden: true,
    };
  }

  _pushNote (text) {
    this.blocks.push(this._noteBlock(text));
  }

  _svg (width, height, pathData) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="display:block">` +
      `<path d="${pathData}" fill="#000"/></svg>`;
  }

  // A block-level element (image, barcode) on its own line, aligned like text. height is in pixels.
  _block (html, height) {
    this._flush();
    this.blocks.push({ html: `<div class="line" style="text-align:${this.align};height:${height}px;line-height:0">${html}</div>`, height });
  }

  // Turns a string of "1"/"0" modules into one SVG path of bars.
  _barsPath (modules, width, height) {
    let path = '';
    for (let i = 0; i < modules.length; i++) {
      if (modules[i] !== '1') continue;
      let end = i;
      while (end + 1 < modules.length && modules[end + 1] === '1') end++;
      path += `M${i * width} 0h${(end - i + 1) * width}v${height}h-${(end - i + 1) * width}z`;
      i = end;
    }
    return path;
  }

  _flush () {
    if (this.line.length) this.newLine();
  }
}

module.exports = HtmlPreview;

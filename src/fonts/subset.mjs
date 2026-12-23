// Rebuild the headline fonts after changing titles. See README.md for the sources.
//   node src/fonts/subset.mjs ZhuqueFangsong-Regular.ttf NotoSerifSC-VF.ttf
// Prints the unicode-range of each file for src/css/fonts.css.
import { readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const [zhuque, noto] = process.argv.slice(2)
if (!noto) throw new Error('Pass the Zhuque and Noto Serif SC source files')
subset(zhuque, read('display.txt'), 'goldbach-display.woff2')
for (const name of ['titles', 'topics', 'reserve'])
  subset(noto, read(name + '.txt'), `goldbach-${name}.woff2`)

function subset(source, text, target) {
  const codes = [...new Set(text.replace(/\s/g, ''))].map((c) => c.codePointAt(0)).sort((a, b) => a - b)
  const font = readFileSync(source)
  const tables = {}
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + 16 * i
    const start = font.readUInt32BE(at + 8)
    tables[font.toString('latin1', at, at + 4)] = font.subarray(start, start + font.readUInt32BE(at + 12))
  }

  function glyphFor(code) {
    const { cmap } = tables
    for (let i = 0; i < cmap.readUInt16BE(2); i++) {
      const at = cmap.readUInt32BE(8 + 8 * i)
      if (cmap.readUInt16BE(at) !== 12) continue
      for (let group = at + 16, n = cmap.readUInt32BE(at + 12); n--; group += 12) {
        const first = cmap.readUInt32BE(group)
        if (code >= first && code <= cmap.readUInt32BE(group + 4))
          return cmap.readUInt32BE(group + 8) + code - first
      }
    }
    throw new Error('No glyph for ' + String.fromCodePoint(code))
  }
  const long = tables.head.readInt16BE(50) === 1
  const offset = (id) => (long ? tables.loca.readUInt32BE(id * 4) : tables.loca.readUInt16BE(id * 2) * 2)
  const outline = (id) => Buffer.from(tables.glyf.subarray(offset(id), offset(id + 1)))

  // Glyph 0 must stay first. Composite glyphs bring their parts with them.
  const kept = [0, ...new Set(codes.map(glyphFor))]
  const outlines = kept.map(outline)
  for (let i = 0; i < outlines.length; i++) {
    const glyph = outlines[i]
    if (!glyph.length || glyph.readInt16BE(0) >= 0) continue
    for (let at = 10, more = true; more; ) {
      const flags = glyph.readUInt16BE(at)
      const part = glyph.readUInt16BE(at + 2)
      if (!kept.includes(part)) {
        kept.push(part)
        outlines.push(outline(part))
      }
      glyph.writeUInt16BE(kept.indexOf(part), at + 2)
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0)
      more = Boolean(flags & 32)
    }
  }

  const u16 = (...values) => {
    const out = Buffer.alloc(values.length * 2)
    values.forEach((value, i) => out.writeUInt16BE(value & 0xffff, i * 2))
    return out
  }
  const u32 = (...values) => {
    const out = Buffer.alloc(values.length * 4)
    values.forEach((value, i) => out.writeUInt32BE(value >>> 0, i * 4))
    return out
  }
  const pad = (data) => Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)])
  const patch = (name, edits) => {
    const out = Buffer.from(tables[name])
    for (const [at, value] of edits) out.writeUInt16BE(value, at)
    return out
  }

  const padded = outlines.map(pad)
  const starts = [0]
  for (const glyph of padded) starts.push(starts.at(-1) + glyph.length)
  const metrics = tables.hhea.readUInt16BE(34)
  const hmtx = Buffer.concat(
    kept.map((id) => {
      const advance = tables.hmtx.readUInt16BE(Math.min(id, metrics - 1) * 4)
      const bearing =
        id < metrics
          ? tables.hmtx.readInt16BE(id * 4 + 2)
          : tables.hmtx.readInt16BE(metrics * 4 + (id - metrics) * 2)
      return u16(advance, bearing)
    }),
  )
  const groups = codes.map((code) => u32(code, code, kept.indexOf(glyphFor(code))))
  const post = Buffer.from(tables.post.subarray(0, 32))
  post.writeUInt32BE(0x00030000, 0)

  // WOFF2 with untransformed tables. Numbers are the known-table indexes in the specification.
  const output = [
    [
      0,
      Buffer.concat([
        u16(0, 1, 3, 10),
        u32(12),
        u16(12, 0),
        u32(16 + 12 * codes.length, 0, codes.length),
        ...groups,
      ]),
    ],
    [1, patch('head', [[50, 1]])],
    [2, patch('hhea', [[34, kept.length]])],
    [3, hmtx],
    [4, patch('maxp', [[4, kept.length]])],
    [5, tables.name],
    [6, tables['OS/2']],
    [7, post],
    [10, Buffer.concat(padded)],
    [11, u32(...starts)],
  ]
  const base128 = (value) => {
    const bytes = [value & 127]
    while ((value >>>= 7)) bytes.unshift((value & 127) | 128)
    return Buffer.from(bytes)
  }
  if (tables.gasp) output.push(['gasp', tables.gasp])
  // A variable font also needs its axis and the outline deltas of the kept glyphs.
  if (tables.gvar) {
    const { gvar } = tables
    const sharedAt = gvar.readUInt32BE(8)
    const shared = gvar.subarray(sharedAt, sharedAt + gvar.readUInt16BE(6) * gvar.readUInt16BE(4) * 2)
    const wide = gvar.readUInt16BE(14) & 1
    const base = gvar.readUInt32BE(16)
    const place = (id) => base + (wide ? gvar.readUInt32BE(20 + id * 4) : gvar.readUInt16BE(20 + id * 2) * 2)
    const deltas = kept.map((id) => pad(gvar.subarray(place(id), place(id + 1))))
    const at = [0]
    for (const data of deltas) at.push(at.at(-1) + data.length)
    const sharedStart = 20 + at.length * 4
    output.push(
      ['avar', tables.avar],
      ['fvar', tables.fvar],
      [
        'gvar',
        Buffer.concat([
          gvar.subarray(0, 8),
          u32(sharedStart),
          u16(kept.length, 1),
          u32(sharedStart + shared.length),
          u32(...at),
          shared,
          ...deltas,
        ]),
      ],
    )
  }
  const tag = (id) => {
    if (typeof id === 'string') return Buffer.concat([Buffer.from([63]), Buffer.from(id, 'latin1')])
    return Buffer.from([id === 10 || id === 11 ? id | 0xc0 : id])
  }
  const directory = Buffer.concat(output.flatMap(([id, data]) => [tag(id), base128(data.length)]))
  const body = Buffer.concat(output.map(([, data]) => data))
  const packed = brotliCompressSync(body, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
    },
  })
  const file = pad(Buffer.concat([Buffer.alloc(48), directory, packed]))
  file.write('wOF2', 0, 'latin1')
  file.writeUInt32BE(0x00010000, 4)
  file.writeUInt32BE(file.length, 8)
  file.writeUInt16BE(output.length, 12)
  file.writeUInt32BE(12 + output.reduce((sum, [, data]) => sum + 16 + pad(data).length, 0), 16)
  file.writeUInt32BE(packed.length, 20)
  file.writeUInt16BE(1, 24)
  writeFileSync(new URL(target, import.meta.url), file)
  console.log(target + ': ' + kept.length + ' glyphs, ' + file.length + ' bytes')
  console.log(
    'unicode-range: ' + codes.map((code) => 'U+' + code.toString(16).toUpperCase()).join(', ') + ';',
  )
}

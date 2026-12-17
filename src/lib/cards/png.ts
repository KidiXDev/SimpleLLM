const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

interface Chunk {
  type: string
  data: Uint8Array
}

export const isPng = (bytes: Uint8Array) => SIGNATURE.every((b, i) => bytes[i] === b)

function readChunks(bytes: Uint8Array): Chunk[] {
  if (!isPng(bytes)) throw new Error('Not a PNG file')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks: Chunk[] = []
  let offset = 8
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    chunks.push({ type, data: bytes.subarray(offset + 8, offset + 8 + length) })
    offset += 12 + length
    if (type === 'IEND') break
  }
  return chunks
}

// Spread-based fromCharCode overflows the stack on large cards.
const latin1Decoder = new TextDecoder('latin1')
const latin1 = (bytes: Uint8Array) => latin1Decoder.decode(bytes)

/** tEXt chunks as keyword → text (Latin-1, which is all card payloads use since they are base64). */
export function readTextChunks(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { type, data } of readChunks(bytes)) {
    if (type !== 'tEXt') continue
    const sep = data.indexOf(0)
    if (sep > 0) out[latin1(data.subarray(0, sep))] = latin1(data.subarray(sep + 1))
  }
  return out
}

function encodeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** Replaces tEXt chunks with the given keywords and inserts the new ones before IEND. */
export function writeTextChunks(bytes: Uint8Array, entries: Record<string, string>): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array(SIGNATURE)]
  for (const chunk of readChunks(bytes)) {
    if (chunk.type === 'tEXt') {
      const keyword = latin1(chunk.data.subarray(0, chunk.data.indexOf(0)))
      if (keyword in entries) continue
    }
    if (chunk.type === 'IEND') {
      for (const [keyword, text] of Object.entries(entries)) {
        const data = Uint8Array.from(`${keyword}\0${text}`, (c) => c.charCodeAt(0))
        parts.push(encodeChunk('tEXt', data))
      }
    }
    parts.push(encodeChunk(chunk.type, chunk.data))
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

export const base64ToUtf8 = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 32 * 1024
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export const utf8ToBase64 = (text: string) => bytesToBase64(new TextEncoder().encode(text))

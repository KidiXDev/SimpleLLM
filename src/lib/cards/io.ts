import { strFromU8, unzipSync } from 'fflate'

import { normalizeCard, toV2, type CardV3 } from './card'
import {
  base64ToUtf8,
  bytesToBase64,
  isPng,
  readTextChunks,
  utf8ToBase64,
  writeTextChunks,
} from './png'

export interface ImportedCard {
  card: CardV3
  avatar: string | null
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}

const extension = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''

const toDataUrl = (bytes: Uint8Array, ext: string) =>
  `data:${MIME[ext] ?? 'application/octet-stream'};base64,${bytesToBase64(bytes)}`

function fromPng(bytes: Uint8Array): ImportedCard {
  const chunks = readTextChunks(bytes)
  const payload = chunks['ccv3'] ?? chunks['chara']
  if (!payload) throw new Error('PNG has no character data')
  return { card: normalizeCard(JSON.parse(base64ToUtf8(payload))), avatar: toDataUrl(bytes, 'png') }
}

function fromCharx(bytes: Uint8Array): ImportedCard {
  const files = unzipSync(bytes)
  const json = files['card.json']
  if (!json) throw new Error('CHARX has no card.json')
  const card = normalizeCard(JSON.parse(strFromU8(json)))
  const assets = Array.isArray(card.data['assets']) ? (card.data['assets'] as unknown[]) : []
  const icon = assets.find(
    (a): a is { type: string; uri: string } =>
      typeof a === 'object' && a !== null && (a as { type?: unknown }).type === 'icon',
  )
  const path = icon?.uri.replace(/^embedd?ed:\/\//, '')
  const image = path ? files[path] : undefined
  return { card, avatar: image && path ? toDataUrl(image, extension(path)) : null }
}

export function parseCardFile(name: string, bytes: Uint8Array): ImportedCard {
  const ext = extension(name)
  if (ext === 'png' || isPng(bytes)) return fromPng(bytes)
  if (ext === 'charx') return fromCharx(bytes)
  if (ext === 'json')
    return { card: normalizeCard(JSON.parse(new TextDecoder().decode(bytes))), avatar: null }
  throw new Error(`Unsupported file: ${name}`)
}

/** Embeds the card as V2 (`chara`) and V3 (`ccv3`) so older and newer frontends can read it. */
export function cardToPng(card: CardV3, png: Uint8Array): Uint8Array {
  return writeTextChunks(png, {
    chara: utf8ToBase64(JSON.stringify(toV2(card))),
    ccv3: utf8ToBase64(JSON.stringify(card)),
  })
}

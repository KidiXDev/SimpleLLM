import { describe, expect, it } from 'vite-plus/test'

import { readMessage, viewDocument } from './view'

describe('plugin views', () => {
  it('keeps theme values from closing the bridge script', () => {
    const doc = viewDocument('<p>Hi</p>', { '--font-family': '</script><script>alert(1)' })
    expect(doc.match(/<\/script>/g)).toHaveLength(1)
    expect(doc).toContain('<body>\n<p>Hi</p>\n</body>')
  })

  it('reads only plugin messages as plain data within the size limit', () => {
    expect(readMessage({ simplellm: { text: 'hi', at: new Date(0) } })).toEqual({
      text: 'hi',
      at: '1970-01-01T00:00:00.000Z',
    })
    expect(readMessage({ simplellm: null })).toBeNull()
    expect(readMessage({ other: 1 })).toBeUndefined()
    expect(readMessage('text')).toBeUndefined()
    expect(readMessage({ simplellm: undefined })).toBeUndefined()
    expect(readMessage({ simplellm: 'x'.repeat(1_000_001) })).toBeUndefined()
  })
})

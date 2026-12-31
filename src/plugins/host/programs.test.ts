import { invoke } from '@tauri-apps/api/core'
import { beforeEach, expect, it, vi } from 'vite-plus/test'

import { createPrograms } from './programs'

type Emit = (event: object) => void
let emit: Emit = () => {}

vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    emit: Emit
    constructor(handler: Emit) {
      this.emit = handler
    }
  },
  invoke: vi.fn(async (cmd: string, args: { onEvent: { emit: Emit } }) => {
    if (cmd === 'program_start') emit = (event) => args.onEvent.emit(event)
  }),
}))

const SPEC = { command: 'server', args: ['--stdio'], env: {} }

beforeEach(() => vi.mocked(invoke).mockClear())

it('reads lines in order, waits for the next one and ends with the error output', async () => {
  const programs = createPrograms()
  const id = await programs.start(SPEC, new AbortController().signal)
  emit({ line: 'one' })
  emit({ line: 'two' })
  expect(await programs.read(id)).toBe('one')
  expect(await programs.read(id)).toBe('two')
  const next = programs.read(id)
  emit({ line: 'three' })
  expect(await next).toBe('three')
  emit({ end: 'It crashed' })
  await expect(programs.read(id)).rejects.toThrow('It crashed')
})

it('stops with its plugin and leaves the programs of others alone', async () => {
  const controller = new AbortController()
  const programs = createPrograms()
  const id = await programs.start(SPEC, controller.signal)
  await createPrograms().stop(id)
  expect(() => createPrograms().write(id, 'x')).toThrow('not running')
  expect(invoke).toHaveBeenCalledTimes(1)
  controller.abort()
  expect(invoke).toHaveBeenLastCalledWith('program_stop', { id })
})

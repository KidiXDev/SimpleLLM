import { Channel, invoke } from '@tauri-apps/api/core'

import { newId } from '@/lib/types'

type ProgramEvent = { line: string } | { end: string }

interface Program {
  lines: string[]
  ended: string | null
  wake(): void
}

export interface ProgramSpec {
  command: string
  args: string[]
  env: Record<string, string>
}

/** The long-running programs of one plugin. They stop with the signal they were started with. */
export function createPrograms() {
  const programs = new Map<string, Program>()

  function byId(id: string): Program {
    const program = programs.get(id)
    if (!program) throw new Error('This program is not running')
    return program
  }

  async function stop(id: string) {
    if (programs.delete(id)) await invoke<void>('program_stop', { id })
  }

  async function start(spec: ProgramSpec, signal: AbortSignal): Promise<string> {
    const id = newId()
    const program: Program = { lines: [], ended: null, wake: () => {} }
    const onEvent = new Channel<ProgramEvent>((event) => {
      if ('line' in event) program.lines.push(event.line)
      else program.ended = event.end
      program.wake()
    })
    await invoke<void>('program_start', { id, ...spec, onEvent })
    programs.set(id, program)
    if (signal.aborted) await stop(id)
    else signal.addEventListener('abort', () => void stop(id), { once: true })
    return id
  }

  const write = (id: string, text: string) => {
    byId(id)
    return invoke<void>('program_write', { id, text })
  }

  async function read(id: string): Promise<string> {
    const program = byId(id)
    while (!program.lines.length && program.ended === null) {
      await new Promise<void>((resolve) => (program.wake = resolve))
    }
    const line = program.lines.shift()
    if (line === undefined) throw new Error(program.ended ?? '')
    return line
  }

  return { start, stop, write, read }
}

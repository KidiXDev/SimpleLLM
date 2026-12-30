import { homeDir } from '@tauri-apps/api/path'
import { fetch } from '@tauri-apps/plugin-http'
import { ref } from 'vue'

import { SEARXNG_PORT, SEARXNG_URL } from '@/lib/searxng'
import { newId } from '@/lib/types'
import { runCommand } from '@/plugins/host/tools'

type DockerProblem = 'noDocker' | 'offline'
export type SearxngStatus = DockerProblem | 'missing' | 'stopped' | 'running'

interface PullEvent {
  id?: string
  text?: string
  current?: number
  total?: number
}

const NAME = 'simplellm-searxng'
// shortcut: pinned, so search engines that change can stop working; raise it with app releases.
const IMAGE = 'searxng/searxng:2026.12.29-66aa12c6f'
/** Compressed bytes of IMAGE, which Docker only tells once the download runs. */
export const DOWNLOAD_BYTES = 104_100_000
const CONFIG = '{use_default_settings: true, search: {formats: [html, json]}}'
const COMMAND_TIMEOUT = 60
const INSTALL_TIMEOUT = 1800
const READY_ATTEMPTS = 60
const READY_INTERVAL = 1000

export const STATUS_TEXT: Record<SearxngStatus, string> = {
  noDocker: 'Docker is not installed',
  offline: 'Docker is not running. Open it to continue.',
  missing: 'Not installed',
  stopped: 'Stopped',
  running: 'Running',
}

const status = ref<SearxngStatus>()
const busy = ref<string>()
const downloaded = ref<number>()

export const hasDockerProblem = (value?: SearxngStatus): value is DockerProblem =>
  value === 'noDocker' || value === 'offline'

async function execute(
  command: string,
  timeout = COMMAND_TIMEOUT,
  onOutput?: (line: string) => void,
): Promise<string> {
  const { code, output, timedOut } = await runCommand({
    id: newId(),
    root: await homeDir(),
    command,
    timeout,
    signal: new AbortController().signal,
    ...(onOutput && { onOutput }),
  })
  if (timedOut) throw new Error('Docker took too long')
  if (code !== 0) throw new Error(output.trim() || 'Docker failed')
  return output
}

export function installCommand(secret: string): string {
  const start = `echo '${CONFIG}' > /etc/searxng/settings.yml && exec /usr/local/searxng/entrypoint.sh`
  return [
    `docker run -d --name ${NAME} --restart unless-stopped`,
    `-p 127.0.0.1:${SEARXNG_PORT}:8080 -e SEARXNG_SECRET=${secret}`,
    `--entrypoint /bin/sh ${IMAGE} -c "${start}"`,
  ].join(' ')
}

export function parseStatus(output: string): SearxngStatus {
  const states = output.split('\n').map((line) => line.trim())
  if (states.includes('running')) return 'running'
  return states.some(Boolean) ? 'stopped' : 'missing'
}

function parsePullEvent(line: string): PullEvent {
  try {
    return JSON.parse(line) as PullEvent
  } catch {
    return {}
  }
}

/** Adds up the layers of a download from the JSON lines of `docker compose pull`. */
export function trackPull() {
  const layers = new Map<string, { current: number; total: number }>()
  let extracting = false
  return (line: string) => {
    const { id = '', text, current = 0, total = 0 } = parsePullEvent(line)
    const layer = layers.get(id)
    if (text === 'Downloading') layers.set(id, { current, total })
    else if (layer) layer.current = layer.total
    extracting ||= text === 'Extracting'
    const all = [...layers.values()]
    return {
      bytes: all.reduce((sum, l) => sum + l.current, 0),
      unpacking: extracting && all.every((l) => l.current === l.total),
    }
  }
}

const dockerProblem = (): Promise<DockerProblem> =>
  execute('docker --version').then(
    () => 'offline',
    () => 'noDocker',
  )

async function refresh() {
  status.value = await execute(`docker ps -a --filter name=${NAME} --format "{{.State}}"`).then(
    parseStatus,
    dockerProblem,
  )
}

async function waitUntilReady() {
  for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
    const ready = await fetch(`${SEARXNG_URL}/healthz`).then(
      (res) => res.ok,
      () => false,
    )
    if (ready) return
    await new Promise((resolve) => setTimeout(resolve, READY_INTERVAL))
  }
  throw new Error('SearXNG did not start')
}

async function download() {
  const track = trackPull()
  downloaded.value = 0
  const compose = `{services: {searxng: {image: ${IMAGE}}}}`
  await execute(
    `echo ${compose}| docker compose -p simplellm -f - --progress json pull`,
    INSTALL_TIMEOUT,
    (line) => {
      const { bytes, unpacking } = track(line)
      downloaded.value = unpacking ? undefined : bytes
      busy.value = unpacking ? 'Unpacking' : 'Downloading'
    },
  )
}

async function run(label: string, task: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = label
  try {
    await task()
    await refresh()
  } catch (e) {
    await refresh()
    if (hasDockerProblem(status.value)) {
      throw new Error(STATUS_TEXT[status.value], { cause: e })
    }
    throw e
  } finally {
    busy.value = undefined
    downloaded.value = undefined
  }
}

export function useSearxng() {
  return {
    status,
    busy,
    downloaded,
    refresh,
    install: () =>
      run('Downloading', async () => {
        // Compose can be missing. `docker run` then downloads, and explains a failure better.
        const pulled = await download().then(
          () => true,
          () => false,
        )
        downloaded.value = undefined
        if (pulled) busy.value = 'Starting'
        await execute(installCommand(newId()), INSTALL_TIMEOUT)
        await waitUntilReady()
      }),
    start: () =>
      run('Starting', async () => {
        await execute(`docker start ${NAME}`)
        await waitUntilReady()
      }),
    stop: () => run('Stopping', () => execute(`docker stop ${NAME}`)),
    remove: () =>
      run('Removing', async () => {
        await execute(`docker rm -f -v ${NAME}`)
        await execute(`docker image rm ${IMAGE}`)
      }),
  }
}

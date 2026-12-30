import { homeDir } from '@tauri-apps/api/path'
import { fetch } from '@tauri-apps/plugin-http'
import { ref } from 'vue'

import { SEARXNG_PORT, SEARXNG_URL } from '@/lib/searxng'
import { newId } from '@/lib/types'
import { runCommand } from '@/plugins/host/tools'

export type SearxngStatus = 'unavailable' | 'missing' | 'stopped' | 'running'

const NAME = 'simplellm-searxng'
// shortcut: pinned, so search engines that change can stop working; raise it with app releases.
const IMAGE = 'searxng/searxng:2026.12.29-66aa12c6f'
const CONFIG = '{use_default_settings: true, search: {formats: [html, json]}}'
const COMMAND_TIMEOUT = 60
const INSTALL_TIMEOUT = 1800
const READY_ATTEMPTS = 60
const READY_INTERVAL = 1000

const status = ref<SearxngStatus>()
const busy = ref<string>()

async function docker(args: string, timeout = COMMAND_TIMEOUT): Promise<string> {
  const { code, output, timedOut } = await runCommand({
    id: newId(),
    root: await homeDir(),
    command: `docker ${args}`,
    timeout,
    signal: new AbortController().signal,
  })
  if (timedOut) throw new Error('Docker took too long')
  if (code !== 0) throw new Error(output.trim() || 'Docker failed')
  return output
}

export function installCommand(secret: string): string {
  const start = `echo '${CONFIG}' > /etc/searxng/settings.yml && exec /usr/local/searxng/entrypoint.sh`
  return [
    `run -d --name ${NAME} --restart unless-stopped`,
    `-p 127.0.0.1:${SEARXNG_PORT}:8080 -e SEARXNG_SECRET=${secret}`,
    `--entrypoint /bin/sh ${IMAGE} -c "${start}"`,
  ].join(' ')
}

export function parseStatus(output: string): SearxngStatus {
  const states = output.split('\n').map((line) => line.trim())
  if (states.includes('running')) return 'running'
  return states.some(Boolean) ? 'stopped' : 'missing'
}

async function refresh() {
  status.value = await docker(`ps -a --filter name=${NAME} --format "{{.State}}"`).then(
    parseStatus,
    () => 'unavailable' as const,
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

async function run(label: string, task: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = label
  try {
    await task()
  } finally {
    await refresh()
    busy.value = undefined
  }
}

export function useSearxng() {
  return {
    status,
    busy,
    refresh,
    install: () =>
      run('Installing', async () => {
        await docker(installCommand(newId()), INSTALL_TIMEOUT)
        await waitUntilReady()
      }),
    start: () =>
      run('Starting', async () => {
        await docker(`start ${NAME}`)
        await waitUntilReady()
      }),
    stop: () => run('Stopping', () => docker(`stop ${NAME}`)),
    remove: () =>
      run('Removing', async () => {
        await docker(`rm -f -v ${NAME}`)
        await docker(`image rm ${IMAGE}`)
      }),
  }
}

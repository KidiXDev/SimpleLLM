import { router } from '@/router'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'

import { installBackend, requests, speed } from './backend'
import { scenarios } from './scenarios'

const POLL = 50
const QUIET_POLLS = 14

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function appReady() {
  while (!document.querySelector('main main, main textarea, main h1')) await sleep(POLL)
}

/** Resolves once no reply is running, or the running one waits for the user. */
async function settled() {
  const chats = useChats()
  const plugins = usePlugins()
  for (let quiet = 0; quiet < QUIET_POLLS; quiet++) {
    if (chats.busy && !Object.keys(plugins.pending).length) quiet = 0
    await sleep(POLL)
  }
}

async function play(name: string) {
  const scenario = scenarios[name]
  if (!scenario)
    throw new Error(`No scenario ${name}. Pick one of ${Object.keys(scenarios).join(', ')}`)
  const { prompt, permission } = scenario
  const chats = useChats()
  const chat = chats.byId(chats.create({ mode: permission ? 'agent' : 'chat' }).id)
  if (!chat) return
  chat.model = name
  if (chat.agent && permission) chat.agent.permission = permission
  await router.push(`/c/${chat.id}`)
  void chats.send(chat, prompt)
}

const query = new URLSearchParams(location.search)
speed.delay = Number(query.get('delay') ?? speed.delay)
installBackend()
await import('@/main')
await appReady()
const scenario = query.get('run')
if (scenario) await play(scenario)
Object.assign(window, { dev: { play, settled, requests } })

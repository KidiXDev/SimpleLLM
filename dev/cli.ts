import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { chromium, type Browser, type Page } from 'playwright-core'
import { createServer } from 'vite-plus'

import { scenarios } from './scenarios.ts'

const OUTPUT = resolve('node_modules/.ui')
const BROWSERS = ['msedge', 'chrome', undefined]
const ROLES = [
  'button',
  'link',
  'textbox',
  'tab',
  'switch',
  'checkbox',
  'combobox',
  'option',
  'radio',
  'menuitem',
] as const

const USAGE = `Usage: vp run ui <scenario | open:PAGE> [step...] [--delay 5] [--size 1280x800] [--dark]

Opens the app with a fake backend, sends the prompt of the scenario, then runs the steps in order.
open:PAGE opens a page such as open:settings or open:characters instead, and open: the empty chat.
Without steps it runs: done page

Scenarios:
${Object.entries(scenarios)
  .map(([name, { about }]) => `  ${name.padEnd(10)} ${about}`)
  .join('\n')}

Steps:
  done          Wait until the reply is finished or asks the user something
  wait:TEXT     Wait until the text is visible
  click:NAME    Click a control by its accessible name, the last one if several match
  drag:DX NAME  Drag a divider sideways by DX pixels, to the left if negative
  type:TEXT     Type into the focused field
  press:KEY     Press a key, such as Enter or Control+K
  page          Print the page as an accessibility tree
  shot[:FILE]   Save a screenshot and print its path
  requests      Save what was sent to the model and print the path
  eval:CODE     Print the result of JavaScript run in the page

Exits with 1 if a step fails or the page logs an error.
`

const print = (text: string) => process.stdout.write(`${text}\n`)

function save(name: string, content: string | Uint8Array) {
  const path = resolve(OUTPUT, name)
  mkdirSync(OUTPUT, { recursive: true })
  writeFileSync(path, content)
  print(path)
}

async function click(page: Page, name: string) {
  const named = (exact: boolean) =>
    ROLES.map((role) => page.getByRole(role, { name, exact })).reduce((a, b) => a.or(b))
  await named(false).last().waitFor()
  await ((await named(true).count()) ? named(true) : named(false)).last().click()
}

async function drag(page: Page, value: string) {
  const [distance = '', ...name] = value.split(' ')
  const divider = page.getByRole('separator', { name: name.join(' ') }).last()
  await divider.hover()
  const box = await divider.boundingBox()
  if (!box) throw new Error(`${name.join(' ')} is not visible`)
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.down()
  await page.mouse.move(x + Number(distance), y, { steps: 10 })
  await page.mouse.up()
}

const STEPS: Record<string, (page: Page, value: string) => Promise<unknown>> = {
  done: (page) => page.evaluate('dev.settled()'),
  wait: (page, text) => page.getByText(text).last().waitFor(),
  click,
  drag,
  type: (page, text) => page.keyboard.insertText(text),
  press: (page, key) => page.keyboard.press(key),
  page: async (page) => print(await page.locator('body').ariaSnapshot()),
  shot: async (page, file) => save(file || 'shot.png', await page.screenshot()),
  requests: async (page) =>
    save('requests.json', JSON.stringify(await page.evaluate('dev.requests'), null, 2)),
  eval: async (page, code) => print(JSON.stringify(await page.evaluate(code), null, 2)),
}

function parseStep(step: string) {
  const [name = ''] = step.split(':', 1)
  const run = STEPS[name]
  if (!run) throw new Error(`Unknown step ${step}\n\n${USAGE}`)
  return { step, run: (page: Page) => run(page, step.slice(name.length + 1)) }
}

async function launch(): Promise<Browser> {
  let failure: unknown
  for (const channel of BROWSERS) {
    try {
      return await chromium.launch({ channel })
    } catch (e) {
      failure = e
    }
  }
  throw new Error('Install Edge or Chrome, or run: vp exec playwright-core install chromium', {
    cause: failure,
  })
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      delay: { type: 'string', default: '5' },
      size: { type: 'string', default: '1280x800' },
      dark: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  })
  const [target, ...given] = positionals
  if (!target || values.help) {
    print(USAGE)
    return
  }
  const route = target.startsWith('open:') ? target.slice('open:'.length) : undefined
  if (route === undefined && !scenarios[target])
    throw new Error(`Unknown scenario ${target}\n\n${USAGE}`)
  const steps = (given.length ? given : ['done', 'page']).map(parseStep)
  const [width = 1280, height = 800] = values.size.split('x').map(Number)
  const query = new URLSearchParams({
    delay: values.delay,
    ...(route === undefined && { run: target }),
  })

  const server = await createServer({
    logLevel: 'error',
    cacheDir: resolve(OUTPUT, 'vite'),
    server: { port: 0, strictPort: false, hmr: false },
  })
  let browser: Browser | undefined
  try {
    await server.listen()
    browser = await launch()
    const page = await browser.newPage({
      viewport: { width, height },
      colorScheme: values.dark ? 'dark' : 'light',
    })
    page.setDefaultTimeout(15_000)
    page.on('console', (message) => {
      if (!['error', 'warning'].includes(message.type())) return
      print(`[${message.type()}] ${message.text()}`)
      if (message.type() === 'error') process.exitCode = 1
    })
    page.on('pageerror', (error) => {
      print(`[error] ${error.stack ?? error.message}`)
      process.exitCode = 1
    })
    const [origin = ''] = server.resolvedUrls?.local ?? []
    await page.goto(`${origin}dev/?${query.toString()}#/${route ?? ''}`)
    await page.waitForFunction('window.dev')
    for (const { step, run } of steps) {
      try {
        await run(page)
      } catch (e) {
        print(await page.locator('body').ariaSnapshot())
        const [reason] = (e as Error).message.split('\n')
        throw new Error(`Step ${step} failed: ${reason}`, { cause: e })
      }
    }
  } finally {
    await browser?.close()
    await server.close()
  }
}

main().catch((e: unknown) => {
  console.error((e as Error).message)
  process.exitCode = 1
})

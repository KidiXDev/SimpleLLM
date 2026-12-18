const THEME_VARS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'muted',
  'muted-foreground',
  'primary',
  'primary-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'border',
  'input',
  'ring',
  'radius',
]
const MAX_MESSAGE_CHARS = 1_000_000

export type Theme = Record<string, string>

export function currentTheme(): Theme {
  const root = getComputedStyle(document.documentElement)
  return {
    ...Object.fromEntries(THEME_VARS.map((v) => [`--${v}`, root.getPropertyValue(`--${v}`)])),
    'color-scheme': document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    '--font-family': getComputedStyle(document.body).fontFamily,
  }
}

// Tauri adds its IPC scripts to subframes on Windows; drop them before the plugin's scripts run.
const BRIDGE = `(() => {
  for (const key of ['__TAURI_INTERNALS__', '__TAURI__', '__TAURI_EVENT_PLUGIN_INTERNALS__', 'ipc']) {
    try { delete window[key]; } catch {}
  }
  const handlers = [];
  const send = parent.postMessage.bind(parent);
  const theme = (vars) => { for (const k in vars) document.documentElement.style.setProperty(k, vars[k]); };
  theme(THEME);
  window.simplellm = Object.freeze({
    post: (message) => send({ simplellm: message }, '*'),
    onMessage: (handler) => { handlers.push(handler); },
  });
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data) return;
    if (e.data.theme) theme(e.data.theme);
    if ('simplellm' in e.data) for (const h of handlers) h(e.data.simplellm);
  });
})();`

const STYLE = `html { background: var(--background); color: var(--foreground); }
body { margin: 0; padding: 1rem 1.5rem; font: 14px/1.5 var(--font-family, system-ui); }`

export function viewDocument(html: string, theme: Theme): string {
  const script = BRIDGE.replace('THEME', JSON.stringify(theme).replaceAll('<', '\\u003c'))
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}</style><script>${script}</script></head><body>\n${html}\n</body></html>`
}

/** Returns the plugin message a frame sent, or undefined for anything else. */
export function readMessage(data: unknown): unknown {
  if (typeof data !== 'object' || data === null || !('simplellm' in data)) return undefined
  const json = JSON.stringify(data.simplellm) as string | undefined
  if (json === undefined || json.length > MAX_MESSAGE_CHARS) return undefined
  return JSON.parse(json) as unknown
}

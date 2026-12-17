export interface MacroNames {
  char: string
  user: string
  original?: string
}

export const applyMacros = (text: string, names: MacroNames) =>
  text
    .replace(/\{\{char\}\}|<BOT>/gi, () => names.char)
    .replace(/\{\{user\}\}|<USER>/gi, () => names.user)
    .replace(/\{\{original\}\}/gi, () => names.original ?? '')

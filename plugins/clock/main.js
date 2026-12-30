function localTime(date = new Date()) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const hh = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const mm = String(Math.abs(offset) % 60).padStart(2, '0')
  return `${date.toLocaleString('sv-SE')} ${zone} (UTC${sign}${hh}:${mm})`
}

/** @type {import('../sdk').Plugin} */
const plugin = {
  activate(context) {
    context.tools.register({
      name: 'current_time',
      description: 'Get the current local date, time and time zone.',
      effect: 'none',
      parameters: { type: 'object', properties: {} },
      run: () => localTime(),
    })
    context.commands.register({
      id: 'show-time',
      label: 'Show current time',
      run: (command) => command.notify(localTime()),
    })
  },
}

module.exports = plugin

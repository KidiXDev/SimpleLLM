const countWords = (text) => (text.match(/\S+/g) ?? []).length

function toMarkdown(chat) {
  const turns = chat.messages.map(
    (m) => `**${m.role === 'user' ? 'You' : 'Assistant'}**\n\n${m.content}`,
  )
  return [`# ${chat.title}`, ...turns].join('\n\n')
}

const page = `
<style>
  textarea { box-sizing: border-box; width: 100%; height: 50vh; padding: 0.75rem; resize: vertical;
    font: inherit; color: inherit; background: var(--card); border: 1px solid var(--border);
    border-radius: var(--radius); outline: none; }
  textarea:focus { border-color: var(--ring); }
  p { color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
</style>
<textarea placeholder="Paste text" autofocus></textarea>
<p id="stats">0 words</p>
<script>
  const input = document.querySelector('textarea')
  input.addEventListener('input', () => simplellm.post({ text: input.value }))
  simplellm.onMessage((m) => {
    document.getElementById('stats').textContent =
      m.words + ' words · ' + m.characters + ' characters · ' + m.minutes + ' min read'
  })
</script>`

module.exports = {
  activate(context) {
    context.views.register({
      id: 'counter',
      title: 'Word counter',
      html: page,
      onMessage(message, view) {
        const words = countWords(message.text)
        view.post({ words, characters: message.text.length, minutes: Math.ceil(words / 230) })
      },
    })

    context.tools.register({
      name: 'count_words',
      description: 'Count the words in a piece of text.',
      effect: 'none',
      parameters: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      run: (args) => `${countWords(args.text)} words`,
    })

    context.commands.register({
      id: 'count-message',
      label: 'Count words',
      menus: ['message'],
      run: async (command) => command.notify(`${countWords(command.message?.content ?? '')} words`),
    })

    context.commands.register({
      id: 'copy-markdown',
      label: 'Copy as Markdown',
      menus: ['chat'],
      run: async (command) => {
        if (!command.chat) return
        await command.copy(toMarkdown(command.chat))
        command.notify('Copied')
      },
    })
  },
}

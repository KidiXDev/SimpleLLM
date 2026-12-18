const countWords = (text) => (text.match(/\S+/g) ?? []).length

function toMarkdown(chat) {
  const turns = chat.messages.map(
    (m) => `**${m.role === 'user' ? 'You' : 'Assistant'}**\n\n${m.content}`,
  )
  return [`# ${chat.title}`, ...turns].join('\n\n')
}

module.exports = {
  activate(context) {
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

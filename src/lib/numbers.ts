const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

export const formatTokens = (tokens: number) => compact.format(tokens)

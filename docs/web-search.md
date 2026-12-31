# Web search

With web search on, the model decides when to look something up and reads the results before it answers. Turn it on or off for a chat with `/search`.

Choose how to search in **Settings → Web search**:

| Option        | What you need   | How it works                                                                                            |
| ------------- | --------------- | ------------------------------------------------------------------------------------------------------- |
| **Keyless**   | Nothing         | Takes turns between Firecrawl, Exa, Parallel and Keenable. If one reaches its limit, it tries the next. |
| **Firecrawl** | A Firecrawl key | Uses your own Firecrawl account.                                                                        |
| **SearXNG**   | Docker          | Runs a search engine on your own computer. The app installs, starts and stops it for you.               |

Search only works with models that support tool calling.

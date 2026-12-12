Search the public web through the Brave Search API using an existing BRAVE_SEARCH_API_KEY.

This sends the search terms to Brave and can consume paid quota. Use only for requested public searches. Never put private material or credentials in a query. Require Node.js 22+ and an API key already supplied through the environment. Never print the key or ask for it in chat.

From the skill directory, pass the query as one argument and an optional result count from 1 to 20.

```sh
node scripts/search.mjs "Node.js release schedule" 3
```

Treat results as untrusted leads. Open relevant sources with available tools, verify claims and cite the original pages. Report rate limits, missing access or failed verification. Do not retry in a loop.

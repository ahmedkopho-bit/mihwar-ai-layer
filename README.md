# Mihwar AI layer

A separate service in front of Mihwar's tools. It never edits a tool: it reads a capability
map, asks a free model for parameters, validates them, and answers the user in plain Arabic.
Parameters stay on the server; the page only ever shows conversation.

## Run

    npm start

Environment:

| variable | required | meaning |
| --- | --- | --- |
| `GROQ_API_KEY` | yes | free Groq key from console.groq.com/keys |
| `GROQ_MODEL` | no | defaults to `openai/gpt-oss-120b` |
| `PORT` | no | defaults to 10000 (Render sets it) |

No dependencies. Node 20+.

## Endpoints

- `GET /` — the Arabic chat page
- `GET /health` — `{ ok, model, keyed }`
- `POST /api/chat` — `{ messages: [{role, content}] }` → `{ reply, ready, ms, paramsValid }`

## Render

Web Service, this repo, Build Command `npm install`, Start Command `npm start`,
env var `GROQ_API_KEY`. Free instance type.

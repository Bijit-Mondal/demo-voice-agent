# Nitro Voice Assistant

A full-stack real-time voice assistant built with [Vite](https://vite.dev/) + [Nitro](https://v3.nitro.build/). Speak to the assistant using push-to-talk, and get streaming audio responses powered by an LLM pipeline.

## Stack

- **Frontend** — Vite + vanilla TypeScript, push-to-talk UI over WebSocket
- **Backend** — Nitro WebSocket handler (`server/api/voice.ts`)
- **Transcription** — [Gladia](https://gladia.io) via `@ai-sdk/gladia`
- **LLM** — [OpenRouter](https://openrouter.ai) via `@openrouter/ai-sdk-provider`
- **Text-to-speech** — [LMNT](https://lmnt.com) via `@ai-sdk/lmnt`
- **Voice agent orchestration** — `voice-agent-ai-sdk`

## Getting started

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment variables

Copy the example env file and fill in your API keys:

```bash
cp .env.example .env
```

| Variable | Service | Get it at |
|---|---|---|
| `GLADIA_API_KEY` | Speech-to-text | [app.gladia.io](https://app.gladia.io) |
| `ELEVENLABS_API_KEY` | Text-to-speech (optional) | [elevenlabs.io](https://elevenlabs.io) |
| `OPENAI_API_KEY` | OpenAI models (optional) | [platform.openai.com](https://platform.openai.com) |
| `OPENROUTER_API_KEY` | LLM routing | [openrouter.ai/keys](https://openrouter.ai/keys) |
| `LMNT_API_KEY` | Text-to-speech | [app.lmnt.com](https://app.lmnt.com) |

### 3. Start the dev server

```bash
pnpm run dev
```

Open your browser and allow microphone access. Hold the **Hold to Talk** button to speak, release to send.

## Deploying

```bash
pnpm run build
pnpm run preview
```

See the [Nitro deployment docs](https://v3.nitro.build/deploy) for available deployment presets (Node, Bun, Cloudflare, Vercel, etc.).

> Make sure to set all required environment variables in your deployment environment.

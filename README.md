# TradeMinds — AI Trading Assistant

An autonomous AI agent built for traders. Ask questions about markets, get real-time streaming responses, and watch the agent use specialized tools to analyze sentiment, calculate risk, generate strategies, and identify technical levels.

## Tech Stack

TypeScript | Node.js | Express | Claude API | Server-Sent Events

## Features

- Autonomous agent loop with tool use
- Real-time streaming responses
- Market sentiment analysis
- Risk calculator
- Strategy generator
- Technical level analysis

## Run locally

```bash
npm install
```

Add your Anthropic API key to `.env`:

```
ANTHROPIC_API_KEY=sk-ant-...
PORT=3000
```

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Production build

```bash
npm run build
npm start
```

## API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/health` | GET | Health check |
| `/api/chat` | POST | Full agent response (JSON) |
| `/api/chat/stream` | POST | SSE streaming agent + response |

## Project structure

```
trading-assistant/
├── src/
│   ├── server.ts
│   ├── claude.ts
│   ├── agent.ts
│   ├── tools.ts
│   └── types.ts
├── public/
│   ├── index.html
│   ├── style.css
│   └── app.js
├── package.json
├── tsconfig.json
└── .env
```

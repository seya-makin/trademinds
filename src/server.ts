import dotenv from 'dotenv';
dotenv.config();

import path from 'path';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { runAgentLoop, runAgentLoopStream } from './agent';
import type {
  ApiErrorResponse,
  ChatMessage,
  ChatRequest,
  ChatResponse,
  HealthResponse,
  SseEvent,
} from './types';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '../public')));

function isValidChatMessage(msg: unknown): msg is ChatMessage {
  if (typeof msg !== 'object' || msg === null) return false;
  const record = msg as Record<string, unknown>;
  return (
    (record.role === 'user' || record.role === 'assistant') &&
    typeof record.content === 'string'
  );
}

function parseChatRequest(body: unknown): ChatRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  if (typeof record.message !== 'string' || record.message.trim().length === 0) {
    return null;
  }
  const historyRaw = Array.isArray(record.history) ? record.history : [];
  const history = historyRaw.filter(isValidChatMessage);
  return { message: record.message.trim(), history };
}

function sendSse(res: Response, event: SseEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

app.get('/api/health', (_req: Request, res: Response<HealthResponse>) => {
  res.json({
    status: 'ok',
    service: 'TradeMinds',
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/chat', async (req: Request, res: Response<ChatResponse | ApiErrorResponse>) => {
  const parsed = parseChatRequest(req.body);
  if (!parsed) {
    res.status(400).json({ error: 'Invalid request. Expected { message, history }.' });
    return;
  }

  const startTime = Date.now();

  try {
    const result = await runAgentLoop(parsed.message, parsed.history);
    const response: ChatResponse = {
      ...result,
      responseTimeMs: Date.now() - startTime,
    };
    res.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error';
    res.status(500).json({ error: message });
  }
});

app.post('/api/chat/stream', (req: Request, res: Response) => {
  const parsed = parseChatRequest(req.body);
  if (!parsed) {
    res.status(400).json({ error: 'Invalid request. Expected { message, history }.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const startTime = Date.now();

  void runAgentLoopStream(
    parsed.message,
    parsed.history,
    {
      onEvent: (event) => {
        sendSse(res, event);
        if (event.type === 'done' || event.type === 'error') {
          res.end();
        }
      },
    },
    startTime
  ).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Stream failed';
    sendSse(res, { type: 'error', message });
    res.end();
  });
});

app.use((_req: Request, res: Response<ApiErrorResponse>) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use(
  (
    err: Error,
    _req: Request,
    res: Response<ApiErrorResponse>,
    _next: NextFunction
  ): void => {
    console.error('[TradeMinds]', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error', details: err.message });
    }
  }
);

app.listen(PORT, () => {
  console.log(`TradeMinds server running at http://localhost:${PORT}`);
  console.log('ANTHROPIC_API_KEY:', process.env.ANTHROPIC_API_KEY);
});

export type MessageRole = 'user' | 'assistant';

export interface ChatMessage {
  role: MessageRole;
  content: string;
  timestamp?: string;
}

export interface ChatRequest {
  message: string;
  history: ChatMessage[];
}

export interface HealthResponse {
  status: 'ok';
  service: string;
  timestamp: string;
}

export interface AgentLoopResult {
  finalResponse: string;
  toolsUsed: string[];
  reasoning: string;
  iterations: number;
}

export interface ChatResponse extends AgentLoopResult {
  responseTimeMs: number;
}

export type AgentStatus = 'idle' | 'thinking' | 'using_tools' | 'responding';

export type SseEventType =
  | 'agent_update'
  | 'tool_use'
  | 'tool_result'
  | 'text_chunk'
  | 'reasoning'
  | 'error'
  | 'done';

export interface SseAgentUpdate {
  type: 'agent_update';
  status: AgentStatus;
  iteration: number;
}

export interface SseToolUse {
  type: 'tool_use';
  tool: string;
  input?: Record<string, unknown>;
}

export interface SseToolResult {
  type: 'tool_result';
  tool: string;
  summary: string;
}

export interface SseTextChunk {
  type: 'text_chunk';
  content: string;
}

export interface SseReasoning {
  type: 'reasoning';
  content: string;
}

export interface SseError {
  type: 'error';
  message: string;
}

export interface SseDone {
  type: 'done';
  toolsUsed: string[];
  iterations: number;
  reasoning: string;
  responseTimeMs: number;
}

export type SseEvent =
  | SseAgentUpdate
  | SseToolUse
  | SseToolResult
  | SseTextChunk
  | SseReasoning
  | SseError
  | SseDone;

export interface ApiErrorResponse {
  error: string;
  details?: string;
}

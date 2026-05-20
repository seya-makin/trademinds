import dotenv from 'dotenv';
dotenv.config();

import Anthropic from '@anthropic-ai/sdk';
import type {
  Message,
  MessageParam,
  Tool,
} from '@anthropic-ai/sdk/resources/messages/messages';
import type { ChatMessage } from './types';

export const MODEL = 'claude-sonnet-4-5';

export const SYSTEM_PROMPT = `You are TradeMinds, an expert AI trading assistant built for professional traders. You have deep knowledge of forex, crypto, indices and commodities markets. You analyze market conditions, explain trading concepts, assess risk, and help traders think through decisions. You are direct, precise and data-driven. You never give financial advice — you provide analysis and education. Always structure your responses clearly with key points highlighted.`;

function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_key_here') {
    throw new Error(
      'ANTHROPIC_API_KEY is not configured. Set a valid key in your .env file.'
    );
  }
  return new Anthropic({ apiKey });
}

export function toAnthropicMessages(history: ChatMessage[]): MessageParam[] {
  return history.map((msg) => ({
    role: msg.role,
    content: msg.content,
  }));
}

export async function* streamChatResponse(
  messages: MessageParam[],
  systemPrompt: string = SYSTEM_PROMPT
): AsyncGenerator<string, void, undefined> {
  const anthropic = getClient();

  try {
    const stream = anthropic.messages.stream({
      model: MODEL,
      max_tokens: 4096,
      system: systemPrompt,
      messages,
    });

    for await (const event of stream) {
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        yield event.delta.text;
      }
    }
  } catch (error) {
    console.log('Full error:', error);
    const message =
      error instanceof Error ? error.message : 'Unknown Claude API error';
    throw new Error(`Claude streaming failed: ${message}`);
  }
}

export async function generateCompletion(
  messages: MessageParam[],
  systemPrompt: string = SYSTEM_PROMPT,
  maxTokens: number = 2048
): Promise<string> {
  const anthropic = getClient();

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages,
    });

    const textBlocks = response.content.filter(
      (block) => block.type === 'text'
    );

    return textBlocks.map((block) => block.text).join('\n');
  } catch (error) {
    console.log('Full error:', error);
    const message =
      error instanceof Error ? error.message : 'Unknown Claude API error';
    throw new Error(`Claude API request failed: ${message}`);
  }
}

export async function createAgentMessage(
  messages: MessageParam[],
  tools: Tool[]
): Promise<Message> {
  const anthropic = getClient();

  try {
    return await anthropic.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: `${SYSTEM_PROMPT}

You are operating in agent mode. Use the provided tools when they will materially improve your analysis. When you have enough context from tools, provide a clear final answer. Be concise in tool reasoning.`,
      messages,
      tools,
    });
  } catch (error) {
    console.log('Full error:', error);
    const message =
      error instanceof Error ? error.message : 'Unknown Claude API error';
    throw new Error(`Claude agent request failed: ${message}`);
  }
}

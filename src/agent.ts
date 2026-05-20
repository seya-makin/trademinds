import dotenv from 'dotenv';
dotenv.config();

import type {
  Message,
  MessageParam,
  TextBlock,
  ToolResultBlockParam,
  ToolUseBlock,
} from '@anthropic-ai/sdk/resources/messages/messages';
import {
  createAgentMessage,
  streamChatResponse,
  toAnthropicMessages,
  SYSTEM_PROMPT,
} from './claude';
import {
  executeTool,
  isToolName,
  summarizeToolResult,
  TOOL_DEFINITIONS,
  type ToolName,
} from './tools';
import type {
  AgentLoopResult,
  AgentStatus,
  ChatMessage,
  SseEvent,
} from './types';

const MAX_ITERATIONS = 5;

export interface AgentStreamCallbacks {
  onEvent: (event: SseEvent) => void;
}

function extractTextFromMessage(message: Message): string {
  return message.content
    .filter((block): block is TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

function extractToolUses(message: Message): ToolUseBlock[] {
  return message.content.filter(
    (block): block is ToolUseBlock => block.type === 'tool_use'
  );
}

function buildAgentContext(
  userMessage: string,
  history: ChatMessage[],
  toolObservations: string[]
): MessageParam[] {
  const messages = toAnthropicMessages(history);
  messages.push({ role: 'user', content: userMessage });

  if (toolObservations.length > 0) {
    messages.push({
      role: 'user',
      content: `Tool observations from this session:\n${toolObservations.join('\n\n')}`,
    });
  }

  return messages;
}

export async function runAgentLoop(
  userMessage: string,
  conversationHistory: ChatMessage[]
): Promise<AgentLoopResult> {
  const toolsUsed: string[] = [];
  const reasoningSteps: string[] = [];
  const toolObservations: string[] = [];
  let iterations = 0;
  let agentMessages: MessageParam[] = [
    ...toAnthropicMessages(conversationHistory),
    { role: 'user', content: userMessage },
  ];

  while (iterations < MAX_ITERATIONS) {
    iterations += 1;
    reasoningSteps.push(`Iteration ${iterations}: evaluating query and available tools.`);

    const response = await createAgentMessage(agentMessages, TOOL_DEFINITIONS);
    const toolUses = extractToolUses(response);

    if (response.stop_reason === 'tool_use' && toolUses.length > 0) {
      reasoningSteps.push(
        `Selected ${toolUses.length} tool(s): ${toolUses.map((t) => t.name).join(', ')}.`
      );

      const toolResultBlocks: ToolResultBlockParam[] = [];

      for (const toolUse of toolUses) {
        if (!isToolName(toolUse.name)) {
          toolResultBlocks.push({
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: `Unknown tool: ${toolUse.name}`,
            is_error: true,
          });
          continue;
        }

        const toolName = toolUse.name;
        toolsUsed.push(toolName);

        try {
          const input =
            typeof toolUse.input === 'object' && toolUse.input !== null
              ? (toolUse.input as Record<string, unknown>)
              : {};
          const result = await executeTool(toolName, input);
          const summary = summarizeToolResult(toolName, result);
          toolObservations.push(`[${toolName}] ${summary}\n${JSON.stringify(result, null, 2)}`);

          toolResultBlocks.push({
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: JSON.stringify(result),
          });
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : 'Tool execution failed';
          toolResultBlocks.push({
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: errMsg,
            is_error: true,
          });
        }
      }

      agentMessages = [
        ...agentMessages,
        { role: 'assistant', content: response.content },
        { role: 'user', content: toolResultBlocks },
      ];
      continue;
    }

    const text = extractTextFromMessage(response);
    if (text.trim().length > 0) {
      return {
        finalResponse: text,
        toolsUsed: [...new Set(toolsUsed)],
        reasoning: reasoningSteps.join(' '),
        iterations,
      };
    }

    break;
  }

  const synthesisMessages = buildAgentContext(
    userMessage,
    conversationHistory,
    toolObservations
  );

  let finalText = '';
  for await (const chunk of streamChatResponse(synthesisMessages, SYSTEM_PROMPT)) {
    finalText += chunk;
  }

  return {
    finalResponse:
      finalText.trim() ||
      'I analyzed your request but could not produce a final synthesis. Please try rephrasing your question.',
    toolsUsed: [...new Set(toolsUsed)],
    reasoning: reasoningSteps.join(' '),
    iterations,
  };
}

export async function runAgentLoopStream(
  userMessage: string,
  conversationHistory: ChatMessage[],
  callbacks: AgentStreamCallbacks,
  startTime: number
): Promise<void> {
  const { onEvent } = callbacks;
  const toolsUsed: string[] = [];
  const reasoningSteps: string[] = [];
  const toolObservations: string[] = [];
  let iterations = 0;

  let agentMessages: MessageParam[] = [
    ...toAnthropicMessages(conversationHistory),
    { role: 'user', content: userMessage },
  ];

  const emitStatus = (status: AgentStatus, iteration: number): void => {
    onEvent({ type: 'agent_update', status, iteration });
  };

  try {
    while (iterations < MAX_ITERATIONS) {
      iterations += 1;
      emitStatus('thinking', iterations);
      reasoningSteps.push(`Iteration ${iterations}: analyzing request.`);
      onEvent({ type: 'reasoning', content: reasoningSteps[reasoningSteps.length - 1] ?? '' });

      const response = await createAgentMessage(agentMessages, TOOL_DEFINITIONS);
      const toolUses = extractToolUses(response);

      if (response.stop_reason === 'tool_use' && toolUses.length > 0) {
        emitStatus('using_tools', iterations);
        reasoningSteps.push(`Invoking tools: ${toolUses.map((t) => t.name).join(', ')}.`);

        const toolResultBlocks: ToolResultBlockParam[] = [];

        for (const toolUse of toolUses) {
          if (!isToolName(toolUse.name)) continue;

          const toolName: ToolName = toolUse.name;
          onEvent({
            type: 'tool_use',
            tool: toolName,
            input:
              typeof toolUse.input === 'object' && toolUse.input !== null
                ? (toolUse.input as Record<string, unknown>)
                : undefined,
          });

          toolsUsed.push(toolName);

          try {
            const input =
              typeof toolUse.input === 'object' && toolUse.input !== null
                ? (toolUse.input as Record<string, unknown>)
                : {};
            const result = await executeTool(toolName, input);
            const summary = summarizeToolResult(toolName, result);
            toolObservations.push(
              `[${toolName}] ${summary}\n${JSON.stringify(result, null, 2)}`
            );

            onEvent({ type: 'tool_result', tool: toolName, summary });

            toolResultBlocks.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: JSON.stringify(result),
            });
          } catch (error) {
            const errMsg =
              error instanceof Error ? error.message : 'Tool execution failed';
            toolResultBlocks.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: errMsg,
              is_error: true,
            });
          }
        }

        agentMessages = [
          ...agentMessages,
          { role: 'assistant', content: response.content },
          { role: 'user', content: toolResultBlocks },
        ];
        continue;
      }

      const directText = extractTextFromMessage(response);
      if (directText.trim().length > 0) {
        emitStatus('responding', iterations);
        for (const word of directText.split(/(\s+)/)) {
          if (word.length > 0) {
            onEvent({ type: 'text_chunk', content: word });
            await delay(12);
          }
        }

        onEvent({
          type: 'done',
          toolsUsed: [...new Set(toolsUsed)],
          iterations,
          reasoning: reasoningSteps.join(' '),
          responseTimeMs: Date.now() - startTime,
        });
        return;
      }

      break;
    }

    emitStatus('responding', iterations);
    const synthesisMessages = buildAgentContext(
      userMessage,
      conversationHistory,
      toolObservations
    );

    let streamed = '';
    for await (const chunk of streamChatResponse(synthesisMessages, SYSTEM_PROMPT)) {
      streamed += chunk;
      onEvent({ type: 'text_chunk', content: chunk });
    }

    if (!streamed.trim()) {
      onEvent({
        type: 'text_chunk',
        content:
          'I completed tool analysis but could not stream a final response. Please retry.',
      });
    }

    onEvent({
      type: 'done',
      toolsUsed: [...new Set(toolsUsed)],
      iterations,
      reasoning: reasoningSteps.join(' '),
      responseTimeMs: Date.now() - startTime,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Agent loop failed';
    onEvent({ type: 'error', message });
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

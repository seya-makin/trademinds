/**
 * TradeMinds frontend — SSE streaming chat client
 */

/** @typedef {'user' | 'assistant'} MessageRole */
/** @typedef {{ role: MessageRole, content: string, timestamp?: string }} ChatMessage */

const messagesEl = document.getElementById('messages');
const emptyStateEl = document.getElementById('empty-state');
const chatForm = document.getElementById('chat-form');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const analyzingTextEl = document.getElementById('analyzing-text');
const connectionStatusEl = document.getElementById('connection-status');

/** @type {ChatMessage[]} */
let conversationHistory = [];
let isStreaming = false;

/**
 * Render markdown as HTML (marked.js from CDN).
 * @param {HTMLElement} element
 * @param {string} text
 */
function renderMarkdown(element, text) {
  if (typeof marked !== 'undefined' && marked.parse) {
    element.innerHTML = marked.parse(text);
    element.classList.add('markdown-body');
  } else {
    element.textContent = text;
    element.classList.remove('markdown-body');
  }
}

/**
 * @param {HTMLElement} bubble
 */
function initStreamingBubble(bubble) {
  bubble.innerHTML = '';
  bubble.classList.add('is-streaming');
  const plain = document.createElement('span');
  plain.className = 'stream-plain';
  const cursor = document.createElement('span');
  cursor.className = 'stream-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  cursor.textContent = '▋';
  bubble.appendChild(plain);
  bubble.appendChild(cursor);
}

/**
 * @param {HTMLElement} bubble
 * @param {string} text
 */
function updateStreamingPlainText(bubble, text) {
  let plain = bubble.querySelector('.stream-plain');
  if (!plain) {
    initStreamingBubble(bubble);
    plain = bubble.querySelector('.stream-plain');
  }
  if (plain) {
    plain.textContent = text;
  }
}

/**
 * @param {HTMLElement} bubble
 * @param {string} text
 */
function finalizeAiBubble(bubble, text) {
  bubble.classList.remove('is-streaming');
  if (!text.trim()) {
    bubble.textContent = 'No response received. Please try again.';
    bubble.classList.remove('markdown-body');
    return;
  }
  renderMarkdown(bubble, text);
}

/**
 * @param {HTMLElement} panel
 * @param {string} text
 */
function setAnalysisContent(panel, text) {
  if (!text.trim()) {
    panel.textContent = '';
    panel.classList.remove('markdown-body');
    return;
  }
  renderMarkdown(panel, text);
}

init();

function init() {
  chatForm.addEventListener('submit', handleSubmit);
  document.querySelectorAll('.quick-prompt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prompt = btn.getAttribute('data-prompt');
      if (prompt && !isStreaming) {
        messageInput.value = prompt;
        void sendMessage(prompt);
      }
    });
  });
  checkHealth();
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    if (res.ok) {
      connectionStatusEl.classList.remove('offline');
      connectionStatusEl.querySelector('.live-text').textContent = 'Live';
    } else {
      throw new Error('Health check failed');
    }
  } catch {
    connectionStatusEl.classList.add('offline');
    connectionStatusEl.querySelector('.live-text').textContent = 'Offline';
  }
}

/**
 * @param {SubmitEvent} e
 */
async function handleSubmit(e) {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text || isStreaming) return;
  messageInput.value = '';
  await sendMessage(text);
}

/**
 * @param {string} text
 */
async function sendMessage(text) {
  if (isStreaming) return;
  isStreaming = true;
  setInputEnabled(false);
  showAnalyzing(true);
  hideEmptyState();

  appendMessage('user', text);
  conversationHistory.push({ role: 'user', content: text, timestamp: now() });

  const assistantEl = appendMessage('assistant', '', { streaming: true });
  const bubbleEl = assistantEl.querySelector('.message-bubble');
  const metaEl = assistantEl.querySelector('.message-meta');

  const toolsContainer = document.createElement('div');
  toolsContainer.className = 'message-tools';
  assistantEl.appendChild(toolsContainer);

  const analysisToggle = document.createElement('button');
  analysisToggle.type = 'button';
  analysisToggle.className = 'analysis-toggle';
  analysisToggle.textContent = 'Show analysis';
  const analysisPanel = document.createElement('div');
  analysisPanel.className = 'analysis-panel';
  assistantEl.appendChild(analysisToggle);
  assistantEl.appendChild(analysisPanel);

  if (metaEl) {
    assistantEl.appendChild(metaEl);
  }

  let hasAnalysis = false;
  analysisToggle.style.display = 'none';

  analysisToggle.addEventListener('click', () => {
    const open = analysisPanel.classList.toggle('open');
    analysisToggle.textContent = open ? 'Hide analysis' : 'Show analysis';
  });

  /** @type {string[]} */
  const toolsUsed = [];
  let fullText = '';
  let reasoningText = '';

  try {
    const response = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: conversationHistory.slice(0, -1),
      }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(err.error || `HTTP ${response.status}`);
    }

    if (!response.body) {
      throw new Error('Streaming not supported by this browser.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const payload = line.slice(6).trim();
        if (!payload) continue;

        /** @type {Record<string, unknown>} */
        let event;
        try {
          event = JSON.parse(payload);
        } catch {
          continue;
        }

        switch (event.type) {
          case 'tool_use': {
            const tool = String(event.tool ?? '');
            if (tool && !toolsUsed.includes(tool)) {
              toolsUsed.push(tool);
              addToolChip(toolsContainer, tool);
            }
            break;
          }
          case 'reasoning': {
            const content = String(event.content ?? '');
            if (content) {
              reasoningText += (reasoningText ? ' ' : '') + content;
              analysisPanel.textContent = reasoningText;
              if (!hasAnalysis) {
                hasAnalysis = true;
                analysisToggle.style.display = 'inline';
              }
            }
            break;
          }
          case 'text_chunk': {
            const chunk = String(event.content ?? '');
            fullText += chunk;
            if (bubbleEl) {
              updateStreamingPlainText(bubbleEl, fullText);
            }
            scrollToBottom();
            break;
          }
          case 'done': {
            const doneTools = Array.isArray(event.toolsUsed) ? event.toolsUsed : toolsUsed;
            if (typeof event.reasoning === 'string' && event.reasoning.trim()) {
              reasoningText = event.reasoning;
              hasAnalysis = true;
              analysisToggle.style.display = 'inline';
            }
            doneTools.forEach((t) => {
              const name = String(t);
              if (!toolsUsed.includes(name)) {
                toolsUsed.push(name);
                addToolChip(toolsContainer, name);
              }
            });
            break;
          }
          case 'error':
            throw new Error(String(event.message ?? 'Stream error'));
          default:
            break;
        }
      }
    }

    if (bubbleEl) {
      finalizeAiBubble(bubbleEl, fullText);
    }

    if (hasAnalysis) {
      setAnalysisContent(analysisPanel, reasoningText);
    }

    if (!hasAnalysis) {
      analysisToggle.remove();
      analysisPanel.remove();
    }

    conversationHistory.push({
      role: 'assistant',
      content: fullText.trim() || 'No response.',
      timestamp: now(),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Something went wrong.';
    if (bubbleEl) {
      showErrorInBubble(bubbleEl, msg);
      assistantEl.classList.add('error');
    }
    analysisToggle.remove();
    analysisPanel.remove();
  } finally {
    isStreaming = false;
    setInputEnabled(true);
    showAnalyzing(false);
    scrollToBottom();
    messageInput.focus();
  }
}

/**
 * @param {HTMLElement} bubble
 * @param {string} msg
 */
function showErrorInBubble(bubble, msg) {
  bubble.classList.remove('is-streaming', 'markdown-body');
  bubble.textContent = msg.startsWith('Error:') ? msg : `Error: ${msg}`;
}

/**
 * @param {MessageRole} role
 * @param {string} content
 * @param {{ streaming?: boolean, error?: boolean }} [opts]
 */
function appendMessage(role, content, opts = {}) {
  const wrapper = document.createElement('div');
  wrapper.className = `message ${role}`;
  if (opts.error) {
    wrapper.classList.add('error');
  }

  if (role === 'assistant') {
    const label = document.createElement('div');
    label.className = 'ai-label';
    label.textContent = 'TradeMinds';
    wrapper.appendChild(label);
  }

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';

  if (role === 'assistant') {
    if (opts.streaming) {
      initStreamingBubble(bubble);
    } else if (opts.error) {
      showErrorInBubble(bubble, content);
    } else if (content) {
      renderMarkdown(bubble, content);
    }
  } else {
    bubble.textContent = content;
  }

  wrapper.appendChild(bubble);

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.textContent = now();
  wrapper.appendChild(meta);

  messagesEl.appendChild(wrapper);
  scrollToBottom();
  return wrapper;
}

function hideEmptyState() {
  emptyStateEl.classList.add('hidden');
  messagesEl.classList.remove('hidden');
}

function showEmptyState() {
  if (conversationHistory.length === 0) {
    emptyStateEl.classList.remove('hidden');
    messagesEl.classList.add('hidden');
    messagesEl.innerHTML = '';
  }
}

/**
 * @param {HTMLElement} container
 * @param {string} tool
 */
function addToolChip(container, tool) {
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.textContent = formatToolName(tool);
  container.appendChild(chip);
}

/**
 * @param {boolean} show
 */
function showAnalyzing(show) {
  analyzingTextEl.classList.toggle('hidden', !show);
}

/**
 * @param {boolean} enabled
 */
function setInputEnabled(enabled) {
  messageInput.disabled = !enabled;
  sendBtn.disabled = !enabled;
}

function scrollToBottom() {
  const scrollEl = document.querySelector('.chat-scroll');
  if (scrollEl) {
    scrollEl.scrollTop = scrollEl.scrollHeight;
  }
}

function now() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * @param {string} name
 */
function formatToolName(name) {
  return name
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

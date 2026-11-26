import { randomUUID } from 'node:crypto';
import { ApiError, required } from '../types/api.js';
import type { ChatMessage, Conversation, ConversationSummary } from '../types/v3.js';
import { LocalJsonStore } from './storage.service.js';
import { redact } from './log.service.js';

const CHAT_FILE = 'conversations.json';
const MAX_CONVERSATIONS = 100;
const MAX_MESSAGES_PER_CONVERSATION = 200;

export class ChatService {
  private conversations: Conversation[] | null = null;
  private activeStreams = new Map<string, AbortController>();

  constructor(private store: LocalJsonStore) {}

  private async load(): Promise<Conversation[]> {
    if (!this.conversations) {
      const saved = await this.store.read<Conversation[]>(CHAT_FILE, []);
      this.conversations = Array.isArray(saved) ? saved.slice(0, MAX_CONVERSATIONS) : [];
    }
    return this.conversations;
  }

  private async save(): Promise<void> {
    if (!this.conversations) return;
    this.conversations.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    this.conversations = this.conversations.slice(0, MAX_CONVERSATIONS);
    await this.store.write(CHAT_FILE, this.conversations);
  }

  async list(): Promise<ConversationSummary[]> {
    const items = await this.load();
    return items.map(c => ({
      id: c.id,
      title: c.title,
      model: c.model,
      messageCount: c.messages.length,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  }

  async get(id: string): Promise<Conversation> {
    const items = await this.load();
    const found = items.find(c => c.id === id);
    if (!found) throw new ApiError('CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.', 404);
    return found;
  }

  async create(input: { title?: unknown; model?: unknown }): Promise<Conversation> {
    const items = await this.load();
    const now = new Date().toISOString();
    const title = typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, 120)
      : 'Hội thoại mới';
    const model = typeof input.model === 'string' && input.model.trim()
      ? input.model.trim().slice(0, 200)
      : 'auto:free';
    const conversation: Conversation = {
      id: randomUUID(),
      title,
      model,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    items.unshift(conversation);
    await this.save();
    return conversation;
  }

  async rename(id: string, titleInput: unknown): Promise<Conversation> {
    const title = required(titleInput, 'title').slice(0, 120);
    const conv = await this.get(id);
    conv.title = title;
    conv.updatedAt = new Date().toISOString();
    await this.save();
    return conv;
  }

  async remove(id: string): Promise<void> {
    this.abortStream(id);
    const items = await this.load();
    const idx = items.findIndex(c => c.id === id);
    if (idx === -1) throw new ApiError('CONVERSATION_NOT_FOUND', 'Không tìm thấy hội thoại.', 404);
    items.splice(idx, 1);
    await this.save();
  }

  async clearAll(): Promise<void> {
    for (const controller of this.activeStreams.values()) controller.abort();
    this.activeStreams.clear();
    this.conversations = [];
    await this.save();
  }

  async appendMessage(
    id: string,
    message: Omit<ChatMessage, 'id' | 'createdAt'>,
    extraSecrets: string[] = [],
  ): Promise<ChatMessage> {
    const conv = await this.get(id);
    const safeContent = redact(message.content, {}, extraSecrets);
    const entry: ChatMessage = {
      id: randomUUID(),
      role: message.role,
      content: safeContent,
      ...(message.model ? { model: message.model } : {}),
      createdAt: new Date().toISOString(),
      ...(message.usage ? { usage: message.usage } : {}),
      ...(message.error ? { error: message.error } : {}),
    };
    conv.messages.push(entry);
    if (conv.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
      conv.messages = conv.messages.slice(-MAX_MESSAGES_PER_CONVERSATION);
    }
    if (conv.title === 'Hội thoại mới' && message.role === 'user' && safeContent.trim()) {
      conv.title = safeContent.trim().replace(/\s+/g, ' ').slice(0, 60);
    }
    if (message.model) conv.model = message.model;
    conv.updatedAt = entry.createdAt;
    await this.save();
    return entry;
  }

  async removeLastAssistantMessage(id: string): Promise<Conversation> {
    const conv = await this.get(id);
    if (conv.messages.length > 0 && conv.messages[conv.messages.length - 1]?.role === 'assistant') {
      conv.messages.pop();
      conv.updatedAt = new Date().toISOString();
      await this.save();
    }
    return conv;
  }

  registerStream(conversationId: string): AbortController {
    this.abortStream(conversationId);
    const controller = new AbortController();
    this.activeStreams.set(conversationId, controller);
    return controller;
  }

  releaseStream(conversationId: string, controller: AbortController): void {
    if (this.activeStreams.get(conversationId) === controller) {
      this.activeStreams.delete(conversationId);
    }
  }

  abortStream(conversationId: string): boolean {
    const controller = this.activeStreams.get(conversationId);
    if (!controller) return false;
    controller.abort();
    this.activeStreams.delete(conversationId);
    return true;
  }

  async exportConversation(id: string, format: 'json' | 'markdown'): Promise<{ filename: string; contentType: string; body: string }> {
    const conv = await this.get(id);
    const slug = conv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'conversation';
    if (format === 'markdown') {
      const lines = [
        `# ${conv.title}`,
        '',
        `- **Model:** ${conv.model}`,
        `- **Tạo lúc:** ${conv.createdAt}`,
        `- **Cập nhật:** ${conv.updatedAt}`,
        '',
        '---',
        '',
      ];
      for (const msg of conv.messages) {
        lines.push(`## ${msg.role === 'user' ? 'Người dùng' : msg.role === 'assistant' ? 'AI' : 'Hệ thống'} (${msg.createdAt})`);
        lines.push('');
        lines.push(msg.content);
        lines.push('');
      }
      return {
        filename: `${slug}.md`,
        contentType: 'text/markdown; charset=utf-8',
        body: lines.join('\n'),
      };
    }
    return {
      filename: `${slug}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(conv, null, 2) + '\n',
    };
  }
}

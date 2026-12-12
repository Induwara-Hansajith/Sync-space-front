import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { AIAssistantAction, AiMessage, Channel, Note, User } from '../../types';
import { aiApi } from '../../services/api';
import {
  Bot,
  Check,
  Copy,
  FileText,
  ListTodo,
  Loader2,
  Plus,
  Send,
  Sparkles,
  WandSparkles,
  X,
} from 'lucide-react';

interface AiSidebarProps {
  user: User;
  activeNote: Note | null;
  activeChannel: Channel | null;
  onInsertResponse: (message: AiMessage) => void;
  onSendToChannel: (content: string) => void;
  onNotify: (message: string) => void;
  onClose: () => void;
}

const QUICK_ACTIONS: (AIAssistantAction & { icon: typeof Sparkles | typeof ListTodo | typeof FileText | typeof WandSparkles })[] = [
  { id: 'SUMMARIZE', label: 'Summarize note', description: 'Key ideas and takeaways', icon: Sparkles },
  { id: 'TASKS', label: 'Extract tasks', description: 'Turn decisions into a checklist', icon: ListTodo },
  { id: 'MEETING_NOTES', label: 'Meeting notes', description: 'Create a concise meeting recap', icon: FileText },
  { id: 'EXPLAIN_CODE', label: 'Explain code', description: 'Explain the first code block', icon: WandSparkles },
] as const;

type QuickActionId = AIAssistantAction['id'];

const aiFailureMessage = (error: unknown) => {
  if (!axios.isAxiosError(error)) {
    return 'The AI request failed. Check the AI service connection and try again.';
  }
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return 'The AI response timed out. Check that the local model is running and try again.';
  }
  if (error.response?.status === 404) {
    return 'The AI model endpoint returned 404. Check the Ollama URL and that the syncspace-ai model is installed.';
  }
  if (error.response?.status) {
    return `The AI service returned HTTP ${error.response.status}. Check the AI service logs and try again.`;
  }
  return 'The AI service could not be reached. Check the gateway and AI service connection.';
};

export const AiSidebar: React.FC<AiSidebarProps> = ({
  user,
  activeNote,
  activeChannel,
  onInsertResponse,
  onSendToChannel,
  onNotify,
  onClose,
}) => {
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      id: 'ai-welcome',
      sender: 'AI',
      content: `Hi ${user.displayName}. I can help with the current note and channel. Choose an action or ask a question.`,
      timestamp: new Date().toISOString(),
    },
  ]);
  const [inputQuestion, setInputQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeAction, setActiveAction] = useState<QuickActionId | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const addResponse = (content: string, actionType: AiMessage['actionType']) => {
    setMessages((current) => [...current, {
      id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'AI',
      content,
      timestamp: new Date().toISOString(),
      isActionOutput: true,
      actionType,
    }]);
  };

  const runQuickAction = async (action: QuickActionId) => {
    if (!activeNote || isLoading) return;
    setIsLoading(true);
    setActiveAction(action);
    try {
      if (action === 'SUMMARIZE') {
        const result = await aiApi.summarizeNote(activeNote.title, activeNote.blocks);
        addResponse(result.summary, 'SUMMARIZE');
      } else if (action === 'TASKS') {
        const result = await aiApi.extractTasks(activeNote.title, activeNote.blocks);
        addResponse(result.tasks, 'TASKS');
      } else if (action === 'MEETING_NOTES') {
        const result = await aiApi.askQuestion(
          'Create concise meeting notes from the provided note. Include decisions, discussion points, and follow-ups only when supported by the content.',
          { title: activeNote.title, blocks: activeNote.blocks }
        );
        addResponse(result.answer, 'MEETING_NOTES');
      } else {
        const code = activeNote.blocks.find((block) => block.type === 'CODE');
        if (!code) {
          onNotify('This note does not contain a code block to explain.');
          return;
        }
        const result = await aiApi.askQuestion(
          `Explain this ${code.metadata?.language || ''} code clearly, covering its purpose and important parts:\n\n${code.content}`,
          { title: activeNote.title, blocks: activeNote.blocks }
        );
        addResponse(result.answer, 'EXPLAIN_CODE');
      }
    } catch (error) {
      onNotify(aiFailureMessage(error));
    } finally {
      setIsLoading(false);
      setActiveAction(null);
    }
  };

  const handleAskQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    const question = inputQuestion.trim();
    if (!question || isLoading) return;
    setInputQuestion('');
    setMessages((current) => [...current, {
      id: `user-${Date.now()}`,
      sender: 'USER',
      content: question,
      timestamp: new Date().toISOString(),
    }]);
    setIsLoading(true);
    try {
      const result = await aiApi.askQuestion(question, {
        title: activeNote?.title || activeChannel?.name || 'Workspace',
        blocks: activeNote?.blocks || [],
      });
      addResponse(result.answer, 'ASK');
    } catch (error) {
      onNotify(aiFailureMessage(error));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async (message: AiMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onNotify('Could not copy the response to the clipboard.');
    }
  };

  return (
    <aside className="flex h-full min-h-0 w-full flex-col border-l border-discordHairline bg-discordDark">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-discordHairline px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-400/15 text-indigo-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-100">SyncSpace Copilot</h2>
            <p className="text-[10px] text-slate-500">Note-aware assistance</p>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close AI assistant" title="Close AI assistant" className="rounded-md p-1.5 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200">
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="border-b border-discordHairline px-4 py-3">
        <div className="flex items-start gap-2.5">
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-slate-200">{activeNote?.title || activeChannel?.name || 'Workspace'}</div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              Context · {activeNote ? `${activeNote.blocks.length} blocks` : activeChannel?.category || 'No note selected'}
            </div>
          </div>
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-discordHairline p-3">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => void runQuickAction(action.id)}
              disabled={!activeNote || isLoading}
              className="rounded-xl border border-discordHairline bg-white/[0.025] p-2.5 text-left transition duration-150 hover:border-discordHover/50 hover:bg-discordHover/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                {activeAction === action.id ? <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" /> : <Icon className="h-3.5 w-3.5 text-indigo-300" />}
                {action.label}
              </span>
              <span className="mt-1 block text-[9px] leading-relaxed text-slate-500">{action.description}</span>
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.map((message) => (
          <article
            key={message.id}
            className={`rounded-xl border p-3 ${
              message.sender === 'USER'
                ? 'ml-5 border-indigo-300/15 bg-indigo-300/[0.07]'
                : 'mr-1 border-discordHairline bg-discordMid'
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className={`flex items-center gap-1.5 text-[10px] font-semibold ${message.sender === 'AI' ? 'text-indigo-200' : 'text-slate-300'}`}>
                {message.sender === 'AI' && <Bot className="h-3.5 w-3.5" />}
                {message.sender === 'AI' ? 'SyncSpace AI' : user.displayName}
              </span>
              <span className="text-[9px] text-slate-600">{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">{message.content}</div>
            {message.sender === 'AI' && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-discordHairline pt-2">
                <button type="button" onClick={() => void handleCopy(message)} title="Copy response" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200">
                  {copiedId === message.id ? <Check className="h-3 w-3 text-discordBlurple" /> : <Copy className="h-3 w-3" />}
                  {copiedId === message.id ? 'Copied' : 'Copy'}
                </button>
                {message.isActionOutput && (
                  <>
                    <button type="button" disabled={!activeNote} onClick={() => onInsertResponse(message)} title="Append this response to the active note" className="inline-flex items-center gap-1 rounded-md bg-indigo-400/10 px-2 py-1 text-[10px] text-indigo-200 transition hover:bg-indigo-400/20 disabled:opacity-40">
                      <Plus className="h-3 w-3" /> Insert into note
                    </button>
                    <button type="button" disabled={!activeChannel} onClick={() => onSendToChannel(message.content)} title="Post this response to the active channel" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40">
                      <Send className="h-3 w-3" /> Send to channel
                    </button>
                  </>
                )}
              </div>
            )}
          </article>
        ))}
        {isLoading && (
          <div className="flex items-center gap-2 rounded-xl border border-discordHairline bg-white/[0.025] p-3 text-xs text-slate-500" role="status">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />
            Thinking about your workspace…
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleAskQuestion} className="shrink-0 border-t border-discordHairline p-3">
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-discordBlack px-3 py-1.5 focus-within:border-indigo-300/50">
          <input
            value={inputQuestion}
            onChange={(event) => setInputQuestion(event.target.value)}
            disabled={isLoading}
            aria-label="Ask the SyncSpace AI assistant"
            placeholder="Ask about this note…"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-xs text-slate-200 outline-none placeholder:text-slate-600"
          />
          <button type="submit" disabled={!inputQuestion.trim() || isLoading} aria-label="Send question" className="rounded-md p-1 text-slate-500 transition hover:text-indigo-200 disabled:opacity-30">
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
};

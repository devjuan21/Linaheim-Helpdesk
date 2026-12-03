import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Headset,
  Send,
  Plus,
  History,
  Trash2,
  Copy,
  Check,
  BookOpen,
  LifeBuoy,
  AlertCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import Button from '../../components/ui/Button';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import {
  fetchPublishedAssistantArticles,
  askHelpdeskAssistant,
  buildTicketDraftFromConversation,
  loadUserConversations,
  saveUserConversations,
} from '../../services/kbAssistantService';

const WELCOME_MESSAGE =
  "Hello! I'm Linaheim's IT Helpdesk Assistant. I can help you troubleshoot computer, software, network, printer, email, and account-related problems. What can I help you with today?";

const SUGGESTED_QUESTIONS = [
  "My computer won't turn on.",
  'I cannot connect to Wi-Fi.',
  'My printer is not responding.',
  'Outlook cannot send or receive emails.',
  'I forgot my account password.',
  'My application keeps freezing.',
];

function createNewConversation(userId) {
  return {
    id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    title: 'New Conversation',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [
      {
        id: `msg-welcome-${Date.now()}`,
        role: 'assistant',
        content: WELCOME_MESSAGE,
        createdAt: new Date().toISOString(),
        structured: null,
        sources: [],
        relatedArticles: [],
      },
    ],
  };
}

function formatMessageTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function KnowledgeBase() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { userProfile } = useHelpdesk();
  const activeUserId = profile?.id || userProfile?.id || 'anonymous';

  const [publishedArticles, setPublishedArticles] = useState([]);
  const [articlesLoading, setArticlesLoading] = useState(true);
  const [aiModeLabel, setAiModeLabel] = useState('Knowledge Base Retrieval');

  const [conversations, setConversations] = useState(() => {
    const saved = loadUserConversations(activeUserId);
    return saved.length > 0 ? saved : [createNewConversation(activeUserId)];
  });
  const [activeConvId, setActiveConvId] = useState(() => {
    const saved = loadUserConversations(activeUserId);
    return saved[0]?.id || null;
  });

  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);

  const lastQueryRef = useRef('');
  const messagesEndRef = useRef(null);

  useEffect(() => {
    const saved = loadUserConversations(activeUserId);
    if (saved.length > 0) {
      setConversations(saved);
      setActiveConvId(saved[0].id);
    } else {
      const fresh = createNewConversation(activeUserId);
      setConversations([fresh]);
      setActiveConvId(fresh.id);
    }
  }, [activeUserId]);

  useEffect(() => {
    saveUserConversations(activeUserId, conversations);
  }, [activeUserId, conversations]);

  useEffect(() => {
    let active = true;
    async function loadKB() {
      setArticlesLoading(true);
      const { articles } = await fetchPublishedAssistantArticles();
      if (active) {
        setPublishedArticles(articles || []);
        setArticlesLoading(false);
      }
    }
    loadKB();
    return () => {
      active = false;
    };
  }, []);

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) || conversations[0];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.messages?.length, isSending]);

  const handleNewConversation = () => {
    const fresh = createNewConversation(activeUserId);
    setConversations((prev) => [fresh, ...prev]);
    setActiveConvId(fresh.id);
    setErrorMsg(null);
    setShowHistoryMobile(false);
  };

  const handleClearConversation = () => {
    if (!activeConversation) return;
    const resetConv = createNewConversation(activeUserId);
    setConversations((prev) =>
      prev.map((c) => (c.id === activeConversation.id ? { ...resetConv, id: c.id } : c))
    );
    setErrorMsg(null);
  };

  const handleDeleteConversation = (convId, e) => {
    e.stopPropagation();
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== convId);
      if (remaining.length === 0) {
        const fresh = createNewConversation(activeUserId);
        setActiveConvId(fresh.id);
        return [fresh];
      }
      if (activeConvId === convId) {
        setActiveConvId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSendMessage = useCallback(
    async (overrideText = null) => {
      const text = (overrideText ?? inputText).trim();
      if (!text || isSending) return;
      if (lastQueryRef.current === text && isSending) return;

      lastQueryRef.current = text;
      setErrorMsg(null);
      if (overrideText === null) setInputText('');

      const userMsg = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: text,
        createdAt: new Date().toISOString(),
      };

      const targetConvId = activeConversation?.id;
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== targetConvId) return c;
          const isDefaultTitle = c.title === 'New Conversation';
          return {
            ...c,
            title: isDefaultTitle ? text.slice(0, 46) : c.title,
            updatedAt: new Date().toISOString(),
            messages: [...c.messages, userMsg],
          };
        })
      );

      setIsSending(true);
      try {
        const { articles: latestPublished } = await fetchPublishedAssistantArticles();
        const kbPool = latestPublished.length > 0 ? latestPublished : publishedArticles;
        if (latestPublished.length > 0) setPublishedArticles(latestPublished);

        const result = await askHelpdeskAssistant({
          query: text,
          conversationHistory: activeConversation?.messages || [],
          publishedArticles: kbPool,
        });

        setAiModeLabel(
          result.aiConfigured
            ? `AI Connected (${result.provider || 'RAG'})`
            : 'Knowledge Base Retrieval'
        );

        const assistantMsg = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          content: result.text,
          structured: result.structured,
          sources: result.sources || [],
          relatedArticles: result.relatedArticles || [],
          aiConfigured: result.aiConfigured,
          createdAt: new Date().toISOString(),
        };

        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  updatedAt: new Date().toISOString(),
                  messages: [...c.messages, assistantMsg],
                }
              : c
          )
        );
      } catch (err) {
        setErrorMsg(err?.message || 'Unable to generate a response. Please try again.');
      } finally {
        setIsSending(false);
        lastQueryRef.current = '';
      }
    },
    [inputText, isSending, activeConversation, publishedArticles]
  );

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleCopy = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content || '');
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleCreateSupportTicket = (matchedSource = null) => {
    const draft = buildTicketDraftFromConversation({
      messages: activeConversation?.messages || [],
      matchedSource,
    });
    navigate('/create-ticket', { state: draft });
  };

  const renderHistoryList = () => (
    <div className="flex flex-col h-full bg-white border-r border-gray-200">
      <div className="px-3.5 py-3 border-b border-gray-200 flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-gray-800">
          Conversations
        </span>
        <Button
          type="button"
          variant="primary"
          size="sm"
          icon={Plus}
          onClick={handleNewConversation}
          className="h-7 px-2.5 text-[13px] font-semibold rounded-[6px] bg-[#ed1c24] hover:bg-[#c1121f]"
        >
          New
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {conversations.map((conv) => {
          const isActive = conv.id === activeConversation?.id;
          return (
            <div
              key={conv.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                setActiveConvId(conv.id);
                setShowHistoryMobile(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveConvId(conv.id);
                  setShowHistoryMobile(false);
                }
              }}
              className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-[6px] cursor-pointer transition-colors ${
                isActive
                  ? 'bg-red-50/70 text-[#c1121f] border border-red-200 font-medium'
                  : 'text-gray-700 hover:bg-gray-100 border border-transparent'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-[13px] truncate">{conv.title}</div>
                <div className="text-[12px] text-gray-500">
                  {conv.messages.length} message(s)
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => handleDeleteConversation(conv.id, e)}
                className="p-1 rounded-[4px] text-gray-400 hover:text-[#ed1c24] opacity-70 group-hover:opacity-100 cursor-pointer"
                aria-label="Delete conversation"
                title="Delete conversation"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100vh-7.5rem)] min-h-[540px] max-w-6xl mx-auto bg-white border border-gray-200 rounded-[8px] overflow-hidden flex">
      {/* Desktop Conversation History Sidebar */}
      <aside className="hidden md:block w-64 shrink-0 h-full">
        {renderHistoryList()}
      </aside>

      {/* Mobile History Drawer */}
      {showHistoryMobile && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-gray-900/45"
            onClick={() => setShowHistoryMobile(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-gray-200">
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-gray-200">
              <span className="text-[14px] font-semibold text-gray-900">History</span>
              <button
                type="button"
                onClick={() => setShowHistoryMobile(false)}
                className="p-1.5 rounded-[6px] text-gray-500 hover:text-gray-900"
                aria-label="Close history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderHistoryList()}
          </div>
        </div>
      )}

      {/* Main Chat Panel */}
      <div className="flex-1 flex flex-col min-w-0 h-full bg-[#f9fafb]">
        {/* Compact Enterprise Header */}
        <header className="px-4 py-3 bg-white border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setShowHistoryMobile(true)}
              className="md:hidden p-2 rounded-[6px] text-gray-600 hover:bg-gray-100 cursor-pointer"
              aria-label="Open conversation history"
            >
              <History className="w-4 h-4" />
            </button>
            <div className="w-8 h-8 rounded-[6px] bg-[#f9fafb] text-[#ed1c24] border border-gray-200 flex items-center justify-center shrink-0">
              <Headset className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-semibold text-gray-900 truncate">
                  Linaheim Helpdesk Assistant
                </h2>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-[4px] text-[12px] font-medium bg-gray-100 text-gray-700 border border-gray-200">
                  {articlesLoading ? 'Loading...' : aiModeLabel}
                </span>
              </div>
              <p className="text-[12px] text-gray-500 truncate">
                Grounded in {publishedArticles.length} published Knowledge Base article(s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={RotateCcw}
              onClick={handleClearConversation}
              className="h-8 px-3 rounded-[6px] text-[13px] font-semibold"
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={Plus}
              onClick={handleNewConversation}
              className="h-8 px-3 rounded-[6px] text-[13px] font-semibold"
            >
              New Chat
            </Button>
          </div>
        </header>

        {/* Chat Messages Area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5">
          <div className="max-w-3xl mx-auto space-y-4">
            {(activeConversation?.messages || []).map((msg) => {
              const isUser = msg.role === 'user';

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[82%] rounded-[8px] px-4 py-3 ${
                      isUser
                        ? 'bg-gray-100 border border-gray-200 text-gray-900'
                        : 'bg-white border border-gray-200 text-gray-900 space-y-3'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <span className="text-[12px] font-medium text-gray-500">
                        {isUser ? 'You' : 'Linaheim IT Support'}
                      </span>
                      <span className="text-[12px] text-gray-400 tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    </div>

                    {isUser ? (
                      <p className="text-[14px] font-normal leading-relaxed whitespace-pre-wrap break-words text-gray-900">
                        {msg.content}
                      </p>
                    ) : msg.structured ? (
                      <div className="space-y-3">
                        <div>
                          <span className="text-[13px] font-medium text-[#ed1c24] block">
                            Problem Identified
                          </span>
                          <p className="text-[15px] font-semibold text-gray-900 mt-0.5">
                            {msg.structured.problemIdentified}
                          </p>
                        </div>

                        {msg.structured.possibleCause && (
                          <div>
                            <span className="text-[13px] font-medium text-gray-600 block">
                              Possible Cause
                            </span>
                            <p className="text-[13px] font-normal text-gray-700 mt-0.5 leading-relaxed">
                              {msg.structured.possibleCause}
                            </p>
                          </div>
                        )}

                        {msg.structured.steps?.length > 0 && (
                          <div>
                            <span className="text-[13px] font-medium text-gray-600 block mb-1.5">
                              Step-by-Step Solution
                            </span>
                            <ol className="space-y-2 list-decimal list-inside">
                              {msg.structured.steps.map((s, idx) => (
                                <li key={idx} className="text-[14px] font-normal text-gray-800 leading-relaxed">
                                  <span className="font-semibold text-gray-900">
                                    {s.title ? `${s.title}: ` : ''}
                                  </span>
                                  <span>{s.instruction}</span>
                                  {s.tip && (
                                    <span className="block ml-4 mt-0.5 text-[13px] text-gray-600">
                                      Tip: {s.tip}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}

                        {msg.structured.expectedResult && (
                          <div className="p-2.5 bg-[#f9fafb] border border-gray-200 rounded-[6px] text-[13px] text-gray-700">
                            <strong className="font-semibold text-gray-900">Expected Result: </strong>
                            {msg.structured.expectedResult}
                          </div>
                        )}

                        {/* Source Badge */}
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-gray-100 border border-gray-200 text-gray-700 text-[12px] font-normal">
                            <BookOpen className="w-3 h-3 text-[#ed1c24]" aria-hidden="true" />
                            <span>
                              Source: {msg.structured.sourceTitle} ({msg.structured.sourceCategory})
                            </span>
                          </span>
                        </div>

                        {/* Related Articles */}
                        {msg.relatedArticles?.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                            <span className="text-gray-500 font-medium">Related:</span>
                            {msg.relatedArticles.map((rel) => (
                              <button
                                key={rel.id}
                                type="button"
                                onClick={() => handleSendMessage(rel.title)}
                                className="px-2.5 py-1 rounded-[6px] border border-gray-300 bg-white text-gray-700 hover:border-[#ed1c24] hover:text-[#ed1c24] transition-colors cursor-pointer"
                              >
                                {rel.title}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Support Ticket Escalation */}
                        <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] text-gray-600">
                            Still experiencing the problem?
                          </span>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            icon={LifeBuoy}
                            onClick={() => handleCreateSupportTicket(msg.sources?.[0] || null)}
                            className="h-8 px-3 rounded-[6px] text-[13px] font-semibold bg-[#ed1c24] hover:bg-[#c1121f]"
                          >
                            Create Support Ticket
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[14px] font-normal whitespace-pre-wrap break-words text-gray-800 leading-relaxed">
                          {msg.content}
                        </p>
                        {msg.id.startsWith('msg-a-') && (
                          <div className="pt-2 border-t border-gray-100 flex justify-end">
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              icon={LifeBuoy}
                              onClick={() => handleCreateSupportTicket(null)}
                              className="h-8 px-3 rounded-[6px] text-[13px] font-semibold bg-[#ed1c24] hover:bg-[#c1121f]"
                            >
                              Create Support Ticket
                            </Button>
                          </div>
                        )}
                      </div>
                    )}

                    {!isUser && (
                      <div className="flex items-center justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg)}
                          className="inline-flex items-center gap-1 text-[12px] text-gray-500 hover:text-gray-900 cursor-pointer"
                          aria-label="Copy response"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Suggested Questions (Simple Outlined Options) */}
            {(activeConversation?.messages?.length || 0) <= 1 && !isSending && (
              <div className="pt-1 space-y-2">
                <p className="text-[13px] font-medium text-gray-600">
                  Suggested Questions
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSendMessage(q)}
                      className="px-3 py-1.5 rounded-[6px] bg-white border border-gray-300 text-[13px] font-normal text-gray-700 hover:border-[#ed1c24] hover:text-[#ed1c24] transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Loading Indicator */}
            {isSending && (
              <div className="flex justify-start">
                <div className="bg-white border border-gray-200 rounded-[8px] px-4 py-3 text-[13px] text-gray-600 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#ed1c24] animate-pulse" />
                  <span>Searching published Knowledge Base articles...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-[13px] text-[#c1121f] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Compact Bottom Message Composer */}
        <footer className="p-3 bg-white border-t border-gray-200 shrink-0">
          <div className="max-w-3xl mx-auto flex items-end gap-2">
            <textarea
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Describe your IT problem (Press Enter to send, Shift+Enter for new line)..."
              aria-label="Ask the IT Helpdesk Assistant"
              disabled={isSending}
              className="flex-1 px-3 py-2 text-[14px] font-normal text-gray-900 bg-white border border-gray-300 rounded-[6px] resize-none focus:outline-none focus:border-[#ed1c24] focus:ring-2 focus:ring-[#ed1c24]/15"
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={Send}
              onClick={() => handleSendMessage()}
              disabled={isSending || !inputText.trim()}
              className="h-10 px-4 rounded-[6px] text-[14px] font-semibold bg-[#ed1c24] hover:bg-[#c1121f] shrink-0"
            >
              Send
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}

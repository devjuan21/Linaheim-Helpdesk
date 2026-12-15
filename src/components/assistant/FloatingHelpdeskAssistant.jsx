import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Send,
  Minus,
  X,
  RotateCcw,
  BookOpen,
  LifeBuoy,
  AlertCircle,
} from 'lucide-react';
import AssistantIcon from './AssistantIcon';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import { useAssistant } from '../../context/AssistantContext';
import {
  fetchPublishedAssistantArticles,
  askHelpdeskAssistant,
  buildTicketDraftFromConversation,
  loadUserConversations,
  saveUserConversations,
} from '../../services/kbAssistantService';
import {
  DRAG_THRESHOLD_PX,
  clampLauncherPosition,
  snapLauncherToEdge,
  loadLauncherPosition,
  saveLauncherPosition,
} from '../../utils/assistantPosition';

const PUBLIC_AUTH_ROUTES = ['/login', '/forgot-password', '/set-new-password'];
const DEDICATED_ASSISTANT_ROUTES = [
  '/knowledge-base',
  '/troubleshooting',
  '/it-support/knowledge-base',
];

const WELCOME_MESSAGE =
  "Hello! I'm Linaheim's IT Helpdesk Assistant. Ask me a question and I'll search our published Knowledge Base to help you.";

function createInitialConversation(userId) {
  const now = new Date().toISOString();
  return {
    id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    title: 'New Conversation',
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: `msg-welcome-${Date.now()}`,
        role: 'assistant',
        content: WELCOME_MESSAGE,
        createdAt: now,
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

export default function FloatingHelpdeskAssistant() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, profile, role } = useAuth();
  const { userProfile } = useHelpdesk();

  const activeUserId = profile?.id || userProfile?.id || null;
  const activeRole = role || profile?.role || 'end_user';

  const isAuthPage = PUBLIC_AUTH_ROUTES.some((p) => location.pathname.startsWith(p));
  const isDedicatedAssistantPage = DEDICATED_ASSISTANT_ROUTES.some(
    (route) => location.pathname === route || location.pathname.startsWith(`${route}/`)
  );
  const shouldRender = Boolean(
    isAuthenticated && activeUserId && !isAuthPage && !isDedicatedAssistantPage
  );

  // Shared layout-aware visibility states: 'closed' | 'minimized' | 'open'
  const {
    panelState,
    setPanelState,
    isOpen,
    minimizeAssistant,
    closeAssistant,
    toggleAssistant,
  } = useAssistant();
  const [hasUnread, setHasUnread] = useState(false);

  // Genuine published KB articles state
  const [publishedArticles, setPublishedArticles] = useState([]);
  const [kbStatus, setKbStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'

  // User-scoped persistent conversation state
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);

  // Composer & submission state
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // Draggable chat-head position (persisted in localStorage, updated via transform with zero drag re-renders)
  const [launcherPos, setLauncherPos] = useState(() =>
    loadLauncherPosition(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 720
    )
  );
  const launcherWrapperRef = useRef(null);
  const launcherPosRef = useRef(launcherPos);
  const dragStateRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });
  const suppressClickRef = useRef(false);

  const isSendingRef = useRef(false);
  const panelStateRef = useRef(panelState);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    launcherPosRef.current = launcherPos;
  }, [launcherPos]);

  // Keep draggable launcher strictly inside viewport on window resize
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let rafId = null;
    const handleResize = () => {
      if (rafId != null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const clamped = clampLauncherPosition(
          launcherPosRef.current,
          window.innerWidth,
          window.innerHeight
        );
        launcherPosRef.current = clamped;
        if (launcherWrapperRef.current) {
          launcherWrapperRef.current.style.transform = `translate3d(${clamped.x}px, ${clamped.y}px, 0)`;
        }
        setLauncherPos(clamped);
        saveLauncherPosition(clamped);
      });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      if (rafId != null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const handleLauncherPointerDown = useCallback((e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const el = launcherWrapperRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: launcherPosRef.current.x,
      originY: launcherPosRef.current.y,
      moved: false,
    };
    suppressClickRef.current = false;
    el.style.transition = 'none';
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  }, []);

  const handleLauncherPointerMove = useCallback((e) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    state.moved = true;

    const next = clampLauncherPosition(
      { x: state.originX + dx, y: state.originY + dy },
      window.innerWidth,
      window.innerHeight
    );
    launcherPosRef.current = next;
    if (launcherWrapperRef.current) {
      launcherWrapperRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
    }
  }, []);

  const finishLauncherDrag = useCallback((e) => {
    const state = dragStateRef.current;
    if (!state.active || (e.pointerId !== undefined && state.pointerId !== e.pointerId)) return;
    state.active = false;
    state.pointerId = null;

    try {
      e.currentTarget?.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }

    const el = launcherWrapperRef.current;
    if (el) {
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
    }

    if (state.moved) {
      suppressClickRef.current = true;
      const snapped = snapLauncherToEdge(
        launcherPosRef.current,
        window.innerWidth,
        window.innerHeight
      );
      launcherPosRef.current = snapped;
      if (el) {
        el.style.transform = `translate3d(${snapped.x}px, ${snapped.y}px, 0)`;
      }
      setLauncherPos(snapped);
      saveLauncherPosition(snapped);
    }
  }, []);

  const handleLauncherKeyDown = useCallback((e) => {
    if (!e.shiftKey) return;
    const step = 24;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    const next = clampLauncherPosition(
      { x: launcherPosRef.current.x + dx, y: launcherPosRef.current.y + dy },
      window.innerWidth,
      window.innerHeight
    );
    launcherPosRef.current = next;
    setLauncherPos(next);
    saveLauncherPosition(next);
  }, []);

  useEffect(() => {
    panelStateRef.current = panelState;
  }, [panelState]);

  // Auto-close the docked side panel whenever navigating to the dedicated Helpdesk Assistant tab
  // (including browser back/forward), without clearing saved conversation history.
  useEffect(() => {
    if (isDedicatedAssistantPage && isOpen) {
      closeAssistant();
    }
  }, [isDedicatedAssistantPage, isOpen, closeAssistant]);

  // Load user-scoped conversation history when authenticated user changes
  useEffect(() => {
    if (!activeUserId) {
      setConversations([]);
      setActiveConvId(null);
      setPanelState('closed');
      setHasUnread(false);
      return;
    }
    const saved = loadUserConversations(activeUserId);
    if (saved.length > 0) {
      setConversations(saved);
      setActiveConvId(saved[0].id);
    } else {
      const fresh = createInitialConversation(activeUserId);
      setConversations([fresh]);
      setActiveConvId(fresh.id);
    }
  }, [activeUserId]);

  // Persist conversation updates for the authenticated user
  useEffect(() => {
    if (!activeUserId || conversations.length === 0) return;
    saveUserConversations(activeUserId, conversations);
  }, [activeUserId, conversations]);

  // Fetch genuinely published Knowledge Base articles once authenticated
  useEffect(() => {
    if (!shouldRender) return undefined;
    let active = true;
    async function loadPublishedKB() {
      setKbStatus('loading');
      try {
        const { articles, error } = await fetchPublishedAssistantArticles();
        if (!active) return;
        if (error) {
          setKbStatus('error');
          return;
        }
        setPublishedArticles(articles || []);
        setKbStatus('ready');
      } catch {
        if (active) setKbStatus('error');
      }
    }
    loadPublishedKB();
    return () => {
      active = false;
    };
  }, [shouldRender]);

  const activeConversation = useMemo(() => {
    if (!conversations.length) return null;
    return conversations.find((c) => c.id === activeConvId) || conversations[0];
  }, [conversations, activeConvId]);

  // Derive suggested questions directly from genuine published KB articles
  const suggestedQuestions = useMemo(() => {
    if (!publishedArticles.length) return [];
    return publishedArticles
      .filter((a) => a && a.status === 'published' && a.title)
      .slice(0, 4)
      .map((a) => ({
        id: a.id,
        label: a.title,
        query: a.title,
      }));
  }, [publishedArticles]);

  const hasUserMessages = useMemo(() => {
    return (activeConversation?.messages || []).some((m) => m.role === 'user');
  }, [activeConversation]);

  // Auto-scroll to latest message when open
  useEffect(() => {
    if (panelState !== 'open') return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [panelState, activeConversation?.messages?.length, isSending]);

  // Focus composer when opening
  useEffect(() => {
    if (panelState === 'open') {
      setHasUnread(false);
      textareaRef.current?.focus();
    }
  }, [panelState]);

  // Escape key closes/minimizes open chat cleanly
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        minimizeAssistant();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, minimizeAssistant]);

  const handleToggleLauncher = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (!isOpen) {
      setHasUnread(false);
    }
    toggleAssistant();
  }, [isOpen, toggleAssistant]);

  const handleMinimize = minimizeAssistant;
  const handleClose = closeAssistant;

  const handleResetConversation = useCallback(() => {
    if (!activeUserId || isSendingRef.current) return;
    const fresh = createInitialConversation(activeUserId);
    setConversations((prev) => [fresh, ...prev]);
    setActiveConvId(fresh.id);
    setErrorMsg(null);
  }, [activeUserId]);

  const handleSendMessage = useCallback(
    async (overrideText = null) => {
      const text = String(overrideText ?? inputText).trim();
      if (!text || isSendingRef.current || !activeUserId) return;

      isSendingRef.current = true;
      setIsSending(true);
      setErrorMsg(null);
      if (overrideText === null) {
        setInputText('');
        if (textareaRef.current) {
          textareaRef.current.style.height = 'auto';
        }
      }

      const now = new Date().toISOString();
      const userMsg = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: text,
        createdAt: now,
      };

      const targetConvId = activeConversation?.id;
      const priorMessages = activeConversation?.messages || [];

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== targetConvId) return c;
          return {
            ...c,
            title: c.title === 'New Conversation' ? text.slice(0, 46) : c.title,
            updatedAt: now,
            messages: [...c.messages, userMsg],
          };
        })
      );

      try {
        const { articles: latestPublished } = await fetchPublishedAssistantArticles();
        const kbPool = latestPublished.length > 0 ? latestPublished : publishedArticles;
        if (latestPublished.length > 0) {
          setPublishedArticles(latestPublished);
          setKbStatus('ready');
        }

        const result = await askHelpdeskAssistant({
          query: text,
          conversationHistory: [...priorMessages, userMsg],
          publishedArticles: kbPool,
        });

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
                  updatedAt: assistantMsg.createdAt,
                  messages: [...c.messages, assistantMsg],
                }
              : c
          )
        );

        if (panelStateRef.current !== 'open') {
          setHasUnread(true);
        }
      } catch (err) {
        setErrorMsg(err?.message || 'Unable to generate a response right now. Please try again.');
      } finally {
        isSendingRef.current = false;
        setIsSending(false);
      }
    },
    [inputText, activeUserId, activeConversation, publishedArticles]
  );

  const handleComposerKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleComposerChange = (e) => {
    setInputText(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  };

  const handleCreateTicketFromChat = useCallback(
    (matchedSource = null) => {
      const draft = buildTicketDraftFromConversation({
        messages: activeConversation?.messages || [],
        matchedSource,
      });
      const targetPath = activeRole === 'it_support' ? '/it-support/create-ticket' : '/create-ticket';
      setPanelState('minimized');
      navigate(targetPath, { state: draft });
    },
    [activeConversation, activeRole, navigate]
  );

  const canCreateTicket = activeRole === 'end_user' || activeRole === 'it_support';

  if (!shouldRender) return null;

  const statusLine =
    kbStatus === 'loading'
      ? 'Connecting to Knowledge Base…'
      : kbStatus === 'error'
      ? 'Knowledge Base unavailable'
      : kbStatus === 'ready'
      ? `${publishedArticles.length} published KB ${publishedArticles.length === 1 ? 'article' : 'articles'}`
      : 'Knowledge Base Assistant';

  const isLauncherOnLeft =
    typeof window !== 'undefined' && launcherPos.x + 24 < window.innerWidth / 2;

  return (
    <>
      {/* Temporary overlay backdrop on Tablet & Mobile only (Desktop xl+ is docked side-by-side) */}
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={handleMinimize}
          className="fixed inset-0 bg-black/40 z-40 xl:hidden"
        />
      )}

      {/* Docked Right-Side Assistant Panel (Desktop side-by-side / Tablet overlay / Mobile full-screen) */}
      <aside
        role="complementary"
        aria-label="IT Helpdesk Assistant"
        aria-hidden={!isOpen}
        data-testid="floating-assistant-window"
        data-state={panelState}
        className={`fixed inset-y-0 right-0 z-50 xl:z-30 w-full sm:w-[380px] h-[100dvh] bg-white border-l border-gray-200 xl:shadow-none shadow-2xl flex flex-col overflow-hidden transition-[transform,visibility] duration-[350ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          isOpen
            ? 'translate-x-0 visible'
            : 'translate-x-full invisible pointer-events-none'
        }`}
      >
        {/* Fixed Header (aligned with Topbar h-16) */}
        <header className="h-16 px-4 border-b border-gray-200 bg-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative w-9 h-9 rounded-full flex items-center justify-center shrink-0">
                <AssistantIcon className="w-8 h-8" />
                {kbStatus === 'ready' && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#151922]"
                  />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-gray-900 leading-tight truncate">
                  IT Helpdesk Assistant
                </h2>
                <p className="text-[11px] text-gray-500 leading-tight truncate mt-0.5">
                  {statusLine}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleResetConversation}
                disabled={isSending}
                title="New conversation"
                aria-label="Start new conversation"
                className="p-1.5 rounded-[6px] text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleMinimize}
                title="Minimize"
                aria-label="Minimize assistant"
                data-testid="floating-assistant-minimize"
                className="p-1.5 rounded-[6px] text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleClose}
                title="Close"
                aria-label="Close assistant"
                data-testid="floating-assistant-close"
                className="p-1.5 rounded-[6px] text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Scrollable Conversation Area */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-gray-50/40">
            {(activeConversation?.messages || []).map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`flex items-end gap-2 max-w-full ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {!isUser && (
                      <div
                        aria-hidden="true"
                        className="w-6 h-6 flex items-center justify-center shrink-0 mb-0.5"
                      >
                        <AssistantIcon className="w-6 h-6" />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] px-3 py-2 text-[13px] leading-relaxed ${
                        isUser
                          ? 'bg-[#ed1c24] text-[#ffffff] rounded-2xl rounded-tr-sm'
                          : 'bg-white border border-gray-200 text-gray-900 rounded-2xl rounded-tl-sm'
                      }`}
                    >
                    {!isUser && msg.structured ? (
                      <div className="space-y-2">
                        <p className="font-semibold text-gray-900 leading-snug">
                          {msg.structured.problemIdentified}
                        </p>
                        {msg.structured.possibleCause && (
                          <p className="text-xs text-gray-600 leading-relaxed">
                            {msg.structured.possibleCause}
                          </p>
                        )}
                        {Array.isArray(msg.structured.steps) && msg.structured.steps.length > 0 && (
                          <ol className="list-decimal list-inside space-y-1 text-xs text-gray-800 pt-0.5">
                            {msg.structured.steps.map((step, sIdx) => (
                              <li key={sIdx} className="leading-snug">
                                {step.title ? <span className="font-semibold">{step.title}: </span> : null}
                                {step.instruction}
                              </li>
                            ))}
                          </ol>
                        )}
                        {msg.sources?.length > 0 && (
                          <div className="pt-1.5 border-t border-gray-100 flex items-center gap-1.5 text-[11px] text-gray-500">
                            <BookOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              Source: {msg.sources[0].title}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    )}

                    {/* Related KB Articles quick follow-ups */}
                    {!isUser && msg.relatedArticles?.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-gray-100 flex flex-wrap gap-1.5">
                        {msg.relatedArticles.slice(0, 2).map((rel) => (
                          <button
                            key={rel.id}
                            type="button"
                            disabled={isSending}
                            onClick={() => handleSendMessage(rel.title)}
                            className="text-[11px] text-left px-2 py-1 rounded-[5px] border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 transition-colors cursor-pointer truncate max-w-full"
                          >
                            {rel.title}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Create Support Ticket handoff for End User / IT Support */}
                    {!isUser &&
                      canCreateTicket &&
                      msg.id !== activeConversation?.messages?.[0]?.id && (
                        <div className="mt-2 pt-1.5 border-t border-gray-100">
                          <button
                            type="button"
                            onClick={() => handleCreateTicketFromChat(msg.sources?.[0] || null)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#ed1c24] hover:underline cursor-pointer"
                          >
                            <LifeBuoy className="w-3 h-3" aria-hidden="true" />
                            Still need help? Create Support Ticket
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {msg.createdAt && (
                    <span
                      className={`text-[10px] text-gray-400 mt-1 tabular-nums ${
                        isUser ? 'px-1' : 'pl-8 pr-1'
                      }`}
                    >
                      {formatMessageTime(msg.createdAt)}
                    </span>
                  )}
                </div>
              );
            })}

            {/* Suggested Questions from genuine published KB articles on fresh conversation */}
            {!hasUserMessages && !isSending && suggestedQuestions.length > 0 && (
              <div className="pt-1 space-y-1.5" data-testid="floating-assistant-suggestions">
                <p className="text-[11px] font-medium text-gray-500 px-0.5">
                  Suggested from Knowledge Base
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedQuestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSendMessage(item.query)}
                      className="text-xs text-left px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 hover:border-[#ed1c24]/40 text-gray-700 transition-colors cursor-pointer leading-snug"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Honest Typing Indicator (only while actively processing a request) */}
            {isSending && (
              <div className="flex items-start" aria-live="polite" aria-label="Assistant is typing">
                <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-white border border-gray-200 inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce [animation-delay:300ms]" />
                </div>
              </div>
            )}

            {/* Error Notice */}
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="flex-1 leading-snug">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label="Dismiss error"
                  className="text-red-600 hover:text-red-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Fixed Bottom Message Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="px-3 py-2.5 border-t border-gray-200 bg-white flex items-end gap-2 shrink-0 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputText}
              onChange={handleComposerChange}
              onKeyDown={handleComposerKeyDown}
              disabled={isSending}
              placeholder="Ask me anything..."
              aria-label="Ask IT Helpdesk Assistant"
              className="flex-1 resize-none rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-[#ed1c24] max-h-24 leading-snug"
            />
            <button
              type="submit"
              disabled={isSending || !inputText.trim()}
              aria-label="Send message"
              title="Send (Enter)"
              className="w-9 h-9 rounded-full bg-[#ed1c24] hover:bg-[#c1121f] text-[#ffffff] flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
      </aside>

      {/* Draggable Floating Launcher Button (visible when closed/minimized so it never overlaps the composer) */}
      {!isOpen && (
        <div
          ref={launcherWrapperRef}
          style={{
            transform: `translate3d(${launcherPos.x}px, ${launcherPos.y}px, 0)`,
            transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="fixed top-0 left-0 z-40 group select-none"
        >
          {/* Hover Tooltip (auto-flips side based on nearest screen edge) */}
          <span
            role="tooltip"
            className={`hidden sm:block pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap px-2.5 py-1 rounded-[6px] bg-gray-900 text-[#ffffff] text-xs font-medium shadow-md opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 ${
              isLauncherOnLeft ? 'left-14' : 'right-14'
            }`}
          >
            IT Helpdesk Assistant
          </span>

          <button
            type="button"
            onClick={handleToggleLauncher}
            onPointerDown={handleLauncherPointerDown}
            onPointerMove={handleLauncherPointerMove}
            onPointerUp={finishLauncherDrag}
            onPointerCancel={finishLauncherDrag}
            onKeyDown={handleLauncherKeyDown}
            aria-label="Open IT Helpdesk Assistant (drag to reposition)"
            aria-expanded={false}
            title="IT Helpdesk Assistant — drag to move"
            data-testid="floating-assistant-launcher"
            className="relative w-12 h-12 rounded-full bg-white border border-gray-200 dark:border-[#363f54] hover:border-[#ed1c24]/50 shadow-lg hover:shadow-xl flex items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] focus-visible:ring-offset-2"
          >
            <AssistantIcon className="w-8 h-8 pointer-events-none" />

            {hasUnread && (
              <span
                aria-label="Unread assistant reply"
                data-testid="floating-assistant-unread"
                className="absolute top-0 right-0 w-3 h-3 rounded-full bg-[#ed1c24] ring-2 ring-white dark:ring-[#151922] pointer-events-none"
              />
            )}
          </button>
        </div>
      )}
    </>
  );
}

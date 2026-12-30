import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, ArrowRight, RotateCcw, Mic, Camera, Volume2, VolumeX, AlertCircle, ExternalLink, Database, CheckCircle2, ShieldAlert } from 'lucide-react';
import { API_URL } from '../utils/apiConfig';
import { speak, getTtsSettings } from '../utils/tts';

const QUICK_PROMPTS = [
  { label: '💰 Sales Today', query: 'What are my sales today?' },
  { label: '📈 Reorder Forecast', query: 'Which items will run out soon based on sales velocity?' },
  { label: '⏳ Expiring Soon', query: 'What items or batches expire in the next 30 days?' },
  { label: '⚠️ Margin Check', query: 'Show products selling below cost or low margin' },
  { label: '🧾 Shift Recon', query: 'Give me the cash drawer reconciliation for the active shift' },
];

const TOOL_LABELS = {
  get_sales_summary: 'Live sales',
  get_top_products: 'Top products',
  search_products: 'Product lookup',
  get_low_stock: 'Stock levels',
  get_active_shift: 'Shift cash',
  get_recent_orders: 'Recent orders',
  find_page: 'POS pages',
  file_search: 'Knowledge base',
  propose_stock_adjustment: 'Stock adjustment',
  propose_batch_restock: 'Batch restock',
  propose_add_product: 'Add product',
  propose_update_product: 'Update product',
  propose_delete_product: 'Deactivate product',
  propose_record_expense: 'Cash expense',
  propose_bulk_price_update: 'Bulk price update',
  get_expiring_items: 'Expiry check',
  get_reorder_forecast: 'Reorder forecast',
  get_margin_alerts: 'Margin check',
  get_shift_reconciliation: 'Shift recon',
  list_employees: 'Staff list',
  propose_add_employee: 'Add staff',
  propose_update_employee: 'Update staff',
  propose_park_order: 'Park order',
};

const VOICE_KEY = 'pos_ai_voice_replies';
const SpeechRecognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

/** Lightweight markdown: **bold**, `code`, *em*, bullets, numbered lists (ported from BPLO AI) */
function renderMessageContent(text) {
  if (!text) return null;
  const formatInline = (str) => str.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**')) return <strong key={i} className="font-semibold text-slate-900">{tok.slice(2, -2)}</strong>;
    if (tok.startsWith('`') && tok.endsWith('`')) return <code key={i} className="px-1 py-0.5 rounded bg-slate-200/80 font-mono text-[11px] text-cyan-900">{tok.slice(1, -1)}</code>;
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) return <em key={i}>{tok.slice(1, -1)}</em>;
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
  return (
    <div className="space-y-1.5 leading-relaxed">
      {text.split('\n').map((line, idx) => {
        const t = line.trim();
        if (!t) return <div key={idx} className="h-1" />;
        if (/^[-•*]\s+/.test(t)) return (
          <div key={idx} className="flex items-start gap-1.5 pl-1">
            <span className="text-cyan-600 font-bold mt-0.5">•</span>
            <span className="flex-1">{formatInline(t.replace(/^[-•*]\s+/, ''))}</span>
          </div>
        );
        const n = t.match(/^(\d+[.)])\s+(.*)$/);
        if (n) return (
          <div key={idx} className="flex items-start gap-1.5 pl-1">
            <span className="text-cyan-600 font-bold shrink-0">{n[1]}</span>
            <span className="flex-1">{formatInline(n[2])}</span>
          </div>
        );
        if (/^#{1,4}\s+/.test(t)) return <p key={idx} className="font-semibold text-slate-900">{formatInline(t.replace(/^#+\s+/, ''))}</p>;
        return <p key={idx}>{formatInline(t)}</p>;
      })}
    </div>
  );
}

// Strip markdown/emoji so TTS reads cleanly.
const toSpeech = (text) => text
  .replace(/\*\*|`|#+\s/g, '')
  .replace(/^[-•*]\s+/gm, '')
  .replace(/₱/g, ' pesos ')
  .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');

export default function PosAiAssistant({ employee, currentPage, onNavigate, onDataChanged }) {
  const firstName = (employee?.name || '').split(' ')[0] || 'Boss';
  const welcome = () => ({
    id: 'welcome-' + Date.now(),
    role: 'assistant',
    text: `Hi ${firstName}! 👋 I'm your **POS AI Assistant**.\n\nAsk me (type or tap 🎤) about **sales right now**, **low stock**, **best sellers**, **product prices**, or give me stock commands like **"Add 20 to Cerelac"** (I'll always ask you to confirm first). English, Tagalog, or Bisaya okay!`,
  });

  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [interactionId, setInteractionId] = useState(null);
  const [messages, setMessages] = useState(() => [welcome()]);
  const [voiceReplies, setVoiceReplies] = useState(() => localStorage.getItem(VOICE_KEY) === 'true');
  const [isListening, setIsListening] = useState(false);
  const [attachedImage, setAttachedImage] = useState(null); // { dataUrl, base64, mimeType, name }
  const [error, setError] = useState('');

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const imageInputRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [messages, isOpen]);

  useEffect(() => () => {
    recognitionRef.current?.abort?.();
    window.speechSynthesis?.cancel();
  }, []);

  const toggleVoiceReplies = () => {
    const next = !voiceReplies;
    setVoiceReplies(next);
    localStorage.setItem(VOICE_KEY, String(next));
    if (!next) window.speechSynthesis?.cancel();
  };

  const handleReset = () => {
    window.speechSynthesis?.cancel();
    setInteractionId(null);
    setError('');
    setMessages([welcome()]);
  };

  const handleImagePick = (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (JPG, PNG, WEBP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1200;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = dataUrl.split(',')[1] || '';
        setAttachedImage({ dataUrl, base64, mimeType: 'image/jpeg', name: file.name });
        setError('');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const sendMessage = async (textOverride, fromVoice = false) => {
    const trimmed = (typeof textOverride === 'string' ? textOverride : input).trim();
    const imgToSend = typeof textOverride === 'string' ? null : attachedImage;
    if ((!trimmed && !imgToSend) || isSending) return;

    const displayText = trimmed || '📷 Uploaded delivery invoice / receipt photo';
    setMessages(prev => [...prev, {
      id: 'u-' + Date.now(),
      role: 'user',
      text: displayText,
      imagePreview: imgToSend?.dataUrl || null,
    }]);
    if (typeof textOverride !== 'string') {
      setInput('');
      setAttachedImage(null);
    }
    setIsSending(true);
    setError('');
    window.speechSynthesis?.cancel();

    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_URL}/assistant/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          message: trimmed,
          imageBase64: imgToSend?.base64 || undefined,
          imageMimeType: imgToSend?.mimeType || undefined,
          previousInteractionId: interactionId || undefined,
          currentPage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `Request failed (${res.status})`);

      setInteractionId(data.interactionId || null);
      setMessages(prev => [...prev, {
        id: 'a-' + Date.now(),
        role: 'assistant',
        text: data.reply,
        navigate: data.navigate || null,
        pendingAction: data.pendingAction || null,
        actionStatus: data.pendingAction ? 'pending' : null, // 'pending' | 'executing' | 'done' | 'cancelled' | 'error'
        actionResult: '',
        usedTools: Array.isArray(data.usedTools) ? data.usedTools : [],
        sources: Array.isArray(data.sources) ? data.sources : [],
      }]);
      // Speak reply if voice replies are on, or if the question was asked by voice.
      if (voiceReplies || fromVoice) speak(toSpeech(data.reply), null, true);
    } catch (err) {
      setError(err.message || 'AI Assistant is unavailable.');
      setMessages(prev => [...prev, {
        id: 'a-' + Date.now(), role: 'assistant', isError: true,
        text: "Sorry, I can't reach the AI right now. You can still check **Dashboard** for today's sales or **Inventory Stock** for low stock.",
      }]);
    } finally {
      setIsSending(false);
    }
  };

  const handleConfirmAction = async (msgId, action) => {
    setMessages(prev => prev.map(m => m.id === msgId ? { ...m, actionStatus: 'executing', actionResult: '' } : m));
    try {
      if (action?.type === 'park_order' && action?.payload) {
        const raw = localStorage.getItem('pos_held_orders');
        const existing = raw ? JSON.parse(raw) : [];
        const entry = {
          id: Date.now(),
          heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          items: action.payload.items || [],
          total: Number(action.payload.total || 0),
          itemCount: Number(action.payload.itemCount || 0),
          customerName: action.payload.customerName || '',
          serviceType: action.payload.serviceType || 'takeout',
          source: 'AI Cashier',
        };
        const next = [entry, ...(Array.isArray(existing) ? existing : [])];
        localStorage.setItem('pos_held_orders', JSON.stringify(next));
        window.dispatchEvent(new Event('pos-held-orders-updated'));
        setMessages(prev => prev.map(m => m.id === msgId ? {
          ...m,
          actionStatus: 'done',
          actionResult: `Parked in POS Hold/Recall (F5) — ${entry.itemCount} item(s), ₱${entry.total.toFixed(2)}.`,
        } : m));
        return;
      }

      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_URL}/assistant/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `Failed (${res.status})`);
      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, actionStatus: 'done', actionResult: data.message || 'Applied successfully.' } : m));
      if (typeof onDataChanged === 'function') onDataChanged();
    } catch (err) {
      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, actionStatus: 'error', actionResult: err.message || 'Failed to execute action.' } : m));
    }
  };

  const handleCancelAction = (msgId) => {
    setMessages(prev => prev.map(m => m.id === msgId ? { ...m, actionStatus: 'cancelled', actionResult: 'Cancelled — no changes were made.' } : m));
  };

  const toggleListening = () => {
    if (!SpeechRecognition) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    if (isListening) { recognitionRef.current?.stop(); return; }
    window.speechSynthesis?.cancel();
    const rec = new SpeechRecognition();
    rec.lang = getTtsSettings().lang === 'fil' ? 'fil-PH' : 'en-PH';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t; else interim += t;
      }
      setInput(finalText + interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') setError('Microphone permission denied.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setError(`Voice error: ${e.error}`);
    };
    rec.onend = () => {
      setIsListening(false);
      if (finalText.trim()) { setInput(''); sendMessage(finalText.trim(), true); }
    };
    recognitionRef.current = rec;
    setError('');
    setIsListening(true);
    rec.start();
  };

  return (
    <div className="no-print fixed bottom-36 right-4 md:bottom-6 md:right-6 z-40 flex flex-col items-end">
      {isOpen && (
        <div className="mb-3 w-[calc(100vw-2rem)] sm:w-[400px] h-[580px] max-h-[80vh] bg-white rounded-2xl shadow-[0_12px_40px_rgba(15,23,42,0.18)] flex flex-col overflow-hidden border border-slate-100">
          {/* Header */}
          <div className="bg-gradient-to-r from-cyan-600 to-sky-600 px-5 py-4 flex items-center justify-between gap-2 shrink-0 text-white">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0 leading-tight">
                <h3 className="font-bold text-sm truncate">POS AI Assistant</h3>
                <p className="text-[11px] text-cyan-50/90 truncate mt-0.5">Live data • Owner & Manager</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button type="button" onClick={toggleVoiceReplies}
                className={`p-2 rounded-full transition-colors ${voiceReplies ? 'bg-white/25' : 'hover:bg-white/15'}`}
                title={voiceReplies ? 'Voice replies ON' : 'Voice replies OFF'}>
                {voiceReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button type="button" onClick={handleReset} className="p-2 rounded-full hover:bg-white/15 transition-colors" title="New conversation">
                <RotateCcw className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => setIsOpen(false)} className="p-2 rounded-full hover:bg-white/15 transition-colors" title="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 bg-white">
            {messages.map(msg => msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[82%] rounded-2xl rounded-br-sm px-4 py-2.5 text-[13px] bg-cyan-600 text-white space-y-2">
                  {msg.imagePreview && (
                    <img src={msg.imagePreview} alt="Uploaded receipt" className="max-h-40 rounded-lg border border-white/20 object-cover" />
                  )}
                  <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                </div>
              </div>
            ) : (
              <div key={msg.id} className={`w-full text-[13px] leading-relaxed ${msg.isError ? 'text-amber-800' : 'text-slate-800'}`}>
                {msg.usedTools?.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {msg.usedTools.map(t => (
                      <span key={t} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-50 text-cyan-800">
                        <Database className="w-3 h-3" />{TOOL_LABELS[t] || t}
                      </span>
                    ))}
                  </div>
                )}
                {renderMessageContent(msg.text)}
                {msg.sources?.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Sources:</span>
                    {msg.sources.map(s => (
                      <span key={s} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-800">{s}</span>
                    ))}
                  </div>
                )}
                {msg.pendingAction && (
                  <div className={`mt-3 rounded-xl border p-3.5 text-xs space-y-2.5 ${
                    msg.pendingAction.destructive
                      ? 'bg-red-50/80 border-red-200'
                      : 'bg-cyan-50/70 border-cyan-200'
                  }`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-black uppercase tracking-wide text-[11px] flex items-center gap-1.5 ${
                        msg.pendingAction.destructive ? 'text-red-700' : 'text-cyan-800'
                      }`}>
                        {msg.pendingAction.destructive ? <ShieldAlert className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        {msg.pendingAction.title}
                      </span>
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        {msg.actionStatus === 'done' ? 'Applied' : msg.actionStatus === 'cancelled' ? 'Cancelled' : 'Needs Approval'}
                      </span>
                    </div>

                    {Array.isArray(msg.pendingAction.details) && msg.pendingAction.details.length > 0 && (
                      <div className="bg-white rounded-lg border border-slate-200/80 p-2.5 space-y-1">
                        {msg.pendingAction.details.map((d, i) => (
                          <div key={i} className="flex justify-between gap-3 text-[11px]">
                            <span className="text-slate-500 font-medium">{d.label}</span>
                            <span className="font-bold text-slate-900 text-right font-mono">{d.value}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.actionStatus === 'pending' || msg.actionStatus === 'error' ? (
                      <div className="space-y-1.5">
                        {msg.actionStatus === 'error' && (
                          <p className="text-[11px] font-semibold text-red-600">{msg.actionResult}</p>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleConfirmAction(msg.id, msg.pendingAction)}
                            className={`flex-1 py-2 rounded-lg text-white font-bold text-xs transition-colors ${
                              msg.pendingAction.destructive
                                ? 'bg-red-600 hover:bg-red-700'
                                : 'bg-cyan-600 hover:bg-cyan-700'
                            }`}
                          >
                            ✓ Confirm & Apply
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelAction(msg.id)}
                            className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : msg.actionStatus === 'executing' ? (
                      <p className="text-[11px] font-semibold text-cyan-700 animate-pulse">Applying change...</p>
                    ) : msg.actionStatus === 'done' ? (
                      <p className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        ✓ {msg.actionResult}
                      </p>
                    ) : (
                      <p className="text-[11px] font-medium text-slate-500 italic">{msg.actionResult}</p>
                    )}
                  </div>
                )}

                {msg.navigate && onNavigate && (
                  <button type="button" onClick={() => { onNavigate(msg.navigate.page); setIsOpen(false); }}
                    className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold transition-colors active:scale-95">
                    Go to {msg.navigate.title} <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}

            {isSending && (
              <div className="flex items-center gap-1.5 py-1">
                {[0, 150, 300].map(d => <span key={d} className="w-2 h-2 rounded-full bg-cyan-600 animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {error && (
            <div className="mx-5 mb-2 px-3 py-1.5 rounded-lg bg-amber-50 text-[11px] text-amber-800 flex items-center gap-1.5 shrink-0">
              <AlertCircle className="w-3 h-3 shrink-0 text-amber-600" /><span className="truncate">{error}</span>
            </div>
          )}

          {/* Composer */}
          <div className="px-5 pt-2 pb-4 bg-white space-y-2.5 shrink-0 border-t border-slate-50">
            {messages.length <= 1 && !isSending && (
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map(q => (
                  <button key={q.label} type="button" onClick={() => sendMessage(q.query)}
                    className="px-3 py-1.5 rounded-full bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-semibold transition-all active:scale-95">
                    {q.label}
                  </button>
                ))}
              </div>
            )}
            {attachedImage && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-cyan-50 border border-cyan-200 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <img src={attachedImage.dataUrl} alt="Invoice preview" className="w-8 h-8 rounded object-cover border border-cyan-200 shrink-0" />
                  <span className="truncate font-semibold text-cyan-900">{attachedImage.name}</span>
                </div>
                <button type="button" onClick={() => setAttachedImage(null)} className="text-slate-500 hover:text-slate-900 p-0.5" title="Remove image">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <form onSubmit={(e) => { e.preventDefault(); sendMessage(); }}
              className={`flex items-center gap-1.5 rounded-xl border bg-white px-2.5 py-2 transition-colors ${isListening ? 'border-red-400' : 'border-slate-300 focus-within:border-cyan-600'}`}>
              <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={handleImagePick} />
              <button type="button" onClick={() => imageInputRef.current?.click()} disabled={isSending}
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-slate-100 text-slate-600 hover:bg-cyan-50 hover:text-cyan-700 transition-colors"
                title="Upload delivery invoice / receipt photo for batch restock">
                <Camera className="w-4 h-4" />
              </button>
              <button type="button" onClick={toggleListening} disabled={isSending}
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all ${isListening ? 'bg-red-500 text-white animate-pulse' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                title={isListening ? 'Stop listening' : 'Tap to speak'}>
                <Mic className="w-4 h-4" />
              </button>
              <input ref={inputRef} type="text" value={input} onChange={e => setInput(e.target.value)}
                placeholder={isListening ? 'Listening… speak now' : attachedImage ? 'Add note or press Send…' : 'Ask, command, or upload invoice…'}
                disabled={isSending}
                className="flex-1 border-0 shadow-none ring-0 bg-transparent p-0 text-[13px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-0" />
              <button type="submit" disabled={isSending || (!input.trim() && !attachedImage)}
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all ${(input.trim() || attachedImage) && !isSending ? 'bg-cyan-600 hover:bg-cyan-700 text-white' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
                title="Send">
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
            <p className="text-[10.5px] text-slate-400 text-center leading-snug">
              Uses live POS data. Stock & catalog edits always require your confirmation.
            </p>
          </div>
        </div>
      )}

      <button type="button" onClick={() => setIsOpen(o => !o)}
        className="flex items-center gap-2.5 px-4 py-3 rounded-full bg-gradient-to-r from-cyan-600 to-sky-600 hover:from-cyan-700 hover:to-sky-700 active:scale-95 text-white font-bold text-xs sm:text-sm shadow-lg shadow-cyan-900/25 border-2 border-white transition-all"
        title="Ask POS AI">
        {isOpen ? (<><X className="w-5 h-5" /><span className="hidden sm:inline">Close</span></>) : (
          <>
            <div className="relative">
              <Sparkles className="w-5 h-5" />
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-300 border-2 border-cyan-600" />
            </div>
            <span className="hidden sm:inline">Ask POS AI</span>
          </>
        )}
      </button>
    </div>
  );
}

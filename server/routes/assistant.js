// POS AI Owner Assistant — Gemini Interactions API with read-only function calling.
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import pool from '../config/database.js';
import { TOOL_DECLARATIONS, runTool, executeAssistantAction, POS_PAGES } from '../services/assistantTools.js';

const router = express.Router();
// Fast primary model first; fall back to secondary model if busy/unavailable.
const MODELS = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', process.env.GEMINI_FALLBACK_MODEL || 'gemini-4-hydrogen'])];
const ALLOWED_ROLES = ['admin', 'manager'];
const MAX_TOOL_ROUNDS = 5;

// Transient failures worth retrying on another model. No status = network/SDK retry failure.
const isTransient = (err) => {
  const s = err?.status ?? err?.statusCode;
  return s === undefined || [408, 429, 500, 502, 503, 504].includes(s);
};

// A model that just failed is skipped for 10 minutes so users don't wait on it repeatedly.
const COOLDOWN_MS = 10 * 60 * 1000;
const downUntil = new Map();
const modelOrder = () => {
  const now = Date.now();
  const healthy = MODELS.filter(m => (downUntil.get(m) || 0) <= now);
  return [...healthy, ...MODELS.filter(m => !healthy.includes(m))];
};

// Optional knowledge base (Gemini File Search) for "how do I...?" questions.
const DEFAULT_FILE_SEARCH_STORE = 'fileSearchStores/posassistantknowledgebase-vwwqlzh132hg';

const clientsByKey = new Map();
const getClientForKey = (apiKey) => {
  if (!apiKey) return null;
  if (!clientsByKey.has(apiKey)) {
    clientsByKey.set(apiKey, new GoogleGenAI({
      apiKey,
      // Fast 15s per-model timeout; our fallback chain switches immediately on transient errors.
      httpOptions: { retryOptions: { attempts: 1 }, timeout: 15000 },
    }));
  }
  return clientsByKey.get(apiKey);
};

// Cache resolved DB config per company for 5 minutes to avoid an extra Supabase query on every chat turn.
const CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;
const configCache = new Map();

// Only attach Gemini File Search when the user is asking a how-to / guide / setup question.
const needsKnowledgeBase = (msg) => {
  const text = String(msg || '').toLowerCase();
  const isGuideQuery = /\b(how\s+do|how\s+to|paano|unsaon|guide|tutorial|step|steps|setup|set\s*up|configure|register|variant|size\s+variant|print|printer|receipt|void|refund|shift|csv|import|migrate|pin|password|explain|instructions|manual)\b/i.test(text);
  const isLiveDataOnly = /\b(sales|revenue|top\s+sell|best\s+sell|low\s+stock|how\s+much|price\s+of|cash\s+drawer|recent\s+order|add\s+\d+|deduct\s+\d+|set\s+.*stock|delete|deactivate)\b/i.test(text);
  return isGuideQuery && !isLiveDataOnly;
};

// Resolve Gemini API key & File Search store from env first, then Supabase system_settings (cached).
const resolveAssistantConfig = async (companyId) => {
  const cacheKey = String(companyId || 'default');
  const cached = configCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let apiKey = (process.env.GEMINI_API_KEY || '').trim();
  let fileSearchStore = (process.env.GEMINI_FILE_SEARCH_STORE || '').trim();

  if (!apiKey || !fileSearchStore) {
    try {
      const res = await pool.query(
        `SELECT key, value, company_id FROM system_settings
         WHERE key IN ('agent_gemini_api_key', 'gemini_api_key', 'gemini_file_search_store')
           AND value IS NOT NULL AND TRIM(value) <> ''
         ORDER BY CASE WHEN company_id::text = $1::text THEN 0 ELSE 1 END`,
        [companyId]
      );
      for (const row of res.rows) {
        const val = String(row.value || '').trim();
        if (!val) continue;
        if (!apiKey && (row.key === 'agent_gemini_api_key' || row.key === 'gemini_api_key')) {
          apiKey = val;
        }
        if (!fileSearchStore && row.key === 'gemini_file_search_store') {
          fileSearchStore = val;
        }
      }
    } catch (err) {
      console.warn('[assistant] Could not read Gemini config from system_settings:', err.message);
    }
  }

  const value = {
    apiKey,
    fileSearchStore: fileSearchStore || DEFAULT_FILE_SEARCH_STORE,
  };
  if (apiKey) {
    configCache.set(cacheKey, { value, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS });
  }
  return value;
};

const buildSystemPrompt = (user, currentPage) => `You are "POS AI", a helpful assistant for the owner/manager of a restaurant/retail business using this POS system.
User: ${user?.name || user?.username || 'Owner'} (role: ${user?.role}). They are currently on page "${currentPage || 'unknown'}".
Current date/time (Asia/Manila): ${new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}.

Rules:
- ALWAYS use the tools to get numbers. Never invent or estimate sales, stock, or order figures.
- Format money as Philippine pesos, e.g. ₱1,250.00.
- Keep answers short and scannable: use **bold** for key numbers and "- " bullet lists.
- Reply in the same language the user uses (English, Tagalog, Cebuano, or Taglish).
- When the user asks where to find something, call find_page, explain briefly, and end your reply with a line exactly like: [[NAVIGATE:page-key]] using the best page key. Only one such line.
- You CAN prepare inventory, catalog, expense, and pricing changes when the user asks — ALWAYS use propose_stock_adjustment, propose_batch_restock, propose_add_product, propose_update_product, propose_delete_product, propose_record_expense, or propose_bulk_price_update. These do NOT modify the database directly; they show a Confirm & Apply card to the user. Tell the user to click **Confirm & Apply** below to save the change.
- If the user attaches a photo of a supplier delivery receipt or invoice, read all line items, quantities, unit costs, and expiry dates from the image and call propose_batch_restock so they can approve the entire delivery in one click.
- Use get_reorder_forecast for sales-velocity restock planning, get_expiring_items for expiry checks, get_margin_alerts for items below cost/thin margin, and get_shift_reconciliation for cash drawer variance checks.
- You CAN also help with Staff/Cashier Management using list_employees, propose_add_employee, and propose_update_employee. When the user asks to add a new cashier/staff member and hasn't provided all 4 details yet, politely ask for the missing ones in a quick bulleted list: **Full Name**, **Username** (short login name, e.g. maria), **Role** (cashier, waiter, manager, or admin), and **4-Digit POS PIN**. Once all 4 are provided, call propose_add_employee to show the Confirm & Apply card.
- You CAN also act as an attentive, polite POS cashier when a customer or staff member wants to place an order through chat: greet them, ask for the items and quantities (and sizes if a product has size variants), ask for optional customer name, service type (dine-in, takeout, or delivery), and any item notes. Use search_products to verify availability and prices, then call propose_park_order so it can be parked into the POS Hold/Recall (F5) queue with 1 click.
- For orders, shifts, or settings changes that don't have a propose_* tool, explain where in the POS they can do it (and include [[NAVIGATE:...]]).
- If a tool returns an error or empty data, say so plainly.
- For "how do I..." / feature-usage questions, use the file_search knowledge base when available and answer only from it; if it has nothing relevant, say you're not sure rather than guessing.`;

const NAV_RE = /\[\[NAVIGATE:([a-z0-9-]+)\]\]/i;
const VALID_PAGES = new Set(POS_PAGES.map(p => p.page));

router.post('/chat', async (req, res) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    if (!ALLOWED_ROLES.includes(role)) {
      return res.status(403).json({ success: false, error: 'AI Assistant is available to admins and managers only.' });
    }
    const companyId = req.company_id;
    if (!companyId) return res.status(400).json({ success: false, error: 'No company context found' });

    const { apiKey, fileSearchStore } = await resolveAssistantConfig(companyId);
    const ai = getClientForKey(apiKey);
    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'Gemini API key is not configured. Save your Gemini API Key in Settings → AI Agent (or set GEMINI_API_KEY in Render).'
      });
    }

    const rawMessage = String(req.body?.message || '').trim().slice(0, 2000);
    const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.replace(/^data:[^;]+;base64,/, '').trim() : '';
    const imageMimeType = typeof req.body?.imageMimeType === 'string' && req.body.imageMimeType.startsWith('image/') ? req.body.imageMimeType : 'image/jpeg';
    const message = rawMessage || (imageBase64 ? 'Read this delivery invoice/receipt photo and prepare a batch restock for all items.' : '');
    if (!message && !imageBase64) return res.status(400).json({ success: false, error: 'Message or image is required' });
    const previousId = req.body?.previousInteractionId || undefined;
    const currentPage = String(req.body?.currentPage || '').slice(0, 60);

    const chatInput = imageBase64
      ? [
          { type: 'text', text: message },
          { type: 'image', data: imageBase64, mime_type: imageMimeType },
        ]
      : message;

    const attachKb = Boolean(fileSearchStore) && needsKnowledgeBase(message);
    const base = {
      system_instruction: buildSystemPrompt(req.user, currentPage),
      tools: [
        ...TOOL_DECLARATIONS,
        ...(attachKb ? [{ type: 'file_search', file_search_store_names: [fileSearchStore] }] : []),
      ],
    };

    // Tries models in order on transient errors; once one works, the rest of this request sticks with it.
    const order = modelOrder();
    let modelIdx = 0;
    const create = async (params) => {
      let lastErr;
      for (; modelIdx < order.length; modelIdx++) {
        const model = order[modelIdx];
        try {
          return await ai.interactions.create({ ...base, ...params, model });
        } catch (err) {
          lastErr = err;
          if (!isTransient(err)) throw err;
          downUntil.set(model, Date.now() + COOLDOWN_MS);
          console.warn(`[assistant] ${model} unavailable (${err.status ?? 'network'}): trying next model`);
        }
      }
      throw lastErr;
    };

    let interaction;
    try {
      interaction = await create({ input: chatInput, previous_interaction_id: previousId });
    } catch (err) {
      // Expired/invalid previous interaction → start a fresh conversation.
      if (!previousId || isTransient(err)) throw err;
      interaction = await create({ input: chatInput });
    }

    const usedTools = [];
    let pendingAction = null;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const calls = (interaction.steps || []).filter(s => s.type === 'function_call');
      if (!calls.length) break;
      const results = [];
      for (const call of calls) {
        usedTools.push(call.name);
        const result = await runTool(call.name, call.arguments, companyId);
        if (result?.pending_action) {
          pendingAction = result.pending_action;
        }
        results.push({
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          result: [{ type: 'text', text: JSON.stringify(result) }],
        });
      }
      interaction = await create({ input: results, previous_interaction_id: interaction.id });
    }

    let reply = interaction.output_text || '';
    let navigate = null;
    const m = reply.match(NAV_RE);
    if (m) {
      if (VALID_PAGES.has(m[1])) navigate = { page: m[1], title: POS_PAGES.find(p => p.page === m[1]).title };
      reply = reply.replace(NAV_RE, '').trim();
    }

    // Knowledge-base citations (File Search) from the final answer.
    const sources = new Set();
    for (const step of interaction.steps || []) {
      if (step.type === 'file_search_call') usedTools.push('file_search');
      if (step.type !== 'model_output') continue;
      for (const block of step.content || []) {
        for (const a of block.annotations || []) {
          if (a.type === 'file_citation' && a.file_name) sources.add(a.file_name);
        }
      }
    }

    res.json({
      success: true,
      reply: reply || "Sorry, I couldn't come up with an answer. Please try rephrasing.",
      interactionId: interaction.id,
      navigate,
      pendingAction,
      usedTools: [...new Set(usedTools)],
      sources: [...sources],
    });
  } catch (error) {
    console.error('[assistant] chat error:', error?.status ?? '', error?.message || error);
    if (isTransient(error)) {
      return res.status(503).json({ success: false, error: 'The AI is busy right now. Please try again in a moment.' });
    }
    res.status(500).json({ success: false, error: 'AI Assistant is temporarily unavailable.' });
  }
});

// POST /api/assistant/execute — Execute a user-confirmed inventory/product action
router.post('/execute', async (req, res) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    if (!ALLOWED_ROLES.includes(role)) {
      return res.status(403).json({ success: false, error: 'Only admins and managers can execute AI inventory actions.' });
    }
    const companyId = req.company_id;
    if (!companyId) return res.status(400).json({ success: false, error: 'No company context found.' });

    const { action } = req.body || {};
    if (!action || !action.type || !action.payload) {
      return res.status(400).json({ success: false, error: 'Missing action payload.' });
    }
    if (['add_employee', 'update_employee'].includes(action.type) && role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Only admins can add or update staff members.' });
    }

    const actorName = req.user?.name || req.user?.username || 'AI Assistant';
    const result = await executeAssistantAction(action, companyId, actorName);
    res.json({ success: true, message: result.message, result });
  } catch (error) {
    console.error('[assistant] execute error:', error?.message || error);
    res.status(400).json({ success: false, error: error?.message || 'Failed to apply action.' });
  }
});

export default router;

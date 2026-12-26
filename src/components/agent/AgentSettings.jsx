import React, { useState, useEffect } from 'react';
import {
  Play,
  CheckCircle,
  AlertTriangle,
  Loader,
  Sparkles,
  Eye,
  EyeOff,
  Save,
  Zap,
  Database,
  Globe,
  BookOpen,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { fetchWithAuth } from '../../App.jsx';

const DEFAULT_KB_STORE = 'fileSearchStores/posassistantknowledgebase-vwwqlzh132hg';

export default function AgentSettings({ apiUrl }) {
  const [config, setConfig] = useState({
    agent_gemini_api_key: '',
    gemini_file_search_store: '',
    agent_target_url: '',
    agent_ai_prompt: '',
    agent_target_email: '',
  });
  const [showKey, setShowKey] = useState(false);
  const [showScraper, setShowScraper] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [scraperOutput, setScraperOutput] = useState('');

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await fetchWithAuth(`${apiUrl}/settings`);
      const data = await res.json();
      if (data.success && data.settings) {
        const loaded = {
          agent_gemini_api_key: data.settings.agent_gemini_api_key || '',
          gemini_file_search_store: data.settings.gemini_file_search_store || '',
          agent_target_url: data.settings.agent_target_url || '',
          agent_ai_prompt: data.settings.agent_ai_prompt || '',
          agent_target_email: data.settings.agent_target_email || '',
        };
        setConfig(loaded);
        if (loaded.agent_target_url || loaded.agent_ai_prompt) {
          setShowScraper(true);
        }
      }
    } catch (err) {
      console.error('Failed to fetch AI settings:', err);
      setError('Could not load saved AI settings.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      setMessage('');
      setError('');

      const res = await fetchWithAuth(`${apiUrl}/settings`, {
        method: 'PUT',
        body: JSON.stringify({ settings: config }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage('AI configuration saved to database.');
      } else {
        setError(data.error || 'Failed to save settings.');
      }
    } catch (err) {
      setError('Network error while saving settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestAssistant = async () => {
    try {
      setTesting(true);
      setTestResult(null);
      setError('');
      setMessage('');

      // Save key first so the test uses the latest input
      if (config.agent_gemini_api_key.trim()) {
        await fetchWithAuth(`${apiUrl}/settings`, {
          method: 'PUT',
          body: JSON.stringify({ settings: config }),
        });
      }

      const start = Date.now();
      const res = await fetchWithAuth(`${apiUrl}/assistant/chat`, {
        method: 'POST',
        body: JSON.stringify({
          message: 'Reply with OK and confirm you can access live POS data.',
          currentPage: 'settings-agent',
        }),
      });
      const data = await res.json().catch(() => ({}));
      const elapsed = ((Date.now() - start) / 1000).toFixed(1);

      if (res.ok && data.success) {
        setTestResult({
          ok: true,
          elapsed,
          reply: data.reply || 'Connected!',
          model: data.model || 'Gemini',
        });
      } else {
        setTestResult({
          ok: false,
          elapsed,
          reply: data.error || `Request failed (${res.status})`,
        });
      }
    } catch (err) {
      setTestResult({ ok: false, elapsed: '0.0', reply: err.message || 'Connection failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleTriggerScraper = async () => {
    try {
      setTriggering(true);
      setMessage('');
      setError('');
      setScraperOutput('');

      const res = await fetchWithAuth(`${apiUrl}/agent/trigger`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setMessage('Web agent completed and email sent.');
        if (data.data) setScraperOutput(String(data.data));
      } else {
        setError(data.error || 'Failed to run web agent.');
      }
    } catch (err) {
      setError('Network error executing web agent.');
    } finally {
      setTriggering(false);
    }
  };

  const hasApiKey = Boolean(config.agent_gemini_api_key.trim());

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Sparkles size={24} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900">AI Assistant & Agent Setup</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Manage your Gemini API key, POS knowledge base, and optional web scraper
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold self-start sm:self-center ${
            hasApiKey
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-amber-50 text-amber-700 border border-amber-200'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${hasApiKey ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {hasApiKey ? 'API Key Configured' : 'API Key Needed'}
        </span>
      </div>

      {/* Feedback Alerts */}
      {message && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm font-medium flex items-center gap-2.5">
          <CheckCircle size={18} className="text-emerald-600 shrink-0" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm font-medium flex items-center gap-2.5">
          <AlertTriangle size={18} className="text-red-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-gray-500 text-sm">
          <Loader className="animate-spin mx-auto text-cyan-600 mb-2" size={24} />
          Loading AI configuration...
        </div>
      ) : (
        <>
          {/* Section 1: POS AI Assistant Core Setup */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database size={18} className="text-cyan-600" />
                <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wide">
                  POS AI Assistant Configuration
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-gray-500">
                Primary: gemini-4-hydrogen · Fallback: gemini-3.5-flash-lite
              </span>
            </div>

            <div className="p-6 space-y-5">
              {/* Capabilities Overview */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-cyan-50/60 border border-cyan-100">
                  <p className="text-xs font-bold text-cyan-900">📊 Live Sales & Shifts</p>
                  <p className="text-[11px] text-cyan-700 mt-0.5">
                    Today/week/month sales, payment splits, top sellers & cash drawer
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-100">
                  <p className="text-xs font-bold text-indigo-900">🔎 Product & Stock Lookup</p>
                  <p className="text-[11px] text-indigo-700 mt-0.5">
                    Search products, prices, size variants, barcodes & low stock alerts
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-100">
                  <p className="text-xs font-bold text-emerald-900">📘 POS How-To Guides</p>
                  <p className="text-[11px] text-emerald-700 mt-0.5">
                    Answers step-by-step questions from your Gemini File Search store
                  </p>
                </div>
              </div>

              {/* Gemini API Key */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                  Google Gemini API Key
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={config.agent_gemini_api_key}
                    onChange={(e) => setConfig({ ...config, agent_gemini_api_key: e.target.value })}
                    placeholder="AIza... or AQ...."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl pl-4 pr-12 py-2.5 text-sm font-mono text-gray-900 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1"
                    title={showKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showKey ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1.5">
                  Saved in your Supabase database — shared automatically by the POS AI Assistant and Web Agent (no Render environment variable needed).
                </p>
              </div>

              {/* File Search Store ID */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5">
                  <BookOpen size={15} className="text-cyan-600" />
                  Knowledge Base Store ID (Optional)
                </label>
                <input
                  type="text"
                  value={config.gemini_file_search_store}
                  onChange={(e) => setConfig({ ...config, gemini_file_search_store: e.target.value })}
                  placeholder={DEFAULT_KB_STORE}
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl px-4 py-2.5 text-sm font-mono text-gray-900 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all"
                />
                <p className="text-xs text-gray-500 mt-1.5">
                  Leave blank to use the default POS Knowledge Base (<span className="font-mono text-gray-600">{DEFAULT_KB_STORE}</span>).
                </p>
              </div>

              {/* Action Row */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="px-5 py-2.5 bg-cyan-600 hover:bg-cyan-700 text-white font-semibold text-sm rounded-xl flex items-center gap-2 shadow-sm transition-colors disabled:opacity-60"
                >
                  {saving ? <Loader className="animate-spin" size={16} /> : <Save size={16} />}
                  {saving ? 'Saving...' : 'Save Configuration'}
                </button>

                <button
                  type="button"
                  onClick={handleTestAssistant}
                  disabled={testing || !hasApiKey}
                  className="px-5 py-2.5 bg-white border border-gray-300 hover:border-cyan-500 hover:text-cyan-700 text-gray-700 font-semibold text-sm rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {testing ? <Loader className="animate-spin" size={16} /> : <Zap size={16} className="text-amber-500" />}
                  {testing ? 'Testing AI...' : 'Test AI Connection'}
                </button>
              </div>

              {/* Connection Test Output */}
              {testResult && (
                <div
                  className={`p-4 rounded-xl border text-sm ${
                    testResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold flex items-center gap-1.5">
                      {testResult.ok ? <CheckCircle size={16} className="text-emerald-600" /> : <AlertTriangle size={16} className="text-red-500" />}
                      {testResult.ok ? 'AI Assistant Connected!' : 'Connection Test Failed'}
                    </span>
                    <span className="text-xs opacity-75 font-mono">
                      {testResult.elapsed}s
                    </span>
                  </div>
                  <p className="text-xs whitespace-pre-wrap leading-relaxed">{testResult.reply}</p>
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Optional Web Scraping & Email Agent */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setShowScraper((v) => !v)}
              className="w-full px-6 py-4 bg-gray-50 hover:bg-gray-100/80 transition-colors flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5">
                <Globe size={18} className="text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wide">
                    Web Scraping & Email Agent (Optional)
                  </h3>
                  <p className="text-xs text-gray-500">
                    Extract data from an external webpage using Gemini and email the summary
                  </p>
                </div>
              </div>
              {showScraper ? <ChevronUp size={18} className="text-gray-500" /> : <ChevronDown size={18} className="text-gray-500" />}
            </button>

            {showScraper && (
              <div className="p-6 border-t border-gray-200 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">Target Website URL</label>
                    <input
                      type="url"
                      value={config.agent_target_url}
                      onChange={(e) => setConfig({ ...config, agent_target_url: e.target.value })}
                      placeholder="https://example.com/prices"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-4 py-2.5 text-sm text-gray-900 focus:bg-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-1">Recipient Email</label>
                    <input
                      type="email"
                      value={config.agent_target_email}
                      onChange={(e) => setConfig({ ...config, agent_target_email: e.target.value })}
                      placeholder="owner@yourstore.com"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-4 py-2.5 text-sm text-gray-900 focus:bg-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    Extraction Instruction (AI Prompt)
                  </label>
                  <textarea
                    value={config.agent_ai_prompt}
                    onChange={(e) => setConfig({ ...config, agent_ai_prompt: e.target.value })}
                    placeholder="e.g. List all product names and prices as bullet points."
                    rows={3}
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3.5 text-sm text-gray-900 focus:bg-white focus:outline-none focus:border-cyan-500 resize-y"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="px-4 py-2.5 bg-gray-800 hover:bg-gray-900 text-white font-semibold text-sm rounded-xl flex items-center gap-2 transition-colors disabled:opacity-60"
                  >
                    {saving ? <Loader className="animate-spin" size={16} /> : <Save size={16} />}
                    Save Settings
                  </button>
                  <button
                    type="button"
                    onClick={handleTriggerScraper}
                    disabled={
                      triggering ||
                      !config.agent_target_url ||
                      !config.agent_ai_prompt ||
                      !config.agent_target_email ||
                      !hasApiKey
                    }
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {triggering ? <Loader className="animate-spin" size={16} /> : <Play size={16} />}
                    {triggering ? 'Running Agent...' : 'Run Web Agent Now'}
                  </button>
                </div>

                {scraperOutput && (
                  <div className="mt-4 bg-gray-50 border border-gray-200 rounded-xl p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
                      Extracted Result
                    </p>
                    <pre className="text-xs text-gray-800 whitespace-pre-wrap font-sans leading-relaxed">
                      {scraperOutput}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

import React, { useState, useEffect, useCallback } from 'react';
import { Wallet, RefreshCw, PlusCircle, Trash2, Receipt, FileText, Banknote } from 'lucide-react';

const EXPENSE_CATEGORIES = [
  'Supplies & Packaging',
  'Utilities',
  'Transportation / Delivery',
  'Food & Beverage',
  'Maintenance & Repairs',
  'Staff Allowance',
  'Office / Store Supplies',
  'Miscellaneous',
];

export default function CashDrawerExpensesPage({
  apiUrl,
  fetchWithAuth,
  currency = 'PHP',
  setCurrentPage,
}) {
  const [expenses, setExpenses] = useState([]);
  const [activeShift, setActiveShift] = useState(null);
  const [totalAmount, setTotalAmount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scope, setScope] = useState('shift'); // 'shift' | 'all'
  const [notice, setNotice] = useState(null); // { type: 'ok' | 'err', text: string }

  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');

  const loadExpenses = useCallback(async (targetScope = scope) => {
    try {
      setLoading(true);
      const res = await fetchWithAuth(`${apiUrl}/shifts/expenses?scope=${targetScope}`);
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data) {
        setExpenses(Array.isArray(json.data.expenses) ? json.data.expenses : []);
        setActiveShift(json.data.active_shift || null);
        setTotalAmount(Number(json.data.total_amount || 0));
      } else {
        setNotice({ type: 'err', text: json.error || 'Failed to load expenses' });
      }
    } catch (err) {
      setNotice({ type: 'err', text: err.message || 'Network error loading expenses' });
    } finally {
      setLoading(false);
    }
  }, [apiUrl, fetchWithAuth, scope]);

  useEffect(() => {
    loadExpenses(scope);
  }, [loadExpenses, scope]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setNotice(null);
    const num = parseFloat(amount);
    if (!category) {
      setNotice({ type: 'err', text: 'Please select an expense category.' });
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setNotice({ type: 'err', text: 'Please enter a valid expense amount greater than 0.' });
      return;
    }

    try {
      setSaving(true);
      const res = await fetchWithAuth(`${apiUrl}/shifts/expenses`, {
        method: 'POST',
        body: JSON.stringify({ category, amount: num, remarks }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setCategory('');
        setAmount('');
        setRemarks('');
        setNotice({ type: 'ok', text: 'Cash drawer expense recorded.' });
        await loadExpenses(scope);
      } else {
        setNotice({ type: 'err', text: json.error || 'Failed to record expense' });
      }
    } catch (err) {
      setNotice({ type: 'err', text: err.message || 'Network error recording expense' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this expense record?')) return;
    try {
      const res = await fetchWithAuth(`${apiUrl}/shifts/expenses/${id}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        await loadExpenses(scope);
      } else {
        setNotice({ type: 'err', text: json.error || 'Failed to delete expense' });
      }
    } catch (err) {
      setNotice({ type: 'err', text: err.message || 'Network error deleting expense' });
    }
  };

  const currencyLabel = currency === 'PHP' ? 'PHP' : currency;

  return (
    <div className="min-h-screen bg-gray-100 px-3 sm:px-4 pt-3 pb-8 font-sans antialiased text-sm text-gray-800">
      <div className="w-full max-w-[1600px] mx-auto space-y-3">
        {/* Top Header Card */}
        <div className="bg-slate-900 text-white rounded-xl border border-slate-800 shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-cyan-600/20 border border-cyan-500/40 text-cyan-300 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight leading-tight">Cash Drawer Expenses</h1>
              <p className="text-xs text-slate-400">
                {activeShift ? `Cashier Shift #${activeShift.id}` : 'No Active Shift (General)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex bg-slate-800 p-0.5 rounded-lg border border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setScope('shift')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  scope === 'shift' ? 'bg-cyan-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Current Shift
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  scope === 'all' ? 'bg-cyan-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                All Recent
              </button>
            </div>
            <button
              type="button"
              onClick={() => loadExpenses(scope)}
              disabled={loading}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 transition-colors"
              title="Refresh expenses"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
            {setCurrentPage && (
              <button
                type="button"
                onClick={() => setCurrentPage('pos')}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold transition-colors"
              >
                Back to POS
              </button>
            )}
          </div>
        </div>

        {/* Total Cash Expenses Summary Card */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-xs px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-cyan-50 border border-cyan-100 text-cyan-700 flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                Total Cash Expenses
              </p>
              <p className="text-2xl font-bold text-gray-900 font-mono tabular-nums leading-tight">
                {currencyLabel}{totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-gray-100 border border-gray-200 text-xs font-semibold text-gray-600 tabular-nums">
            {expenses.length} {expenses.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {notice && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-between ${
              notice.type === 'err'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="opacity-60 hover:opacity-100 ml-3">✕</button>
          </div>
        )}

        {/* Record New Expense Form */}
        <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-gray-200 shadow-xs p-4 space-y-3">
          <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
            <PlusCircle className="w-4 h-4 text-cyan-600" />
            <h2 className="text-sm font-bold text-gray-900">Record New Expense</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Expense Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs bg-white focus:outline-none focus:border-cyan-500"
              >
                <option value="">Select expense category</option>
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Expense Amount</label>
              <div className="relative">
                <Banknote className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-xs font-mono tabular-nums focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Expense Remarks</label>
            <div className="relative">
              <FileText className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Enter reason or expense details..."
                className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-cyan-500 resize-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors disabled:opacity-60 flex items-center gap-1.5"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Record Expense'}</span>
            </button>
          </div>
        </form>

        {/* Recorded Expenses List */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <h3 className="text-xs font-bold text-gray-800 uppercase tracking-wide">
              Expense History ({expenses.length})
            </h3>
            <span className="text-[11px] text-gray-500">
              {scope === 'shift' && activeShift ? `Showing Shift #${activeShift.id}` : 'Showing recent 100 entries'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-data-table">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Time</th>
                  <th className="text-left px-3 py-2 font-semibold">Category</th>
                  <th className="text-left px-3 py-2 font-semibold">Remarks</th>
                  <th className="text-left px-3 py-2 font-semibold">Recorded By</th>
                  <th className="text-right px-3 py-2 font-semibold">Amount</th>
                  <th className="text-center px-3 py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-gray-400">
                      {loading ? 'Loading expenses...' : 'No cash drawer expenses recorded yet.'}
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className="px-3 py-2 text-gray-500 tabular-nums whitespace-nowrap">
                        {exp.created_at ? new Date(exp.created_at).toLocaleString() : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span className="px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-800 border border-cyan-200 font-semibold text-[11px]">
                          {exp.category}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-gray-700">{exp.remarks || '—'}</td>
                      <td className="px-3 py-2 text-gray-600">{exp.employee_name || 'Staff'}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-gray-900 tabular-nums">
                        {currencyLabel}{Number(exp.amount || 0).toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDelete(exp.id)}
                          className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                          title="Delete expense"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

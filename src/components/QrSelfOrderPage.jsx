import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ShoppingBag, Search, Plus, Minus, Trash2, Bell, BellRing,
  CheckCircle2, Clock, ChefHat, X, Volume2, RefreshCw
} from 'lucide-react';

export default function QrSelfOrderPage({ apiUrl, companyId }) {
  const storageKey = `qr_active_order_${companyId || 'default'}`;

  const [store, setStore] = useState({ company_id: companyId, name: 'Store Menu', currency: 'PHP' });
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [sizeModalProduct, setSizeModalProduct] = useState(null);
  const [showCartDrawer, setShowCartDrawer] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [activeOrderId, setActiveOrderId] = useState(() => {
    try {
      return localStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [trackedOrder, setTrackedOrder] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isRinging, setIsRinging] = useState(false);

  const audioCtxRef = useRef(null);
  const prevStatusRef = useRef(null);

  const currencySymbol = store.currency === 'USD' ? '$' : store.currency === 'EUR' ? '€' : '₱';
  const formatMoney = (n) => `${currencySymbol}${Number(n || 0).toFixed(2)}`;

  const playChime = useCallback((triple = false) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();

      const notes = triple ? [880, 1108.73, 1318.51, 880, 1318.51] : [880, 1174.66];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(gain);
        gain.connect(ctx.destination);
        const start = ctx.currentTime + idx * 0.16;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    } catch {
      // Ignore audio errors on restricted devices
    }
  }, []);

  const enableSoundAlert = () => {
    setSoundEnabled(true);
    playChime(false);
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    } catch {
      // Ignore
    }
  };

  // Load store menu
  useEffect(() => {
    let cancelled = false;
    const loadMenu = async () => {
      setLoading(true);
      setError('');
      try {
        const qs = companyId ? `?cid=${encodeURIComponent(companyId)}` : '';
        const res = await fetch(`${apiUrl}/qr-order/menu${qs}`);
        const data = await res.json();
        if (!cancelled) {
          if (data.success) {
            setStore(data.store);
            setProducts(data.products || []);
          } else {
            setError(data.error || 'Store menu unavailable');
          }
        }
      } catch {
        if (!cancelled) setError('Could not connect to store server.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadMenu();
    return () => { cancelled = true; };
  }, [apiUrl, companyId]);

  // Poll active order status
  const fetchTrackedOrder = useCallback(async () => {
    if (!activeOrderId) return;
    try {
      const qs = companyId ? `?cid=${encodeURIComponent(companyId)}` : '';
      const res = await fetch(`${apiUrl}/qr-order/track/${activeOrderId}${qs}`);
      const data = await res.json();
      if (data.success && data.order) {
        const nextStatus = data.order.status;
        if (prevStatusRef.current && prevStatusRef.current !== 'ready' && nextStatus === 'ready') {
          setIsRinging(true);
          playChime(true);
          if (navigator.vibrate) {
            try { navigator.vibrate([300, 150, 300, 150, 300]); } catch { /* ignore */ }
          }
          try {
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification(`${store.name} — Order ${data.order.queue_number} Ready!`, {
                body: 'Your order is ready for pickup at the counter.'
              });
            }
          } catch { /* ignore */ }
        }
        if (nextStatus !== 'ready') {
          setIsRinging(false);
        }
        prevStatusRef.current = nextStatus;
        setTrackedOrder(data.order);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [activeOrderId, apiUrl, companyId, playChime, store.name]);

  useEffect(() => {
    if (!activeOrderId) return;
    fetchTrackedOrder();
    const timer = setInterval(fetchTrackedOrder, 3500);
    return () => clearInterval(timer);
  }, [activeOrderId, fetchTrackedOrder]);

  // Repeat ring chime while status is 'ready' and ringing is active
  useEffect(() => {
    if (!isRinging) return;
    const ringTimer = setInterval(() => {
      playChime(true);
      if (navigator.vibrate) {
        try { navigator.vibrate([250, 120, 250]); } catch { /* ignore */ }
      }
    }, 4500);
    return () => clearInterval(ringTimer);
  }, [isRinging, playChime]);

  const categories = ['All', ...Array.from(new Set(products.map((p) => p.category || 'Other').filter(Boolean)))];

  const filteredProducts = products.filter((p) => {
    const matchesCat = selectedCategory === 'All' || (p.category || 'Other') === selectedCategory;
    const q = searchQuery.trim().toLowerCase();
    const matchesQ = !q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  const addToCart = (product, size = null) => {
    if (Array.isArray(product.sizes) && product.sizes.length > 0 && !size) {
      setSizeModalProduct(product);
      return;
    }
    const price = size ? Number(size.price) : Number(product.price || 0);
    const sizeName = size ? size.name : null;
    const displayName = sizeName ? `${product.name} (${sizeName})` : product.name;

    setCart((prev) => {
      const idx = prev.findIndex((i) => String(i.id) === String(product.id) && (i.selectedSize || null) === sizeName);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [...prev, {
        id: product.id,
        name: product.name,
        displayName,
        category: product.category || '',
        selectedSize: sizeName,
        size_id: size?.id || null,
        price,
        quantity: 1
      }];
    });
    setSizeModalProduct(null);
  };

  const updateCartQty = (idx, delta) => {
    setCart((prev) =>
      prev
        .map((item, i) => (i === idx ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const cartTotal = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);

  const handleSubmitOrder = async (e) => {
    e.preventDefault();
    if (cart.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      // Unlock audio on user submit gesture so ringing works when order is ready
      enableSoundAlert();

      const res = await fetch(`${apiUrl}/qr-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: store.company_id || companyId,
          customer_name: customerName.trim() || 'Walk-in Guest',
          customer_note: customerNote.trim(),
          items: cart
        })
      });
      const data = await res.json();
      if (data.success && data.order) {
        localStorage.setItem(storageKey, String(data.order.id));
        prevStatusRef.current = data.order.status;
        setTrackedOrder(data.order);
        setActiveOrderId(String(data.order.id));
        setCart([]);
        setShowCartDrawer(false);
      } else {
        alert(data.error || 'Failed to submit order');
      }
    } catch {
      alert('Network error submitting order.');
    } finally {
      setSubmitting(false);
    }
  };

  const startNewOrder = () => {
    setIsRinging(false);
    prevStatusRef.current = null;
    setTrackedOrder(null);
    setActiveOrderId('');
    try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
  };

  // LIVE ORDER TRACKER VIEW
  if (activeOrderId && trackedOrder) {
    const st = trackedOrder.status;
    const isReady = st === 'ready';
    const isDone = st === 'completed' || st === 'cancelled';

    return (
      <div className="min-h-screen bg-[#0B1220] text-slate-100 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#111827] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
          <div className={`px-5 py-4 flex items-center justify-between ${isReady ? 'bg-emerald-600 animate-pulse' : 'bg-cyan-700'}`}>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-white/80">{store.name}</p>
              <h1 className="text-lg font-black text-white">Self-Order Tracker</h1>
            </div>
            <button
              type="button"
              onClick={enableSoundAlert}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border ${
                soundEnabled
                  ? 'bg-white/20 text-white border-white/40'
                  : 'bg-amber-400 text-slate-950 border-amber-300'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              {soundEnabled ? 'Sound On' : 'Enable Ring'}
            </button>
          </div>

          <div className="p-5 space-y-5">
            {/* Queue Number */}
            <div className="text-center bg-[#0B1220] border border-slate-800 rounded-xl p-5">
              <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Your Queue Number</p>
              <p className="text-5xl font-black font-mono text-cyan-300 mt-1">{trackedOrder.queue_number}</p>
              <p className="text-xs text-slate-400 mt-2">
                Name: <span className="text-white font-semibold">{trackedOrder.customer_name}</span>
              </p>
            </div>

            {/* Status Banner */}
            {isReady ? (
              <div className="bg-emerald-950/70 border-2 border-emerald-400 rounded-xl p-4 text-center space-y-3">
                <BellRing className="w-10 h-10 text-emerald-400 mx-auto animate-bounce" />
                <div>
                  <h2 className="text-xl font-black text-emerald-300 uppercase">Order Ready!</h2>
                  <p className="text-xs text-emerald-100 mt-1">Please proceed to the counter to pick up your order.</p>
                </div>
                {isRinging && (
                  <button
                    type="button"
                    onClick={() => setIsRinging(false)}
                    className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider"
                  >
                    Stop Ring / On My Way
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {[
                  { id: 'held', label: 'Sent to Counter (Hold / Recall)', icon: Clock, active: st === 'held', done: ['recalled', 'preparing', 'ready', 'completed'].includes(st) },
                  { id: 'recalled', label: 'Recalled / Preparing', icon: ChefHat, active: st === 'recalled' || st === 'preparing', done: ['ready', 'completed'].includes(st) },
                  { id: 'ready', label: 'Ready for Pickup', icon: Bell, active: st === 'ready', done: st === 'completed' }
                ].map((step) => (
                  <div
                    key={step.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border ${
                      step.active
                        ? 'bg-cyan-950/50 border-cyan-500 text-cyan-200'
                        : step.done
                        ? 'bg-emerald-950/30 border-emerald-700/50 text-emerald-300'
                        : 'bg-[#0B1220] border-slate-800 text-slate-500'
                    }`}
                  >
                    {step.done ? <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" /> : <step.icon className="w-5 h-5 shrink-0" />}
                    <span className="text-xs font-bold">{step.label}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Order Summary */}
            <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase">
                <span>Items</span>
                <span>{formatMoney(trackedOrder.total)}</span>
              </div>
              <div className="divide-y divide-slate-800/80 text-xs">
                {(trackedOrder.items || []).map((it, idx) => (
                  <div key={idx} className="py-1.5 flex items-center justify-between">
                    <span className="text-slate-200">{it.quantity}× {it.displayName || it.name}</span>
                    <span className="font-mono text-slate-300">{formatMoney(it.price * it.quantity)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={fetchTrackedOrder}
                className="px-4 py-2.5 rounded-xl bg-[#162032] border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
              <button
                type="button"
                onClick={startNewOrder}
                className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-wide ${
                  isDone || isReady
                    ? 'bg-cyan-600 hover:bg-cyan-500 text-white'
                    : 'bg-[#162032] border border-slate-700 text-slate-300'
                }`}
              >
                {isDone ? 'Start New Order' : 'Order Another'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 pb-24">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#111827]/95 backdrop-blur border-b border-slate-800 px-4 py-3">
        <div className="max-w-3xl mx-auto space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">Self-Service Menu</p>
              <h1 className="text-base font-black text-white">{store.name}</h1>
            </div>
            <button
              type="button"
              onClick={enableSoundAlert}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border ${
                soundEnabled ? 'bg-cyan-950/60 border-cyan-500/50 text-cyan-300' : 'bg-[#162032] border-slate-700 text-slate-300'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              {soundEnabled ? 'Ring Ready' : 'Enable Ring'}
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items..."
              className="w-full pl-9 pr-3 py-2 bg-[#0B1220] border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-cyan-600 text-white'
                    : 'bg-[#162032] text-slate-300 border border-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Product Grid */}
      <main className="max-w-3xl mx-auto p-4">
        {loading ? (
          <p className="text-center text-slate-400 py-16 text-sm">Loading menu...</p>
        ) : error ? (
          <p className="text-center text-red-400 py-16 text-sm">{error}</p>
        ) : filteredProducts.length === 0 ? (
          <p className="text-center text-slate-500 py-16 text-sm">No matching items found.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredProducts.map((product) => {
              const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
              const minPrice = hasSizes
                ? Math.min(...product.sizes.map((s) => Number(s.price)))
                : Number(product.price || 0);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => addToCart(product)}
                  className="text-left bg-[#111827] hover:bg-[#162032] border border-slate-800 hover:border-cyan-500/60 rounded-xl p-3 flex flex-col justify-between transition-all active:scale-[0.98]"
                >
                  <div>
                    {(product.image_url || product.image) && (
                      <img
                        src={product.image_url || product.image}
                        alt={product.name}
                        className="w-full h-24 object-cover rounded-lg mb-2 bg-slate-900"
                      />
                    )}
                    <p className="text-xs font-bold text-white line-clamp-2">{product.name}</p>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-sm font-black font-mono text-cyan-300">
                      {hasSizes ? `From ${formatMoney(minPrice)}` : formatMoney(minPrice)}
                    </span>
                    <span className="w-6 h-6 rounded-lg bg-cyan-600/20 text-cyan-300 flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Bottom Cart Bar */}
      {cartCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 p-3 bg-[#0B1220]/95 backdrop-blur border-t border-slate-800">
          <div className="max-w-3xl mx-auto">
            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              className="w-full py-3.5 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-sm flex items-center justify-between shadow-xl"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4" />
                View Order ({cartCount} {cartCount === 1 ? 'item' : 'items'})
              </span>
              <span className="font-mono">{formatMoney(cartTotal)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Size Picker Modal */}
      {sizeModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#111827] border border-slate-700 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">{sizeModalProduct.name}</h3>
              <button type="button" onClick={() => setSizeModalProduct(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              {sizeModalProduct.sizes.map((s) => (
                <button
                  key={s.id || s.name}
                  type="button"
                  onClick={() => addToCart(sizeModalProduct, s)}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-[#162032] hover:bg-cyan-600/20 border border-slate-700 hover:border-cyan-400 text-xs font-bold"
                >
                  <span className="text-white">{s.name}</span>
                  <span className="font-mono text-cyan-300">{formatMoney(s.price)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cart & Submit Drawer */}
      {showCartDrawer && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSubmitOrder}
            className="w-full max-w-md bg-[#111827] border border-slate-700 rounded-t-2xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 bg-cyan-700 flex items-center justify-between">
              <h3 className="text-sm font-black text-white uppercase">Review Your Order</h3>
              <button type="button" onClick={() => setShowCartDrawer(false)} className="text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              {cart.map((item, idx) => (
                <div key={`${item.id}-${item.selectedSize || ''}`} className="flex items-center justify-between gap-2 bg-[#0B1220] border border-slate-800 rounded-xl p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">{item.displayName}</p>
                    <p className="text-[11px] font-mono text-cyan-300">{formatMoney(item.price)} each</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => updateCartQty(idx, -1)} className="w-7 h-7 rounded-lg bg-[#162032] border border-slate-700 flex items-center justify-center">
                      {item.quantity === 1 ? <Trash2 className="w-3.5 h-3.5 text-red-400" /> : <Minus className="w-3.5 h-3.5" />}
                    </button>
                    <span className="w-6 text-center text-xs font-mono font-bold">{item.quantity}</span>
                    <button type="button" onClick={() => updateCartQty(idx, 1)} className="w-7 h-7 rounded-lg bg-[#162032] border border-slate-700 flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">Your Name (for Queue Callout)</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Maria"
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">Order Note (Optional)</label>
                  <input
                    type="text"
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Less ice, extra bag, etc."
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-800 bg-[#0B1220] space-y-2">
              <div className="flex items-center justify-between text-sm font-black">
                <span className="text-slate-400">Total</span>
                <span className="font-mono text-cyan-300 text-lg">{formatMoney(cartTotal)}</span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-black text-sm uppercase tracking-wide"
              >
                {submitting ? 'Sending to Counter...' : 'Submit Order & Get Queue #'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}


import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ShoppingBag, Search, Plus, Minus, Trash2, X, Store, Volume2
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
  const [showTrackerView, setShowTrackerView] = useState(() => {
    try {
      return Boolean(localStorage.getItem(storageKey));
    } catch {
      return false;
    }
  });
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
          setShowTrackerView(true);
          setIsRinging(true);
          playChime(true);
          if (navigator.vibrate) {
            try { navigator.vibrate([300, 150, 300, 150, 300]); } catch { /* ignore */ }
          }
          try {
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification(`${store.name} — Number ${data.order.queue_number} Ready!`, {
                body: 'Your order is ready at the counter.'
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
        setShowTrackerView(true);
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
    setShowTrackerView(false);
    try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
  };

  const formatTime = (iso) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  // LIVE ORDER TRACKER VIEW (Reference-inspired Light Card + Full-Green Ready Screen)
  if (activeOrderId && trackedOrder && showTrackerView) {
    const st = trackedOrder.status;
    const isReady = st === 'ready';
    const isDone = st === 'completed' || st === 'cancelled';

    if (isReady) {
      return (
        <div className="min-h-screen bg-[#146C3B] text-white flex flex-col items-center justify-center p-5">
          <div className="w-full max-w-sm space-y-5 text-center">
            <div className="space-y-1">
              <p className="text-sm text-emerald-100 font-medium">Your number at {store.name}</p>
              <p className="text-6xl font-black tracking-tight">{trackedOrder.queue_number}</p>
              <p className="text-3xl font-black mt-1">Ready</p>
            </div>

            <div className="space-y-2 text-sm text-emerald-50">
              <p>Show this number to the cashier.</p>
              <p className="font-bold">This stops when the cashier hands over your order.</p>
            </div>

            {isRinging && (
              <button
                type="button"
                onClick={() => setIsRinging(false)}
                className="w-full py-2.5 rounded-xl bg-white text-[#146C3B] font-bold text-xs uppercase tracking-wide shadow"
              >
                Stop Buzzer
              </button>
            )}

            <div className="border-t border-white/25 pt-4 text-left text-xs space-y-1 text-emerald-50">
              {(trackedOrder.items || []).map((it, idx) => (
                <div key={idx}>{it.quantity} × {it.displayName || it.name}</div>
              ))}
              <div className="pt-1 font-bold text-white">Total: {formatMoney(trackedOrder.total)}</div>
              {trackedOrder.created_at && (
                <div className="text-emerald-100/80">Ordered at {formatTime(trackedOrder.created_at)}</div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowTrackerView(false)}
                className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold shadow"
              >
                Back to menu
              </button>
            </div>
          </div>
        </div>
      );
    }

    const statusTitle =
      st === 'held'
        ? 'Proceed to counter'
        : st === 'completed'
        ? 'Completed'
        : st === 'cancelled'
        ? 'Cancelled'
        : 'Being prepared';

    const statusSubtitle =
      st === 'held'
        ? 'Please go to the counter to pay for your order.'
        : st === 'completed'
        ? 'Order handed over. Thank you!'
        : st === 'cancelled'
        ? 'This order was cancelled.'
        : "Paid. We'll ring your phone when it's ready.";

    return (
      <div className="min-h-screen bg-gray-100 text-zinc-900 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl border border-gray-200/80 p-6 space-y-4">
          <div className="text-center space-y-1">
            <p className="text-xs font-medium text-gray-500">Your number at {store.name}</p>
            <p className="text-5xl font-black tracking-tight text-zinc-900">{trackedOrder.queue_number}</p>
            <p className="text-lg font-extrabold text-zinc-900 pt-1">{statusTitle}</p>
            <p className="text-xs text-gray-600">{statusSubtitle}</p>
            {!isDone && (
              <p className="text-xs font-bold text-zinc-900 pt-0.5">
                Keep this page open and your volume up.
              </p>
            )}
          </div>

          {!isDone && !soundEnabled && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] text-center text-gray-600 font-medium">
                Tap the button so your phone can buzz you. Without it, this phone stays silent.
              </p>
              <button
                type="button"
                onClick={enableSoundAlert}
                className="w-full py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
              >
                <Volume2 className="w-4 h-4" />
                Turn on my buzzer
              </button>
            </div>
          )}

          <div className="border-t border-gray-100 pt-3 text-xs text-gray-700 space-y-1">
            {(trackedOrder.items || []).map((it, idx) => (
              <div key={idx}>{it.quantity} × {it.displayName || it.name}</div>
            ))}
            <div className="pt-1 font-bold text-zinc-900">Total: {formatMoney(trackedOrder.total)}</div>
            {trackedOrder.created_at && (
              <div className="text-gray-500">Ordered at {formatTime(trackedOrder.created_at)}</div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {isDone ? (
              <button
                type="button"
                onClick={startNewOrder}
                className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold"
              >
                Start new order
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={startNewOrder}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-gray-500 hover:bg-gray-100"
                >
                  New order
                </button>
                <button
                  type="button"
                  onClick={() => setShowTrackerView(false)}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold"
                >
                  Back to menu
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 text-zinc-900 pb-28">
      {/* Light Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200 px-4 py-3">
        <div className="max-w-3xl mx-auto space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center shadow-xs">
                <Store className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Self-Service Menu</p>
                <h1 className="text-base font-black text-zinc-900 leading-tight">{store.name}</h1>
              </div>
            </div>
            <button
              type="button"
              onClick={enableSoundAlert}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                soundEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-white border-gray-200 text-zinc-700 hover:bg-gray-100'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              {soundEnabled ? 'Buzzer On' : 'Enable Buzzer'}
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search menu..."
              className="w-full pl-9 pr-3 py-2 bg-gray-100 border border-gray-200 rounded-xl text-sm text-zinc-900 placeholder-gray-400 focus:outline-none focus:bg-white focus:border-zinc-900"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Product List / Grid (Light Mode) */}
      <main className="max-w-3xl mx-auto p-4">
        {loading ? (
          <p className="text-center text-gray-400 py-16 text-sm">Loading menu...</p>
        ) : error ? (
          <p className="text-center text-red-500 py-16 text-sm">{error}</p>
        ) : filteredProducts.length === 0 ? (
          <p className="text-center text-gray-400 py-16 text-sm">No matching items found.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {filteredProducts.map((product) => {
              const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
              const minPrice = hasSizes
                ? Math.min(...product.sizes.map((s) => Number(s.price)))
                : Number(product.price || 0);
              return (
                <div
                  key={product.id}
                  onClick={() => addToCart(product)}
                  className="bg-white hover:border-zinc-400 border border-gray-200 rounded-2xl p-2.5 sm:p-3 flex flex-col justify-between gap-2 shadow-xs cursor-pointer transition-all active:scale-[0.99]"
                >
                  <div>
                    {(product.image_url || product.image) && (
                      <img
                        src={product.image_url || product.image}
                        alt={product.name}
                        className="w-full h-24 sm:h-28 object-cover rounded-xl bg-gray-100 mb-2"
                      />
                    )}
                    <p className="text-xs sm:text-sm font-bold text-zinc-900 line-clamp-2 leading-snug">{product.name}</p>
                  </div>
                  <div className="flex items-center justify-between gap-1.5 pt-1">
                    <p className="text-xs font-extrabold text-zinc-800 truncate">
                      {hasSizes ? `From ${formatMoney(minPrice)}` : formatMoney(minPrice)}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); addToCart(product); }}
                      className="px-2.5 py-1 rounded-full bg-red-700 hover:bg-red-800 text-white text-[11px] font-bold shrink-0"
                    >
                      Add
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Bottom Floating Bar: Active Order Pill + Cart Bar */}
      {(cartCount > 0 || (activeOrderId && trackedOrder)) && (
        <div className="fixed bottom-0 inset-x-0 z-40 p-3 bg-white/95 backdrop-blur border-t border-gray-200">
          <div className="max-w-3xl mx-auto space-y-2">
            {activeOrderId && trackedOrder && (
              <button
                type="button"
                onClick={() => setShowTrackerView(true)}
                className={`w-full py-2.5 px-4 rounded-xl border text-xs font-bold flex items-center justify-between ${
                  trackedOrder.status === 'ready'
                    ? 'bg-[#146C3B] text-white border-[#146C3B]'
                    : 'bg-gray-100 text-zinc-900 border-gray-300'
                }`}
              >
                <span>
                  Number {trackedOrder.queue_number}:{' '}
                  {trackedOrder.status === 'ready'
                    ? 'Ready for pickup!'
                    : trackedOrder.status === 'held'
                    ? 'Proceed to counter to pay'
                    : 'Being prepared'}
                </span>
                <span className="underline">View</span>
              </button>
            )}

            {cartCount > 0 && (
              <button
                type="button"
                onClick={() => setShowCartDrawer(true)}
                className="w-full py-3 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-sm flex items-center justify-between shadow-lg"
              >
                <span className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4" />
                  View Order ({cartCount} {cartCount === 1 ? 'item' : 'items'})
                </span>
                <span>{formatMoney(cartTotal)}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Size Picker Modal (Light) */}
      {sizeModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-zinc-900">{sizeModalProduct.name}</h3>
              <button type="button" onClick={() => setSizeModalProduct(null)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              {sizeModalProduct.sizes.map((s) => (
                <button
                  key={s.id || s.name}
                  type="button"
                  onClick={() => addToCart(sizeModalProduct, s)}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-gray-50 hover:bg-gray-100 border border-gray-200 text-xs font-bold"
                >
                  <span className="text-zinc-900">{s.name}</span>
                  <span className="text-zinc-900">{formatMoney(s.price)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cart & Submit Drawer (Light) */}
      {showCartDrawer && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSubmitOrder}
            className="w-full max-w-md bg-white border border-gray-200 rounded-t-2xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3.5 border-b border-gray-200 flex items-center justify-between">
              <h3 className="text-sm font-black text-zinc-900">Your Order</h3>
              <button type="button" onClick={() => setShowCartDrawer(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              {cart.map((item, idx) => (
                <div key={`${item.id}-${item.selectedSize || ''}`} className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-xl p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-zinc-900 truncate">{item.displayName}</p>
                    <p className="text-[11px] text-gray-500">{formatMoney(item.price)} each</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => updateCartQty(idx, -1)} className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-zinc-700">
                      {item.quantity === 1 ? <Trash2 className="w-3.5 h-3.5 text-red-500" /> : <Minus className="w-3.5 h-3.5" />}
                    </button>
                    <span className="w-6 text-center text-xs font-bold">{item.quantity}</span>
                    <button type="button" onClick={() => updateCartQty(idx, 1)} className="w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-zinc-700">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="space-y-2 pt-2 border-t border-gray-100">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Your Name (Optional)</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Maria"
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm text-zinc-900 placeholder-gray-400 focus:outline-none focus:bg-white focus:border-zinc-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Note (Optional)</label>
                  <input
                    type="text"
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Less ice, extra bag, etc."
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm text-zinc-900 placeholder-gray-400 focus:outline-none focus:bg-white focus:border-zinc-900"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-gray-200 bg-gray-50 space-y-2">
              <div className="flex items-center justify-between text-sm font-black">
                <span className="text-gray-500">Total</span>
                <span className="text-zinc-900 text-lg">{formatMoney(cartTotal)}</span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white font-bold text-sm"
              >
                {submitting ? 'Sending to Counter...' : 'Submit Order & Get Number'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

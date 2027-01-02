import React, { useState, useEffect } from 'react';
import {
  Utensils, ShoppingBag, ShoppingCart, Plus, Minus, Trash2, X, Search, RotateCcw, CheckCircle2, Printer, Store
} from 'lucide-react';

export default function KioskSelfOrderPage({ apiUrl, companyId }) {
  const [store, setStore] = useState({ company_id: companyId, name: 'Self-Order Kiosk', currency: 'PHP' });
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // 'welcome' | 'menu' | 'done'
  const [step, setStep] = useState('welcome');
  const [diningType, setDiningType] = useState('Dine In'); // 'Dine In' | 'Take Out'
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [cart, setCart] = useState([]);
  const [activeProduct, setActiveProduct] = useState(null);
  const [modalSize, setModalSize] = useState(null);
  const [modalQty, setModalQty] = useState(1);

  const [showReview, setShowReview] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [submittedOrder, setSubmittedOrder] = useState(null);
  const [resetSeconds, setResetSeconds] = useState(10);

  const currencySymbol = store.currency === 'USD' ? '$' : store.currency === 'EUR' ? '€' : '₱';
  const formatMoney = (n) => `${currencySymbol}${Number(n || 0).toFixed(2)}`;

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

  const resetKiosk = () => {
    setCart([]);
    setCustomerName('');
    setSearchQuery('');
    setSelectedCategory('All');
    setShowReview(false);
    setActiveProduct(null);
    setSubmittedOrder(null);
    setStep('welcome');
  };

  // Auto-reset after order confirmation
  useEffect(() => {
    if (step !== 'done') return;
    setResetSeconds(10);
    const interval = setInterval(() => {
      setResetSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          resetKiosk();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [step]);

  const categories = ['All', ...Array.from(new Set(products.map((p) => p.category || 'Other').filter(Boolean)))];

  const filteredProducts = products.filter((p) => {
    const matchesCat = selectedCategory === 'All' || (p.category || 'Other') === selectedCategory;
    const q = searchQuery.trim().toLowerCase();
    const matchesQ = !q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  const openProductModal = (product) => {
    const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
    setActiveProduct(product);
    setModalSize(hasSizes ? product.sizes[0] : null);
    setModalQty(1);
  };

  const confirmAddProduct = () => {
    if (!activeProduct) return;
    const sizeName = modalSize ? modalSize.name : null;
    const price = modalSize ? Number(modalSize.price) : Number(activeProduct.price || 0);
    const displayName = sizeName ? `${activeProduct.name} (${sizeName})` : activeProduct.name;

    setCart((prev) => {
      const idx = prev.findIndex((i) => String(i.id) === String(activeProduct.id) && (i.selectedSize || null) === sizeName);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, quantity: i.quantity + modalQty } : i));
      }
      return [...prev, {
        id: activeProduct.id,
        name: activeProduct.name,
        displayName,
        category: activeProduct.category || '',
        selectedSize: sizeName,
        size_id: modalSize?.id || null,
        price,
        quantity: modalQty
      }];
    });
    setActiveProduct(null);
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
      const res = await fetch(`${apiUrl}/qr-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: store.company_id || companyId,
          customer_name: customerName.trim() || `Kiosk (${diningType})`,
          customer_note: `Kiosk • ${diningType}`,
          items: cart
        })
      });
      const data = await res.json();
      if (data.success && data.order) {
        setSubmittedOrder(data.order);
        setShowReview(false);
        setStep('done');
      } else {
        alert(data.error || 'Failed to place order');
      }
    } catch {
      alert('Network error placing order.');
    } finally {
      setSubmitting(false);
    }
  };

  // SCREEN 1: WELCOME / ATTRACT SCREEN
  if (step === 'welcome') {
    return (
      <div className="min-h-screen bg-gray-50 text-zinc-900 flex flex-col items-center justify-between p-6 sm:p-10 select-none">
        <div className="w-full max-w-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-red-600 text-white flex items-center justify-center shadow-md">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-gray-400">Self-Ordering Kiosk</p>
              <h1 className="text-xl font-black text-zinc-900">{store.name}</h1>
            </div>
          </div>
          {products.length > 0 && (
            <span className="px-3 py-1 rounded-full bg-white border border-gray-300 text-zinc-700 text-xs font-bold">
              {products.length} items available
            </span>
          )}
        </div>

        <div className="w-full max-w-2xl text-center space-y-8 my-auto py-8">
          <div className="space-y-3">
            <p className="inline-block px-4 py-1.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-xs font-black uppercase tracking-widest">
              Fast &amp; Easy Ordering
            </p>
            <h2 className="text-4xl sm:text-6xl font-black tracking-tight text-zinc-900 leading-none">
              Tap to Order
            </h2>
            <p className="text-base sm:text-lg text-gray-500 font-medium">
              Where will you be eating today?
            </p>
          </div>

          {loading ? (
            <p className="text-sm text-gray-400 font-semibold py-8">Loading store menu...</p>
          ) : error ? (
            <p className="text-sm text-red-600 font-semibold py-8">{error}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <button
                type="button"
                onClick={() => { setDiningType('Dine In'); setStep('menu'); }}
                className="group bg-white hover:bg-red-600 border-2 border-gray-200 hover:border-red-600 rounded-3xl p-8 sm:p-10 flex flex-col items-center justify-center gap-4 shadow-lg transition-all active:scale-[0.98]"
              >
                <div className="w-20 h-20 rounded-2xl bg-red-50 group-hover:bg-white/20 text-red-600 group-hover:text-white flex items-center justify-center transition-colors">
                  <Utensils className="w-10 h-10" />
                </div>
                <div>
                  <p className="text-2xl font-black text-zinc-900 group-hover:text-white">Dine In</p>
                  <p className="text-xs font-semibold text-gray-400 group-hover:text-red-100 mt-1">Eat here at the store</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => { setDiningType('Take Out'); setStep('menu'); }}
                className="group bg-white hover:bg-zinc-900 border-2 border-gray-200 hover:border-zinc-900 rounded-3xl p-8 sm:p-10 flex flex-col items-center justify-center gap-4 shadow-lg transition-all active:scale-[0.98]"
              >
                <div className="w-20 h-20 rounded-2xl bg-gray-100 group-hover:bg-white/15 text-zinc-800 group-hover:text-white flex items-center justify-center transition-colors">
                  <ShoppingBag className="w-10 h-10" />
                </div>
                <div>
                  <p className="text-2xl font-black text-zinc-900 group-hover:text-white">Take Out</p>
                  <p className="text-xs font-semibold text-gray-400 group-hover:text-gray-300 mt-1">Pack to go</p>
                </div>
              </button>
            </div>
          )}
        </div>

        <p className="text-xs text-gray-400 font-medium">
          Place your order here and pay at the counter with your Queue Number.
        </p>
      </div>
    );
  }

  // SCREEN 4: BIG QUEUE NUMBER CONFIRMATION + AUTO RESET
  if (step === 'done' && submittedOrder) {
    return (
      <div className="min-h-screen bg-gray-50 text-zinc-900 flex flex-col items-center justify-center p-6 select-none">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-gray-200 p-8 text-center space-y-6">
          <div className="w-14 h-14 rounded-2xl bg-zinc-900 text-white flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-widest text-gray-400">{store.name} · {diningType}</p>
            <h2 className="text-lg font-black text-zinc-900">Your Queue Number</h2>
            <p className="text-6xl font-black tracking-tight text-red-600 py-2">{submittedOrder.queue_number}</p>
          </div>

          <div className="bg-gray-50 border border-gray-300 rounded-2xl p-4 space-y-1">
            <p className="text-sm font-black text-zinc-900">Please proceed to the counter to pay</p>
            <p className="text-xs text-gray-600">
              Total Due: <span className="font-black text-zinc-900">{formatMoney(submittedOrder.total)}</span>
            </p>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-5 py-3 rounded-full bg-white border border-zinc-900 text-zinc-900 hover:bg-gray-100 text-xs font-bold flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              Print Slip
            </button>
            <button
              type="button"
              onClick={resetKiosk}
              className="flex-1 py-3 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-bold"
            >
              Done ({resetSeconds}s)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // SCREEN 2: SPLIT-SCREEN KIOSK MENU
  return (
    <div className="h-screen bg-gray-50 text-zinc-900 flex flex-col overflow-hidden select-none">
      {/* Top Bar */}
      <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-black text-zinc-900 leading-tight">{store.name}</h1>
            <button
              type="button"
              onClick={() => setDiningType((d) => (d === 'Dine In' ? 'Take Out' : 'Dine In'))}
              className="text-[11px] font-bold text-red-600 hover:underline"
            >
              {diningType} (Tap to switch)
            </button>
          </div>
        </div>

        <div className="flex-1 max-w-sm relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search menu..."
            className="w-full pl-9 pr-3 py-2 bg-gray-100 border border-gray-200 rounded-xl text-sm focus:outline-none focus:bg-white focus:border-zinc-900"
          />
        </div>

        <button
          type="button"
          onClick={resetKiosk}
          className="px-4 py-2 rounded-full border border-gray-300 bg-white hover:bg-gray-100 text-xs font-bold text-gray-700 flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Start Over
        </button>
      </header>

      {/* Main Split Content */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Category Sidebar */}
        <aside className="w-32 sm:w-48 bg-white border-r border-gray-200 overflow-y-auto p-2.5 space-y-1.5 shrink-0">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`w-full text-left px-4 py-3 rounded-full text-xs sm:text-sm font-extrabold transition-all ${
                  active
                    ? 'bg-red-600 text-white shadow-md'
                    : 'bg-gray-50 text-zinc-700 hover:bg-gray-100'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </aside>

        {/* Right Product Grid */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-5">
          {filteredProducts.length === 0 ? (
            <div className="h-full flex items-center justify-center text-gray-400 text-sm font-semibold">
              No items found in this category.
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 pb-4">
              {filteredProducts.map((product) => {
                const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
                const minPrice = hasSizes
                  ? Math.min(...product.sizes.map((s) => Number(s.price)))
                  : Number(product.price || 0);
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => openProductModal(product)}
                    className="bg-white hover:border-red-500 border border-gray-200 rounded-2xl p-3.5 text-left flex flex-col justify-between shadow-xs hover:shadow-md transition-all active:scale-[0.98]"
                  >
                    <div>
                      {(product.image_url || product.image) ? (
                        <img
                          src={product.image_url || product.image}
                          alt={product.name}
                          className="w-full h-28 sm:h-36 object-cover rounded-xl bg-gray-100 mb-3"
                        />
                      ) : (
                        <div className="w-full h-24 sm:h-28 rounded-xl bg-gray-100 flex items-center justify-center mb-3 text-gray-300">
                          <Utensils className="w-8 h-8" />
                        </div>
                      )}
                      <p className="text-sm font-extrabold text-zinc-900 line-clamp-2 leading-snug">{product.name}</p>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-sm font-black text-red-600">
                        {hasSizes ? `From ${formatMoney(minPrice)}` : formatMoney(minPrice)}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-red-600 text-white text-xs font-bold">
                        + Add
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* Bottom Order Bar */}
      <footer className="bg-white border-t border-gray-200 px-5 py-3.5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-zinc-900 shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase text-gray-400">Your Order ({cartCount} {cartCount === 1 ? 'item' : 'items'})</p>
            <p className="text-2xl font-black text-zinc-900">{formatMoney(cartTotal)}</p>
          </div>
        </div>
        <button
          type="button"
          disabled={cartCount === 0}
          onClick={() => setShowReview(true)}
          className="px-8 py-3.5 rounded-full bg-red-600 hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-base shadow-lg transition-colors"
        >
          Review &amp; Pay →
        </button>
      </footer>

      {/* Item Customization Modal */}
      {activeProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-200 overflow-hidden">
            <div className="p-5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-lg font-black text-zinc-900">{activeProduct.name}</h3>
              <button type="button" onClick={() => setActiveProduct(null)} className="p-1 text-gray-400 hover:text-gray-600">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {(activeProduct.image_url || activeProduct.image) && (
                <img
                  src={activeProduct.image_url || activeProduct.image}
                  alt={activeProduct.name}
                  className="w-full h-44 object-cover rounded-2xl bg-gray-100"
                />
              )}

              {Array.isArray(activeProduct.sizes) && activeProduct.sizes.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Select Size / Option</p>
                  <div className="grid grid-cols-2 gap-2">
                    {activeProduct.sizes.map((s) => {
                      const selected = modalSize?.name === s.name;
                      return (
                        <button
                          key={s.id || s.name}
                          type="button"
                          onClick={() => setModalSize(s)}
                          className={`p-3 rounded-xl border-2 text-left transition-all ${
                            selected ? 'border-red-600 bg-red-50' : 'border-gray-200 bg-white hover:border-gray-300'
                          }`}
                        >
                          <p className="text-xs font-extrabold text-zinc-900">{s.name}</p>
                          <p className="text-sm font-black text-red-600 mt-0.5">{formatMoney(s.price)}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-2xl p-3">
                <span className="text-sm font-bold text-zinc-700">Quantity</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    className="w-10 h-10 rounded-full bg-white border border-gray-300 flex items-center justify-center text-zinc-800"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center text-lg font-black">{modalQty}</span>
                  <button
                    type="button"
                    onClick={() => setModalQty((q) => q + 1)}
                    className="w-10 h-10 rounded-full bg-white border border-gray-300 flex items-center justify-center text-zinc-800"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={confirmAddProduct}
                className="w-full py-4 rounded-full bg-red-600 hover:bg-red-700 text-white font-black text-base shadow-lg"
              >
                Add to Order — {formatMoney((modalSize ? Number(modalSize.price) : Number(activeProduct.price || 0)) * modalQty)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCREEN 3: REVIEW ORDER MODAL */}
      {showReview && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitOrder}
            className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-gray-200 max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black text-zinc-900">Review Your Order</h3>
                <p className="text-xs font-semibold text-gray-400">{diningType}</p>
              </div>
              <button type="button" onClick={() => setShowReview(false)} className="p-1 text-gray-400 hover:text-gray-600">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {cart.map((item, idx) => (
                <div key={`${item.id}-${item.selectedSize || ''}`} className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-200 rounded-2xl p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-zinc-900 truncate">{item.displayName}</p>
                    <p className="text-xs font-semibold text-red-600">{formatMoney(item.price * item.quantity)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => updateCartQty(idx, -1)} className="w-9 h-9 rounded-full bg-white border border-gray-300 flex items-center justify-center">
                      {item.quantity === 1 ? <Trash2 className="w-4 h-4 text-red-500" /> : <Minus className="w-4 h-4" />}
                    </button>
                    <span className="w-7 text-center text-sm font-black">{item.quantity}</span>
                    <button type="button" onClick={() => updateCartQty(idx, 1)} className="w-9 h-9 rounded-full bg-white border border-gray-300 flex items-center justify-center">
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="pt-2">
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Your Name (Optional)</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter your name for counter callout..."
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm focus:outline-none focus:bg-white focus:border-zinc-900"
                />
              </div>
            </div>

            <div className="p-5 border-t border-gray-200 bg-gray-50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-500">Total to Pay at Counter</span>
                <span className="text-2xl font-black text-zinc-900">{formatMoney(cartTotal)}</span>
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowReview(false)}
                  className="px-6 py-3.5 rounded-full border border-gray-300 bg-white text-zinc-700 font-bold text-sm"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-3.5 rounded-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black text-base shadow-lg"
                >
                  {submitting ? 'Sending Order...' : 'Confirm & Pay at Counter'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}


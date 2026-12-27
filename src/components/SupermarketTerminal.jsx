import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Barcode,
  Search,
  Trash2,
  CreditCard,
  LayoutGrid,
  Percent,
  Inbox,
  Edit3,
  X,
  Camera,
  CheckCircle,
  AlertTriangle,
  Plus,
  Minus,
  PauseCircle,
  Tag,
  Printer,
} from 'lucide-react';

export default function SupermarketTerminal({
  menuData = [],
  cartItems = [],
  addToCart,
  openItemPicker,
  updateQuantity,
  removeFromCart,
  clearCart,
  subtotal = 0,
  discountAmount = 0,
  tax = 0,
  taxRate = 0,
  total = 0,
  discountType,
  setDiscountType,
  customDiscountPercent,
  setCustomDiscountPercent,
  customDiscountAmount,
  setCustomDiscountAmount,
  resetDiscount,
  formatMoney,
  currentShift,
  onStartShift,
  onOpenPayment,
  onOpenCashDrawer,
  lastOrderData,
  onReprintLastReceipt,
  startCameraScanner,
  onSwitchToStandard,
  isOnline,
}) {
  const [scanInput, setScanInput] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [toast, setToast] = useState(null); // { type: 'ok' | 'warn' | 'err', text: string }

  // Held / Parked orders (persisted in localStorage)
  const [heldOrders, setHeldOrders] = useState(() => {
    try {
      const raw = localStorage.getItem('pos_held_orders');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const saveHeldOrders = (next) => {
    setHeldOrders(next);
    try { localStorage.setItem('pos_held_orders', JSON.stringify(next)); } catch { /* ignore */ }
  };

  // Modals
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);

  const [showQtyModal, setShowQtyModal] = useState(false);
  const [qtyValue, setQtyValue] = useState('1');

  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [showPriceCheckModal, setShowPriceCheckModal] = useState(false);
  const [priceCheckInput, setPriceCheckInput] = useState('');
  const [priceCheckItem, setPriceCheckItem] = useState(null);

  const barcodeRef = useRef(null);
  const searchInputRef = useRef(null);
  const qtyInputRef = useRef(null);
  const priceCheckInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = (text, type = 'ok') => {
    setToast({ text, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  };

  const focusBarcode = () => {
    setTimeout(() => {
      barcodeRef.current?.focus();
    }, 30);
  };

  // Keep barcode input focused on mount and whenever all sub-modals close
  useEffect(() => {
    if (!showSearchModal && !showQtyModal && !showDiscountModal && !showHoldModal && !showPriceCheckModal) {
      focusBarcode();
    }
  }, [showSearchModal, showQtyModal, showDiscountModal, showHoldModal, showPriceCheckModal]);

  // Keep selectedIndex within bounds
  useEffect(() => {
    if (cartItems.length === 0) {
      setSelectedIndex(0);
    } else if (selectedIndex >= cartItems.length) {
      setSelectedIndex(cartItems.length - 1);
    }
  }, [cartItems.length, selectedIndex]);

  // Focus modal inputs when opened
  useEffect(() => {
    if (showSearchModal) {
      setSearchCursor(0);
      setTimeout(() => searchInputRef.current?.focus(), 30);
    }
  }, [showSearchModal]);

  useEffect(() => {
    if (showQtyModal) {
      setTimeout(() => {
        qtyInputRef.current?.focus();
        qtyInputRef.current?.select();
      }, 30);
    }
  }, [showQtyModal]);

  useEffect(() => {
    if (showPriceCheckModal) {
      setTimeout(() => {
        priceCheckInputRef.current?.focus();
        priceCheckInputRef.current?.select();
      }, 30);
    }
  }, [showPriceCheckModal]);

  // Filtered products for F1 text-only search grid
  const activeProducts = useMemo(
    () => (Array.isArray(menuData) ? menuData.filter((p) => p.active !== false) : []),
    [menuData]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeProducts.slice(0, 80);
    return activeProducts
      .filter(
        (p) =>
          (p.name && p.name.toLowerCase().includes(q)) ||
          (p.barcode && String(p.barcode).toLowerCase().includes(q)) ||
          (p.sku && String(p.sku).toLowerCase().includes(q)) ||
          (p.category && p.category.toLowerCase().includes(q))
      )
      .slice(0, 80);
  }, [activeProducts, searchQuery]);

  // Add item (optionally with multiplier qty)
  const addItemWithQty = (product, qty = 1) => {
    const hasSizes = Array.isArray(product.sizes) && product.sizes.length > 0;
    if (hasSizes && openItemPicker) {
      openItemPicker(product);
      showToast(`Select size/option for ${product.name}`, 'ok');
      return;
    }

    const existingIdx = cartItems.findIndex(
      (c) => String(c.id) === String(product.id) && !c.selectedSize
    );
    if (existingIdx >= 0) {
      const existing = cartItems[existingIdx];
      updateQuantity(existing.id, (existing.quantity || 1) + qty, existing.selectedSize);
      setSelectedIndex(existingIdx);
    } else {
      addToCart(product);
      if (qty > 1) {
        // Queue quantity update after initial add
        setTimeout(() => updateQuantity(product.id, qty, null), 20);
      }
      setSelectedIndex(cartItems.length);
    }
    showToast(`Added ${product.name} × ${qty}`, 'ok');
  };

  // Handle Barcode / Quick Entry submit (supports "5*barcode" or "5*name")
  const handleScanSubmit = (e) => {
    e.preventDefault();
    const raw = scanInput.trim();
    if (!raw) return;

    let qty = 1;
    let code = raw;
    const multMatch = raw.match(/^(\d+)\s*[*xX]\s*(.+)$/);
    if (multMatch) {
      qty = Math.max(1, parseInt(multMatch[1], 10) || 1);
      code = multMatch[2].trim();
    }

    const lower = code.toLowerCase();

    // 1. Exact barcode or SKU match
    const exact = activeProducts.find(
      (p) =>
        (p.barcode && String(p.barcode).trim().toLowerCase() === lower) ||
        (p.sku && String(p.sku).trim().toLowerCase() === lower)
    );
    if (exact) {
      addItemWithQty(exact, qty);
      setScanInput('');
      focusBarcode();
      return;
    }

    // 2. Exact name match
    const exactName = activeProducts.find(
      (p) => p.name && p.name.trim().toLowerCase() === lower
    );
    if (exactName) {
      addItemWithQty(exactName, qty);
      setScanInput('');
      focusBarcode();
      return;
    }

    // 3. Partial match
    const matches = activeProducts.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(lower)) ||
        (p.barcode && String(p.barcode).toLowerCase().includes(lower)) ||
        (p.sku && String(p.sku).toLowerCase().includes(lower))
    );

    if (matches.length === 1) {
      addItemWithQty(matches[0], qty);
      setScanInput('');
      focusBarcode();
    } else if (matches.length > 1) {
      setSearchQuery(code);
      setShowSearchModal(true);
      setScanInput('');
    } else {
      showToast(`Not found: "${code}"`, 'err');
      setScanInput('');
      focusBarcode();
    }
  };

  const openEditQtyForSelected = () => {
    if (cartItems.length === 0) {
      showToast('No items in order to edit.', 'warn');
      return;
    }
    const item = cartItems[selectedIndex] || cartItems[cartItems.length - 1];
    if (!item) return;
    setQtyValue(String(item.quantity || 1));
    setShowQtyModal(true);
  };

  const confirmEditQty = (e) => {
    e.preventDefault();
    const item = cartItems[selectedIndex];
    if (!item) {
      setShowQtyModal(false);
      return;
    }
    const parsed = parseInt(qtyValue, 10);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      updateQuantity(item.id, parsed, item.selectedSize);
      showToast(
        parsed === 0 ? `Removed ${item.name}` : `Updated ${item.name} qty to ${parsed}`,
        'ok'
      );
    }
    setShowQtyModal(false);
    focusBarcode();
  };

  const handleVoidSelected = () => {
    if (cartItems.length === 0) {
      showToast('No item selected to remove.', 'warn');
      return;
    }
    const item = cartItems[selectedIndex];
    if (!item) return;
    removeFromCart(item.id, item.selectedSize);
    showToast(`Removed ${item.name}`, 'warn');
    focusBarcode();
  };

  const handleClearOrder = () => {
    if (cartItems.length === 0) return;
    if (window.confirm(`Clear all ${cartItems.length} item(s) from the current order?`)) {
      clearCart();
      resetDiscount?.();
      showToast('Order cleared', 'warn');
      focusBarcode();
    }
  };

  const handleOpenDrawer = async () => {
    if (!onOpenCashDrawer) {
      showToast('Cash drawer trigger is not available.', 'warn');
      return;
    }
    const res = await onOpenCashDrawer();
    if (res?.ok) {
      showToast(res.message || 'Cash drawer opened', 'ok');
    } else {
      showToast(res?.message || 'Connect Bluetooth thermal printer to open drawer', 'warn');
    }
    focusBarcode();
  };

  const handleCharge = () => {
    if (cartItems.length === 0) {
      showToast('Scan or add an item before charging.', 'warn');
      return;
    }
    onOpenPayment();
  };

  const handleHoldCurrentOrder = () => {
    if (cartItems.length === 0) {
      showToast('No items to hold.', 'warn');
      return;
    }
    const entry = {
      id: Date.now(),
      heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      items: cartItems.map((i) => ({ ...i })),
      total,
      itemCount: cartItems.reduce((s, i) => s + (Number(i.quantity) || 1), 0),
      discountType,
      customDiscountPercent,
      customDiscountAmount,
    };
    saveHeldOrders([entry, ...heldOrders]);
    clearCart();
    resetDiscount?.();
    setShowHoldModal(false);
    showToast(`Order parked (${entry.itemCount} items). Press F5 anytime to recall.`, 'ok');
    focusBarcode();
  };

  const handleRecallOrder = (held) => {
    if (cartItems.length > 0 && !window.confirm('Replace current cart with this held order?')) {
      return;
    }
    clearCart();
    resetDiscount?.();
    // Restore items one by one
    held.items.forEach((item, idx) => {
      const qty = Number(item.quantity) || 1;
      setTimeout(() => {
        addToCart(item, item.selectedSize || null);
        if (qty > 1) {
          setTimeout(() => updateQuantity(item.id, qty, item.selectedSize || null), 20);
        }
      }, idx * 25);
    });
    if (held.discountType) {
      setDiscountType(held.discountType);
      if (held.customDiscountPercent) setCustomDiscountPercent(held.customDiscountPercent);
      if (held.customDiscountAmount) setCustomDiscountAmount(held.customDiscountAmount);
    }
    saveHeldOrders(heldOrders.filter((h) => h.id !== held.id));
    setShowHoldModal(false);
    showToast(`Recalled held order (${held.itemCount} items).`, 'ok');
    focusBarcode();
  };

  const handleDeleteHeldOrder = (id) => {
    saveHeldOrders(heldOrders.filter((h) => h.id !== id));
  };

  const handlePriceCheckSubmit = (e) => {
    e.preventDefault();
    const q = priceCheckInput.trim().toLowerCase();
    if (!q) return;
    const match =
      activeProducts.find(
        (p) =>
          (p.barcode && String(p.barcode).trim().toLowerCase() === q) ||
          (p.sku && String(p.sku).trim().toLowerCase() === q)
      ) ||
      activeProducts.find((p) => p.name && p.name.toLowerCase().includes(q));
    if (match) {
      setPriceCheckItem(match);
    } else {
      setPriceCheckItem({ notFound: true, query: priceCheckInput.trim() });
    }
    setPriceCheckInput('');
    setTimeout(() => priceCheckInputRef.current?.focus(), 30);
  };

  const handleReprint = () => {
    if (!onReprintLastReceipt) {
      showToast('Reprint is not configured.', 'warn');
      return;
    }
    const res = onReprintLastReceipt();
    if (res?.ok) {
      showToast(res.message || 'Reprinting last receipt...', 'ok');
    } else {
      showToast(res?.message || 'No recent receipt available to reprint.', 'warn');
    }
    focusBarcode();
  };

  const closeAllModals = () => {
    setShowSearchModal(false);
    setShowQtyModal(false);
    setShowDiscountModal(false);
    setShowHoldModal(false);
    setShowPriceCheckModal(false);
  };

  // Global keyboard shortcuts (Industry Standard F1-F10 + F12 alias)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'F1') {
        e.preventDefault();
        closeAllModals();
        setShowSearchModal(true);
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        closeAllModals();
        openEditQtyForSelected();
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (!showSearchModal && !showQtyModal && !showDiscountModal && !showHoldModal && !showPriceCheckModal) {
          handleVoidSelected();
        }
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        const next = !showDiscountModal;
        closeAllModals();
        setShowDiscountModal(next);
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        const next = !showHoldModal;
        closeAllModals();
        setShowHoldModal(next);
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        handleOpenDrawer();
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        const next = !showPriceCheckModal;
        closeAllModals();
        setPriceCheckItem(null);
        setPriceCheckInput('');
        setShowPriceCheckModal(next);
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        handleClearOrder();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        handleReprint();
        return;
      }
      if (e.key === 'F10' || e.key === 'F12') {
        e.preventDefault();
        closeAllModals();
        handleCharge();
        return;
      }
      if (e.key === 'Escape') {
        if (showSearchModal || showQtyModal || showDiscountModal || showHoldModal || showPriceCheckModal) {
          e.preventDefault();
          closeAllModals();
          focusBarcode();
        }
        return;
      }

      // Navigation inside main cart grid when no modal is open
      if (!showSearchModal && !showQtyModal && !showDiscountModal && !showHoldModal && !showPriceCheckModal) {
        if (e.key === 'ArrowDown' && cartItems.length > 0) {
          e.preventDefault();
          setSelectedIndex((prev) => Math.min(cartItems.length - 1, prev + 1));
        } else if (e.key === 'ArrowUp' && cartItems.length > 0) {
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(0, prev - 1));
        } else if ((e.key === '+' || e.key === '=') && document.activeElement !== barcodeRef.current && cartItems[selectedIndex]) {
          e.preventDefault();
          const item = cartItems[selectedIndex];
          updateQuantity(item.id, (item.quantity || 1) + 1, item.selectedSize);
        } else if (e.key === '-' && document.activeElement !== barcodeRef.current && cartItems[selectedIndex]) {
          e.preventDefault();
          const item = cartItems[selectedIndex];
          updateQuantity(item.id, (item.quantity || 1) - 1, item.selectedSize);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const totalUnits = cartItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

  const shortcuts = [
    { key: 'F1', label: 'Search', icon: Search, onClick: () => { closeAllModals(); setShowSearchModal(true); }, accent: 'bg-cyan-50 text-cyan-800 border-cyan-200 hover:bg-cyan-100' },
    { key: 'F2', label: 'Edit Qty', icon: Edit3, onClick: () => { closeAllModals(); openEditQtyForSelected(); }, accent: 'bg-white text-gray-800 border-gray-300 hover:bg-gray-100' },
    { key: 'F3', label: 'Void Line', icon: Trash2, onClick: handleVoidSelected, accent: 'bg-white text-red-700 border-red-200 hover:bg-red-50' },
    { key: 'F4', label: 'Discount', icon: Percent, onClick: () => { closeAllModals(); setShowDiscountModal(true); }, accent: 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50' },
    { key: 'F5', label: heldOrders.length > 0 ? `Hold (${heldOrders.length})` : 'Hold/Recall', icon: PauseCircle, onClick: () => { closeAllModals(); setShowHoldModal(true); }, accent: heldOrders.length > 0 ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200' : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-100' },
    { key: 'F6', label: 'Drawer', icon: Inbox, onClick: handleOpenDrawer, accent: 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50' },
    { key: 'F7', label: 'Price Check', icon: Tag, onClick: () => { closeAllModals(); setPriceCheckItem(null); setPriceCheckInput(''); setShowPriceCheckModal(true); }, accent: 'bg-white text-purple-800 border-purple-200 hover:bg-purple-50' },
    { key: 'F8', label: 'Clear All', icon: X, onClick: handleClearOrder, accent: 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100' },
    { key: 'F9', label: 'Reprint', icon: Printer, onClick: handleReprint, accent: 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100' },
    { key: 'F10', label: 'Pay / Charge', icon: CreditCard, onClick: handleCharge, accent: 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700' },
  ];

  return (
    <div className="h-full flex flex-col bg-gray-100 overflow-hidden select-none">
      {/* Top Scanner Bar */}
      <div className="bg-white border-b border-gray-200 px-3 py-2.5 flex flex-wrap items-center gap-2 shadow-sm">
        <form onSubmit={handleScanSubmit} className="flex-1 min-w-[260px] flex items-center gap-2">
          <div className="relative flex-1">
            <Barcode className="w-5 h-5 text-cyan-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={barcodeRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan barcode, type SKU/name, or qty*code (e.g. 5*4800123) + Enter..."
              autoComplete="off"
              className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border-2 border-cyan-500 rounded-xl text-sm md:text-base font-mono font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-200"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-sm rounded-xl transition-colors"
          >
            Enter
          </button>
          <button
            type="button"
            onClick={startCameraScanner}
            className="p-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-300 rounded-xl transition-colors"
            title="Scan with Camera"
          >
            <Camera className="w-5 h-5" />
          </button>
        </form>

        {/* Right Controls: Shift + Mode Toggle */}
        <div className="flex items-center gap-2">
          {!currentShift && onStartShift && (
            <button
              type="button"
              onClick={onStartShift}
              className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition-colors"
            >
              Start Shift
            </button>
          )}
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
              isOnline
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-red-500'}`} />
            {isOnline ? 'ONLINE' : 'OFFLINE'}
          </span>
          <button
            type="button"
            onClick={onSwitchToStandard}
            className="px-3 py-2 bg-gray-800 hover:bg-gray-900 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors"
            title="Switch back to Standard Visual Grid UI"
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Standard UI</span>
          </button>
        </div>
      </div>

      {/* Live Feedback Toast */}
      {toast && (
        <div
          className={`px-4 py-1.5 text-xs font-bold flex items-center gap-2 border-b ${
            toast.type === 'err'
              ? 'bg-red-600 text-white border-red-700'
              : toast.type === 'warn'
              ? 'bg-amber-100 text-amber-900 border-amber-200'
              : 'bg-emerald-600 text-white border-emerald-700'
          }`}
        >
          {toast.type === 'err' || toast.type === 'warn' ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <CheckCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Center Split: Scanned Cart Grid-List (Left) + Supermarket Total Panel (Right) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Scanned Items Grid-List (No Pictures) */}
        <div className="flex-1 min-w-0 min-h-0 bg-white border-r border-gray-200 flex flex-col overflow-hidden">
          <div className="px-4 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between text-xs text-gray-500 font-semibold">
            <span>SCANNED ITEMS GRID ({cartItems.length} lines · {totalUnits} units)</span>
            <span className="hidden sm:inline text-[11px]">Use ↑/↓ to select · F2 Edit Qty · F3 Void · F1 Search</span>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full text-sm font-data-table border-collapse">
              <thead className="bg-gray-100 border-b border-gray-200 sticky top-0 z-10 text-[11px] font-bold uppercase text-gray-600">
                <tr>
                  <th className="px-3 py-2.5 text-center w-10">#</th>
                  <th className="px-3 py-2.5 text-left w-36">Barcode / SKU</th>
                  <th className="px-3 py-2.5 text-left">Item Description</th>
                  <th className="px-3 py-2.5 text-right w-28">Unit Price</th>
                  <th className="px-3 py-2.5 text-center w-32">Qty</th>
                  <th className="px-3 py-2.5 text-right w-32">Subtotal</th>
                  <th className="px-2 py-2.5 text-center w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {cartItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-20 text-center text-gray-400">
                      <Barcode className="w-12 h-12 mx-auto mb-3 opacity-30" />
                      <p className="text-base font-bold text-gray-500">Ready to Scan</p>
                      <p className="text-xs mt-1">
                        Scan a barcode, type a SKU/name above, or press <kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-300 rounded font-mono text-gray-700">F1</kbd> to search products
                      </p>
                    </td>
                  </tr>
                ) : (
                  cartItems.map((item, idx) => {
                    const isSelected = idx === selectedIndex;
                    const unitPrice = Number(item.price || 0);
                    const qty = Number(item.quantity || 1);
                    const lineTotal = unitPrice * qty;
                    return (
                      <tr
                        key={`${item.id}-${item.selectedSize || 'base'}-${idx}`}
                        onClick={() => setSelectedIndex(idx)}
                        onDoubleClick={() => {
                          setSelectedIndex(idx);
                          setQtyValue(String(qty));
                          setShowQtyModal(true);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-cyan-50 ring-1 ring-inset ring-cyan-400'
                            : idx % 2 === 1
                            ? 'bg-gray-50/40 hover:bg-gray-50'
                            : 'bg-white hover:bg-gray-50'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center text-xs font-mono text-gray-400 font-bold">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-gray-600">
                          {item.barcode || item.sku || '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-gray-900">
                            {item.name}
                            {item.selectedSize && (
                              <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-cyan-100 text-cyan-800 rounded">
                                {item.selectedSize}
                              </span>
                            )}
                          </div>
                          {item.category && (
                            <span className="text-[11px] text-gray-400">{item.category}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-gray-700">
                          {formatMoney(unitPrice)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateQuantity(item.id, qty - 1, item.selectedSize);
                              }}
                              className="w-7 h-7 rounded-lg bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedIndex(idx);
                                setQtyValue(String(qty));
                                setShowQtyModal(true);
                              }}
                              className="min-w-[40px] px-2 py-1 rounded-lg bg-white border border-gray-300 font-mono font-bold text-center text-gray-900 hover:border-cyan-500"
                              title="Click or press F2 to edit quantity"
                            >
                              {qty}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateQuantity(item.id, qty + 1, item.selectedSize);
                              }}
                              className="w-7 h-7 rounded-lg bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-gray-900">
                          {formatMoney(lineTotal)}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFromCart(item.id, item.selectedSize);
                            }}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                            title="Remove item (F3)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Supermarket Total & Checkout Display */}
        <div className="w-full lg:w-80 xl:w-96 bg-gray-50 flex flex-col justify-between p-4 gap-4 shrink-0 border-t lg:border-t-0">
          {/* Big High-Contrast Total Readout */}
          <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-md">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <span>Amount Due</span>
              <span>{totalUnits} {totalUnits === 1 ? 'Unit' : 'Units'}</span>
            </div>
            <div className="text-4xl xl:text-5xl font-black font-mono tracking-tight text-emerald-400 mt-2 text-right">
              {formatMoney(total)}
            </div>
          </div>

          {/* Breakdown Card */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2.5 text-sm flex-1">
            <div className="flex justify-between text-gray-600">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-gray-900">{formatMoney(subtotal)}</span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span className="flex items-center gap-1.5">
                Discount
                {discountType && (
                  <span className="px-1.5 py-0.5 text-[10px] uppercase font-bold bg-amber-100 text-amber-800 rounded">
                    {discountType}
                  </span>
                )}
              </span>
              <span className="font-mono font-semibold text-amber-700">
                {discountAmount > 0 ? `-${formatMoney(discountAmount)}` : formatMoney(0)}
              </span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>Tax ({taxRate || 0}%)</span>
              <span className="font-mono font-semibold text-gray-900">{formatMoney(tax)}</span>
            </div>
            <div className="border-t border-gray-200 pt-2.5 flex justify-between text-base font-black text-gray-900">
              <span>TOTAL</span>
              <span className="font-mono">{formatMoney(total)}</span>
            </div>

            {cartItems[selectedIndex] && (
              <div className="mt-4 pt-3 border-t border-dashed border-gray-200 text-xs text-gray-500">
                <p className="font-bold uppercase text-[10px] text-gray-400 mb-1">Selected Line</p>
                <p className="font-bold text-gray-800 truncate">{cartItems[selectedIndex].name}</p>
                <p className="font-mono text-gray-600 mt-0.5">
                  {cartItems[selectedIndex].quantity} × {formatMoney(cartItems[selectedIndex].price)}
                </p>
              </div>
            )}
          </div>

          {/* Primary Pay Button */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleCharge}
              disabled={cartItems.length === 0}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-lg rounded-2xl shadow-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <CreditCard className="w-5 h-5" />
              <span>CHARGE {formatMoney(total)}</span>
              <kbd className="ml-1 px-1.5 py-0.5 text-[11px] bg-emerald-700 rounded font-mono">F10</kbd>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Function Key Shortcut Bar (F1-F10) */}
      <div className="bg-gray-200 border-t border-gray-300 px-2 py-2 grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5 shrink-0">
        {shortcuts.map((sc) => {
          const Icon = sc.icon;
          return (
            <button
              key={sc.key}
              type="button"
              onClick={sc.onClick}
              className={`px-2 py-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-colors shadow-sm ${sc.accent}`}
            >
              <kbd className="px-1 py-0.5 rounded bg-black/10 font-mono text-[10px] font-black shrink-0">
                {sc.key}
              </kbd>
              <Icon className="w-3.5 h-3.5 shrink-0 hidden xl:inline" />
              <span className="truncate">{sc.label}</span>
            </button>
          );
        })}
      </div>

      {/* F1: Text-Only Product Search Grid Modal */}
      {showSearchModal && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-3xl max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-600 text-white rounded text-xs font-mono font-bold">F1</kbd>
                <h3 className="text-base font-bold text-gray-900">Product Lookup (Grid List)</h3>
              </div>
              <button
                type="button"
                onClick={() => { setShowSearchModal(false); focusBarcode(); }}
                className="p-1 text-gray-400 hover:text-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-gray-200">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchCursor(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSearchCursor((c) => Math.min(searchResults.length - 1, c + 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSearchCursor((c) => Math.max(0, c - 1));
                    } else if (e.key === 'Enter' && searchResults[searchCursor]) {
                      e.preventDefault();
                      addItemWithQty(searchResults[searchCursor], 1);
                      setShowSearchModal(false);
                      setSearchQuery('');
                      focusBarcode();
                    }
                  }}
                  placeholder="Type product name, barcode, SKU, or category... (↑/↓ + Enter to add)"
                  className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:bg-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-xs md:text-sm font-data-table border-collapse">
                <thead className="bg-gray-100 border-b border-gray-200 sticky top-0 text-[11px] uppercase text-gray-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Barcode / SKU</th>
                    <th className="px-3 py-2 text-left">Product Name</th>
                    <th className="px-3 py-2 text-left">Category</th>
                    <th className="px-3 py-2 text-right">Stock</th>
                    <th className="px-3 py-2 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {searchResults.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-gray-400">
                        No matching products found.
                      </td>
                    </tr>
                  ) : (
                    searchResults.map((p, i) => {
                      const active = i === searchCursor;
                      const stockNum = Number(p.stock_quantity ?? 0);
                      const isLow = (p.ingredient_count || 0) === 0 && stockNum <= Number(p.low_stock_threshold ?? 10);
                      return (
                        <tr
                          key={p.id}
                          onMouseEnter={() => setSearchCursor(i)}
                          onClick={() => {
                            addItemWithQty(p, 1);
                            setShowSearchModal(false);
                            setSearchQuery('');
                            focusBarcode();
                          }}
                          className={`cursor-pointer ${active ? 'bg-cyan-50 text-cyan-950' : 'hover:bg-gray-50'}`}
                        >
                          <td className="px-3 py-2 font-mono text-xs text-gray-500">{p.barcode || p.sku || '—'}</td>
                          <td className="px-3 py-2 font-bold text-gray-900">{p.name}</td>
                          <td className="px-3 py-2 text-gray-500">{p.category || '—'}</td>
                          <td className={`px-3 py-2 text-right font-mono font-semibold ${isLow ? 'text-red-600' : 'text-gray-700'}`}>
                            {(p.ingredient_count || 0) > 0 ? 'Recipe' : stockNum}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-gray-900">
                            {Array.isArray(p.sizes) && p.sizes.length > 0
                              ? `${formatMoney(Math.min(...p.sizes.map((s) => Number(s.price) || 0)))}+`
                              : formatMoney(p.price)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-200 flex justify-between items-center text-xs text-gray-500">
              <span>Showing {searchResults.length} item(s)</span>
              <span>Press <kbd className="px-1.5 py-0.5 bg-white border border-gray-300 rounded font-mono">Enter</kbd> to add · <kbd className="px-1.5 py-0.5 bg-white border border-gray-300 rounded font-mono">Esc</kbd> to close</span>
            </div>
          </div>
        </div>
      )}

      {/* F2: Quick Edit Quantity Modal */}
      {showQtyModal && cartItems[selectedIndex] && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={confirmEditQty} className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-cyan-600 text-white rounded text-xs font-mono font-bold">F2</kbd>
                <h3 className="text-base font-bold text-gray-900">Edit Quantity</h3>
              </div>
              <button type="button" onClick={() => setShowQtyModal(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm font-semibold text-gray-700 truncate">{cartItems[selectedIndex].name}</p>
            <input
              ref={qtyInputRef}
              type="number"
              min="0"
              step="1"
              value={qtyValue}
              onChange={(e) => setQtyValue(e.target.value)}
              className="w-full px-4 py-3 text-center text-2xl font-mono font-black border-2 border-cyan-500 rounded-xl focus:outline-none"
            />
            <p className="text-[11px] text-gray-400 text-center">Enter 0 to remove the item from the order</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowQtyModal(false)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-sm rounded-xl"
              >
                Cancel (Esc)
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-sm rounded-xl"
              >
                Apply (Enter)
              </button>
            </div>
          </form>
        </div>
      )}

      {/* F4: Quick Discount Modal */}
      {showDiscountModal && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-amber-500 text-white rounded text-xs font-mono font-bold">F4</kbd>
                <h3 className="text-base font-bold text-gray-900">Apply Discount</h3>
              </div>
              <button type="button" onClick={() => setShowDiscountModal(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: null, label: 'No Discount' },
                { id: 'senior', label: 'Senior Citizen (20%)' },
                { id: 'pwd', label: 'PWD (20%)' },
                { id: 'custom', label: 'Custom Discount' },
              ].map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  onClick={() => {
                    if (opt.id === null) {
                      resetDiscount?.();
                    } else {
                      setDiscountType(opt.id);
                    }
                  }}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                    discountType === opt.id
                      ? 'bg-cyan-600 text-white border-cyan-600'
                      : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-cyan-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {discountType === 'custom' && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Percent (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={customDiscountPercent}
                    onChange={(e) => {
                      setCustomDiscountPercent(e.target.value);
                      if (e.target.value) setCustomDiscountAmount('');
                    }}
                    placeholder="e.g. 10"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Fixed Amount</label>
                  <input
                    type="number"
                    min="0"
                    value={customDiscountAmount}
                    onChange={(e) => {
                      setCustomDiscountAmount(e.target.value);
                      if (e.target.value) setCustomDiscountPercent('');
                    }}
                    placeholder="e.g. 50"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-mono"
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowDiscountModal(false);
                focusBarcode();
              }}
              className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-sm rounded-xl"
            >
              Done (Esc)
            </button>
          </div>
        </div>
      )}

      {/* F5: Hold / Recall Order Modal */}
      {showHoldModal && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-amber-500 text-white rounded text-xs font-mono font-bold">F5</kbd>
                <h3 className="text-base font-bold text-gray-900">Hold / Recall Order</h3>
              </div>
              <button type="button" onClick={() => setShowHoldModal(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-auto">
              <button
                type="button"
                onClick={handleHoldCurrentOrder}
                disabled={cartItems.length === 0}
                className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <PauseCircle className="w-4 h-4" />
                Hold Current Order ({cartItems.length} lines · {formatMoney(total)})
              </button>

              <div>
                <p className="text-xs font-bold uppercase text-gray-500 mb-2">
                  Parked Orders ({heldOrders.length})
                </p>
                {heldOrders.length === 0 ? (
                  <div className="py-8 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-xl">
                    No held orders right now.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {heldOrders.map((h) => (
                      <div key={h.id} className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900">
                            {h.itemCount} item(s) · <span className="font-mono text-cyan-700">{formatMoney(h.total)}</span>
                          </p>
                          <p className="text-[11px] text-gray-500 truncate">
                            Held at {h.heldAt} — {h.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRecallOrder(h)}
                            className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold rounded-lg"
                          >
                            Recall
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteHeldOrder(h.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                            title="Discard held order"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* F7: Price Check Modal */}
      {showPriceCheckModal && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <kbd className="px-2 py-0.5 bg-purple-600 text-white rounded text-xs font-mono font-bold">F7</kbd>
                <h3 className="text-base font-bold text-gray-900">Price Check</h3>
              </div>
              <button type="button" onClick={() => setShowPriceCheckModal(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePriceCheckSubmit} className="flex gap-2">
              <input
                ref={priceCheckInputRef}
                type="text"
                value={priceCheckInput}
                onChange={(e) => setPriceCheckInput(e.target.value)}
                placeholder="Scan barcode or type item name + Enter..."
                className="flex-1 px-3.5 py-2.5 bg-gray-50 border-2 border-purple-400 rounded-xl text-sm font-mono focus:bg-white focus:outline-none"
              />
              <button type="submit" className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl">
                Check
              </button>
            </form>

            {priceCheckItem ? (
              priceCheckItem.notFound ? (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-center text-sm font-semibold text-red-700">
                  Item not found: "{priceCheckItem.query}"
                </div>
              ) : (
                <div className="p-5 bg-slate-900 text-white rounded-2xl space-y-2">
                  <p className="text-xs text-slate-400 font-mono">{priceCheckItem.barcode || priceCheckItem.sku || 'No barcode'} · {priceCheckItem.category || 'General'}</p>
                  <p className="text-lg font-bold">{priceCheckItem.name}</p>
                  {Array.isArray(priceCheckItem.sizes) && priceCheckItem.sizes.length > 0 ? (
                    <div className="space-y-1 pt-1">
                      {priceCheckItem.sizes.map((s) => (
                        <div key={s.name || s.size_name} className="flex justify-between text-sm">
                          <span className="text-slate-300">{s.name || s.size_name}</span>
                          <span className="font-mono font-bold text-emerald-400">{formatMoney(s.price)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-3xl font-black font-mono text-emerald-400">{formatMoney(priceCheckItem.price)}</p>
                  )}
                  <p className="text-xs text-slate-400 pt-1">
                    Stock: <span className="font-bold text-white">{(priceCheckItem.ingredient_count || 0) > 0 ? 'Composite / Recipe' : Number(priceCheckItem.stock_quantity ?? 0)}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      addItemWithQty(priceCheckItem, 1);
                      setShowPriceCheckModal(false);
                      focusBarcode();
                    }}
                    className="mt-2 w-full py-2 bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold rounded-xl"
                  >
                    + Add to Current Order
                  </button>
                </div>
              )
            ) : (
              <p className="text-xs text-gray-400 text-center py-4">
                Scan an item to check its price and stock without adding it to the cart.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


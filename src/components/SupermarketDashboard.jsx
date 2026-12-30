import React, { useState, useMemo } from 'react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import { LayoutGrid, Package, TrendingUp, AlertTriangle, RefreshCw } from 'lucide-react';

export default function SupermarketDashboard({
  loading,
  refreshing = false,
  lastUpdated = null,
  onRefresh,
  timeframe,
  setTimeframe,
  pendingOrderCount = 0,
  metrics,
  formatCurrency,
  currency = 'PHP',
  inventoryLoading,
  inventorySummary,
  inventoryAlertTab,
  setInventoryAlertTab,
  salesData,
  revenueByCategory,
  profitData,
  peakTimeData,
  topProducts = [],
  lowProducts = [],
  setCurrentPage,
  onSwitchToStandard,
}) {
  const symbol = currency === 'PHP' ? '₱' : '$';
  const [hoveredCatIdx, setHoveredCatIdx] = useState(null);

  const modernCategoryChart = useMemo(() => {
    const labels = revenueByCategory?.labels || [];
    const values = revenueByCategory?.datasets?.[0]?.data || [];
    const pairs = labels
      .map((label, i) => ({ label: String(label || 'Uncategorized'), value: Number(values[i]) || 0 }))
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value);

    const totalRev = pairs.reduce((s, p) => s + p.value, 0);
    if (pairs.length === 0 || totalRev <= 0) return null;

    const MAX_SLICES = 5;
    const top = pairs.slice(0, MAX_SLICES);
    const rest = pairs.slice(MAX_SLICES);
    if (rest.length > 0) {
      const othersVal = rest.reduce((s, p) => s + p.value, 0);
      top.push({ label: `Others (${rest.length})`, value: othersVal });
    }

    const palette = ['#06B6D4', '#6366F1', '#10B981', '#F59E0B', '#F43F5E', '#64748B'];
    const items = top.map((item, idx) => ({
      ...item,
      color: palette[idx % palette.length],
      pct: totalRev > 0 ? (item.value / totalRev) * 100 : 0,
    }));

    return {
      totalRev,
      totalCategories: pairs.length,
      items,
      chartData: {
        labels: items.map((i) => i.label),
        datasets: [
          {
            data: items.map((i) => i.value),
            backgroundColor: items.map((i) => i.color),
            borderColor: '#131C2B',
            borderWidth: 3,
            borderRadius: 6,
            hoverOffset: 6,
          },
        ],
      },
    };
  }, [revenueByCategory]);

  const darkAxisOptions = {
    grid: { color: 'rgba(148, 163, 184, 0.12)' },
    ticks: { color: '#94A3B8', font: { size: 11 } },
  };

  const inventoryCharts = useMemo(() => {
    if (!inventorySummary) return null;
    const outCount = inventorySummary.outOfStock?.length || 0;
    const criticalAboveZero = (inventorySummary.critical || []).filter(
      (i) => Number(i.current_stock || 0) > 0
    ).length;
    const nearingCount = inventorySummary.nearing?.length || 0;
    const healthyCount = inventorySummary.healthyCount || 0;

    const healthBarData = {
      labels: ['Out of Stock', 'Low / Critical', 'Nearing Reorder', 'Healthy Stock'],
      datasets: [
        {
          label: 'Items',
          data: [outCount, criticalAboveZero, nearingCount, healthyCount],
          backgroundColor: ['#F43F5E', '#EF4444', '#F59E0B', '#10B981'],
          borderRadius: 6,
          barThickness: 18,
        },
      ],
    };

    const catMap = {};
    (inventorySummary.critical || []).forEach((item) => {
      const cat =
        item.itemType === 'Product'
          ? String(item.unit || 'Uncategorized').trim() || 'Uncategorized'
          : 'Ingredients';
      if (!catMap[cat]) catMap[cat] = { out: 0, low: 0 };
      if (Number(item.current_stock || 0) <= 0) {
        catMap[cat].out += 1;
      } else {
        catMap[cat].low += 1;
      }
    });

    const topCats = Object.entries(catMap)
      .map(([name, counts]) => ({ name, ...counts, total: counts.out + counts.low }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);

    const categoryBarData =
      topCats.length > 0
        ? {
            labels: topCats.map((c) => (c.name.length > 16 ? `${c.name.slice(0, 15)}…` : c.name)),
            datasets: [
              {
                label: 'Out of Stock',
                data: topCats.map((c) => c.out),
                backgroundColor: '#F43F5E',
                borderRadius: 4,
                barThickness: 14,
              },
              {
                label: 'Low / Critical',
                data: topCats.map((c) => c.low),
                backgroundColor: '#F59E0B',
                borderRadius: 4,
                barThickness: 14,
              },
            ],
          }
        : null;

    return { healthBarData, categoryBarData };
  }, [inventorySummary]);

  if (loading) {
    return (
      <div className="bg-[#0B1220] min-h-screen flex flex-col items-center justify-center space-y-4 text-slate-300">
        <div className="w-14 h-14 border-4 border-cyan-900 border-t-cyan-400 rounded-full animate-spin" />
        <p className="text-sm font-bold tracking-wider uppercase text-cyan-400 animate-pulse">
          Loading Business Dashboard...
        </p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden bg-gradient-to-br from-[#070B14] via-[#0B1426] to-[#081120] text-slate-100 min-h-screen px-3 sm:px-4 pt-3 pb-8 font-sans antialiased">
      {/* Subtle Ambient Glows for Glassmorphism */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-cyan-500/10 blur-3xl" />
      <div className="pointer-events-none absolute top-1/3 -right-24 w-96 h-96 rounded-full bg-indigo-500/10 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 left-1/3 w-80 h-80 rounded-full bg-cyan-400/5 blur-3xl" />

      <div className="relative z-10 w-full max-w-[1600px] mx-auto space-y-3">
        {/* Top Glass Header Bar */}
        <div className="bg-white/[0.05] backdrop-blur-xl border border-white/10 rounded-xl px-4 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 shadow-[0_8px_32px_rgba(0,0,0,0.35)]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg md:text-xl font-bold tracking-tight text-white">
                📊 Business Dashboard
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-cyan-950/70 border border-cyan-500/40 text-[10px] font-bold text-cyan-300 uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                Supermarket Dark
              </span>
              {pendingOrderCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  {pendingOrderCount} Unsynced
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Real-time sales metrics, inventory health & business intelligence
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe Pills */}
            <div className="flex bg-[#0B1220] p-0.5 rounded-lg border border-slate-800">
              {['today', 'week', 'month', 'year'].map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide transition-colors ${
                    timeframe === tf
                      ? 'bg-cyan-600 text-white shadow'
                      : 'text-slate-400 hover:text-cyan-300'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Manual Refresh Button */}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="px-2.5 py-1.5 bg-[#162032] hover:bg-[#1F2D45] text-slate-100 border border-slate-600 hover:border-cyan-400 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-60"
                title={lastUpdated ? `Last updated ${lastUpdated.toLocaleTimeString()}` : 'Refresh dashboard data'}
              >
                <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}

            {/* Toggle back to Standard Light UI */}
            <button
              type="button"
              onClick={onSwitchToStandard}
              className="px-2.5 py-1.5 bg-[#162032] hover:bg-[#1F2D45] text-slate-100 border border-slate-600 hover:border-cyan-400 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
              title="Switch to Standard Light Business Dashboard UI"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
              <span>Standard UI</span>
            </button>
          </div>
        </div>

        {/* 4 Sales KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-cyan-500/[0.08] backdrop-blur-xl border border-cyan-400/30 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-3.5 py-1.5 bg-gradient-to-r from-cyan-600/90 to-cyan-500/80 backdrop-blur-md text-white text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
              <span>Total Sales</span>
              <span>💰</span>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-2xl font-bold font-mono tabular-nums text-cyan-300 leading-tight">
                {formatCurrency(metrics?.totalRevenue || 0)}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase font-semibold">Period Total</p>
            </div>
          </div>

          <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-3.5 py-1.5 bg-white/[0.05] border-b border-white/10 text-cyan-300 text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
              <span>Transactions</span>
              <span>📦</span>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-2xl font-bold font-mono tabular-nums text-white leading-tight">
                {Number(metrics?.totalOrders || 0).toLocaleString()}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase font-semibold">Total Orders</p>
            </div>
          </div>

          <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-3.5 py-1.5 bg-white/[0.05] border-b border-white/10 text-cyan-300 text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
              <span>Avg Order Value</span>
              <span>💵</span>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-2xl font-bold font-mono tabular-nums text-white leading-tight">
                {formatCurrency(metrics?.avgOrderValue || 0)}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase font-semibold">Per Transaction</p>
            </div>
          </div>

          <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-3.5 py-1.5 bg-white/[0.05] border-b border-white/10 text-cyan-300 text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
              <span>Avg Items / Order</span>
              <span>🛒</span>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-2xl font-bold font-mono tabular-nums text-white leading-tight">
                {metrics?.avgOrderSize || 0}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 uppercase font-semibold">Items per Sale</p>
            </div>
          </div>
        </div>

        {/* Charts Row 1: Sales Trend + Revenue by Category */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="lg:col-span-2 bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-4 py-2 bg-white/[0.05] border-b border-white/10 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                <TrendingUp className="w-4 h-4" />
                Sales Trend ({currency})
              </span>
              <span className="text-[11px] text-slate-400">Daily revenue over period</span>
            </div>
            <div className="p-3.5">
              {salesData && (
                <Line
                  data={salesData}
                  options={{
                    responsive: true,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                      legend: { labels: { color: '#CBD5E1', usePointStyle: true, font: { size: 12, weight: 'bold' } } },
                      tooltip: {
                        backgroundColor: '#0B1220',
                        borderColor: '#06B6D4',
                        borderWidth: 1,
                        callbacks: { label: (ctx) => `Revenue: ${symbol}${ctx.parsed.y.toLocaleString()}` },
                      },
                    },
                    scales: {
                      y: { ...darkAxisOptions, beginAtZero: true, ticks: { color: '#94A3B8', callback: (v) => symbol + v.toLocaleString() } },
                      x: { grid: { display: false }, ticks: { color: '#94A3B8' } },
                    },
                  }}
                />
              )}
            </div>
          </div>

          <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)] flex flex-col">
            <div className="px-4 py-2 bg-white/[0.05] border-b border-white/10 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                🎯 Revenue by Category
              </span>
              {modernCategoryChart && (
                <span className="text-[11px] text-slate-400 font-semibold">
                  Top {Math.min(5, modernCategoryChart.totalCategories)} of {modernCategoryChart.totalCategories}
                </span>
              )}
            </div>
            <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
              {!modernCategoryChart ? (
                <div className="py-12 text-center text-xs text-slate-500">No category revenue for this period.</div>
              ) : (
                <>
                  {/* Thin Modern Ring with Center KPI */}
                  <div className="relative h-48 w-48 mx-auto">
                    <Doughnut
                      data={modernCategoryChart.chartData}
                      options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '74%',
                        onHover: (_event, elements) => {
                          setHoveredCatIdx(elements && elements.length > 0 ? elements[0].index : null);
                        },
                        plugins: {
                          legend: { display: false },
                          tooltip: {
                            backgroundColor: '#0B1220',
                            borderColor: '#06B6D4',
                            borderWidth: 1,
                            padding: 10,
                            callbacks: {
                              label: (ctx) => {
                                const val = Number(ctx.parsed) || 0;
                                const pct = ((val / modernCategoryChart.totalRev) * 100).toFixed(1);
                                return ` ${symbol}${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${pct}%)`;
                              },
                            },
                          },
                        },
                      }}
                    />
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                      {hoveredCatIdx !== null && modernCategoryChart.items[hoveredCatIdx] ? (
                        <>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 truncate max-w-[115px]">
                            {modernCategoryChart.items[hoveredCatIdx].label}
                          </span>
                          <span className="text-lg font-black font-mono text-white leading-tight mt-0.5">
                            {formatCurrency(modernCategoryChart.items[hoveredCatIdx].value)}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-slate-400">
                            {modernCategoryChart.items[hoveredCatIdx].pct.toFixed(1)}%
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Total Sales
                          </span>
                          <span className="text-lg font-black font-mono text-white leading-tight mt-0.5">
                            {formatCurrency(modernCategoryChart.totalRev)}
                          </span>
                          <span className="text-[10px] text-cyan-400 font-semibold mt-0.5">
                            {modernCategoryChart.totalCategories} categories
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Modern Ranked Breakdown Bars */}
                  <div className="space-y-2">
                    {modernCategoryChart.items.map((item, idx) => {
                      const isActive = hoveredCatIdx === idx;
                      return (
                        <div
                          key={item.label}
                          onMouseEnter={() => setHoveredCatIdx(idx)}
                          onMouseLeave={() => setHoveredCatIdx(null)}
                          className={`px-2.5 py-1.5 rounded-lg transition-colors cursor-default ${
                            isActive ? 'bg-[#1B2840]' : 'hover:bg-[#162032]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs gap-2 mb-1">
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="font-semibold text-slate-200 truncate">{item.label}</span>
                            </span>
                            <span className="flex items-center gap-2 shrink-0 font-mono">
                              <span className="font-bold text-white">{formatCurrency(item.value)}</span>
                              <span className="text-[11px] text-slate-400 w-10 text-right">
                                {item.pct.toFixed(1)}%
                              </span>
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-[#0B1220] rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.max(2, item.pct)}%`,
                                backgroundColor: item.color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Charts Row 2: Profit Analysis + Order Peak Times */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-4 py-2 bg-white/[0.05] border-b border-white/10">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                📑 Profit & Margin Analysis ({currency})
              </span>
            </div>
            <div className="p-3.5 h-64">
              {profitData && (
                <Line
                  data={profitData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                      legend: { labels: { color: '#CBD5E1', usePointStyle: true } },
                      tooltip: {
                        backgroundColor: '#0B1220',
                        borderColor: '#06B6D4',
                        borderWidth: 1,
                        callbacks: { label: (ctx) => `${ctx.dataset.label}: ${symbol}${ctx.parsed.y.toLocaleString()}` },
                      },
                    },
                    scales: {
                      y: { ...darkAxisOptions, beginAtZero: true, ticks: { color: '#94A3B8', callback: (v) => symbol + v.toLocaleString() } },
                      x: { grid: { display: false }, ticks: { color: '#94A3B8' } },
                    },
                  }}
                />
              )}
            </div>
          </div>

          <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
            <div className="px-4 py-2 bg-white/[0.05] border-b border-white/10">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                🔥 Order Peak Times (24h)
              </span>
            </div>
            <div className="p-3.5 h-64">
              {peakTimeData && (
                <Bar
                  data={peakTimeData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: { display: false },
                      tooltip: {
                        backgroundColor: '#0B1220',
                        borderColor: '#06B6D4',
                        borderWidth: 1,
                        callbacks: { label: (ctx) => `Orders: ${ctx.parsed.y}` },
                      },
                    },
                    scales: {
                      y: { ...darkAxisOptions, beginAtZero: true, ticks: { color: '#94A3B8', precision: 0 } },
                      x: { grid: { display: false }, ticks: { color: '#94A3B8', font: { size: 10 } } },
                    },
                  }}
                />
              )}
            </div>
          </div>
        </div>

        {/* Top Sellers & Slow Movers */}
        {(topProducts.length > 0 || lowProducts.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
              <div className="px-4 py-2 bg-white/[0.05] border-b border-white/10 text-xs font-bold uppercase tracking-wider text-cyan-300">
                🏆 Top Selling Products
              </div>
              <div className="divide-y divide-white/10">
                {topProducts.map((p, i) => (
                  <div key={`${p.name}-${i}`} className="px-4 py-2 flex items-center justify-between text-xs hover:bg-white/[0.05]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 h-5 rounded bg-cyan-600/25 border border-cyan-500/40 text-cyan-300 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <span className="font-semibold text-white truncate">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-slate-400">{Number(p.quantity || 0)} sold</span>
                      <span className="font-bold text-cyan-300">{formatCurrency(p.revenue || 0)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white/[0.045] backdrop-blur-xl border border-white/10 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
              <div className="px-4 py-2 bg-white/[0.05] border-b border-white/10 text-xs font-bold uppercase tracking-wider text-amber-300">
                📉 Slowest Moving Products
              </div>
              <div className="divide-y divide-white/10">
                {lowProducts.map((p, i) => (
                  <div key={`${p.name}-${i}`} className="px-4 py-2 flex items-center justify-between text-xs hover:bg-white/[0.05]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 h-5 rounded bg-white/10 text-slate-300 font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <span className="font-semibold text-slate-200 truncate">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-slate-400">{Number(p.quantity || 0)} sold</span>
                      <span className="font-bold text-amber-300">{formatCurrency(p.revenue || 0)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Live Inventory Status & Low Stock Monitor (Glass Card) */}
        <div className="bg-white/[0.045] backdrop-blur-xl border border-cyan-400/30 rounded-xl overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.35)]">
          <div className="px-4 py-2 bg-gradient-to-r from-cyan-600/90 to-cyan-500/80 backdrop-blur-md text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4" />
              <span className="text-xs font-bold uppercase tracking-wider">
                Inventory Status — Live Stock Health
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage('inventory-reorder')}
                className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white rounded-md text-[11px] font-semibold transition-colors"
              >
                Restock List
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage('reports-inventory')}
                className="px-2.5 py-1 bg-[#0B1220]/70 hover:bg-[#0B1220] text-cyan-200 border border-cyan-300/40 rounded-md text-[11px] font-semibold transition-colors"
              >
                Stock Status Report
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage('products')}
                className="px-2.5 py-1 bg-[#0B1220]/70 hover:bg-[#0B1220] text-white border border-white/25 rounded-md text-[11px] font-semibold transition-colors"
              >
                Manage Products
              </button>
            </div>
          </div>

          <div className="p-3.5">
            {inventoryLoading ? (
              <div className="py-5 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
                Loading inventory status...
              </div>
            ) : !inventorySummary ? (
              <div className="py-5 text-center text-xs text-slate-400">
                Unable to load inventory status.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-3">
                  <button
                    type="button"
                    onClick={() => setInventoryAlertTab('critical')}
                    className={`text-left rounded-lg px-3.5 py-2.5 border transition-colors ${
                      inventoryAlertTab === 'critical'
                        ? 'bg-red-950/50 border-red-400'
                        : 'bg-[#162032] border-slate-700 hover:border-red-400/70'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] font-bold uppercase text-red-400">Low / Critical</span>
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                    </div>
                    <p className="text-xl font-bold font-mono tabular-nums text-red-400 leading-tight">
                      {inventorySummary.critical.length.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {inventorySummary.criticalProducts} products · {inventorySummary.criticalIngredients} ingredients
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInventoryAlertTab('nearing')}
                    className={`text-left rounded-lg px-3.5 py-2.5 border transition-colors ${
                      inventoryAlertTab === 'nearing'
                        ? 'bg-amber-950/50 border-amber-400'
                        : 'bg-[#162032] border-slate-700 hover:border-amber-400/70'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] font-bold uppercase text-amber-300">Nearing Reorder</span>
                      <span className="text-xs">⏳</span>
                    </div>
                    <p className="text-xl font-bold font-mono tabular-nums text-amber-300 leading-tight">
                      {inventorySummary.nearing.length.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Within 1.5× reorder level</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInventoryAlertTab('out')}
                    className={`text-left rounded-lg px-3.5 py-2.5 border transition-colors ${
                      inventoryAlertTab === 'out'
                        ? 'bg-rose-950/50 border-rose-400'
                        : 'bg-[#162032] border-slate-700 hover:border-rose-400/70'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] font-bold uppercase text-rose-400">Out of Stock</span>
                      <span className="text-xs">⛔</span>
                    </div>
                    <p className="text-xl font-bold font-mono tabular-nums text-rose-400 leading-tight">
                      {inventorySummary.outOfStock.length.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">At or below 0 stock</p>
                  </button>

                  <div className="bg-[#162032] rounded-lg px-3.5 py-2.5 border border-slate-700">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] font-bold uppercase text-cyan-300">Inventory Value</span>
                      <span className="text-xs">💎</span>
                    </div>
                    <p className="text-xl font-bold font-mono tabular-nums text-cyan-300 leading-tight">
                      {formatCurrency(inventorySummary.totalValue)}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {inventorySummary.totalItems.toLocaleString()} items ({inventorySummary.healthyCount.toLocaleString()} healthy)
                    </p>
                  </div>
                </div>

                {/* Stock Health & Category Restock Bar Graphs */}
                {inventoryCharts && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-3">
                    <div className="bg-[#0F172A] rounded-lg border border-slate-800 overflow-hidden">
                      <div className="px-3.5 py-1.5 bg-[#162032] border-b border-slate-800 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-cyan-300">
                          Stock Health Distribution
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {inventorySummary.totalItems.toLocaleString()} total items
                        </span>
                      </div>
                      <div className="p-3 h-44">
                        <Bar
                          data={inventoryCharts.healthBarData}
                          options={{
                            indexAxis: 'y',
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: {
                              legend: { display: false },
                              tooltip: {
                                backgroundColor: '#0B1220',
                                borderColor: '#06B6D4',
                                borderWidth: 1,
                                callbacks: {
                                  label: (ctx) => {
                                    const val = Number(ctx.parsed.x) || 0;
                                    const pct = inventorySummary.totalItems > 0
                                      ? ((val / inventorySummary.totalItems) * 100).toFixed(1)
                                      : '0.0';
                                    return ` ${val.toLocaleString()} items (${pct}%)`;
                                  },
                                },
                              },
                            },
                            scales: {
                              x: {
                                grid: { color: 'rgba(148, 163, 184, 0.1)' },
                                ticks: { color: '#94A3B8', font: { size: 10 }, precision: 0 },
                              },
                              y: {
                                grid: { display: false },
                                ticks: { color: '#CBD5E1', font: { size: 11, weight: 'bold' } },
                              },
                            },
                          }}
                        />
                      </div>
                    </div>

                    <div className="bg-[#0F172A] rounded-lg border border-slate-800 overflow-hidden">
                      <div className="px-3.5 py-1.5 bg-[#162032] border-b border-slate-800 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-cyan-300">
                          Top Categories Needing Restock
                        </span>
                        <span className="text-[10px] text-slate-400">Out of Stock + Low</span>
                      </div>
                      <div className="p-3 h-44">
                        {inventoryCharts.categoryBarData ? (
                          <Bar
                            data={inventoryCharts.categoryBarData}
                            options={{
                              indexAxis: 'y',
                              responsive: true,
                              maintainAspectRatio: false,
                              plugins: {
                                legend: {
                                  position: 'bottom',
                                  labels: {
                                    color: '#CBD5E1',
                                    boxWidth: 10,
                                    boxHeight: 10,
                                    padding: 8,
                                    font: { size: 10, weight: 'bold' },
                                  },
                                },
                                tooltip: {
                                  backgroundColor: '#0B1220',
                                  borderColor: '#06B6D4',
                                  borderWidth: 1,
                                  callbacks: {
                                    label: (ctx) => ` ${ctx.dataset.label}: ${Number(ctx.parsed.x || 0).toLocaleString()} items`,
                                  },
                                },
                              },
                              scales: {
                                x: {
                                  stacked: true,
                                  grid: { color: 'rgba(148, 163, 184, 0.1)' },
                                  ticks: { color: '#94A3B8', font: { size: 10 }, precision: 0 },
                                },
                                y: {
                                  stacked: true,
                                  grid: { display: false },
                                  ticks: { color: '#CBD5E1', font: { size: 10, weight: 'bold' } },
                                },
                              },
                            }}
                          />
                        ) : (
                          <div className="h-full flex items-center justify-center text-xs text-emerald-400 font-semibold">
                            ✅ All categories are well-stocked!
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Urgent Items Dark Table */}
                {(() => {
                  const activeList =
                    inventoryAlertTab === 'out'
                      ? inventorySummary.outOfStock
                      : inventoryAlertTab === 'nearing'
                      ? inventorySummary.nearing
                      : inventorySummary.critical;
                  const labelMap = {
                    critical: 'Critical / Low Stock Items',
                    nearing: 'Items Nearing Reorder Level',
                    out: 'Out of Stock Items',
                  };
                  const previewRows = activeList.slice(0, 8);

                  return (
                    <div className="bg-[#0F172A] rounded-lg border border-slate-800 overflow-hidden">
                      <div className="px-3.5 py-1.5 bg-[#162032] border-b border-slate-800 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-cyan-300">
                          {labelMap[inventoryAlertTab]} ({activeList.length.toLocaleString()})
                        </span>
                        {activeList.length > 8 && (
                          <button
                            type="button"
                            onClick={() => setCurrentPage('reports-inventory')}
                            className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                          >
                            View all {activeList.length.toLocaleString()} →
                          </button>
                        )}
                      </div>
                      {previewRows.length === 0 ? (
                        <div className="p-5 text-center text-xs text-emerald-400 font-semibold">
                          ✅ No items in this alert category!
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs font-data-table">
                            <thead className="bg-[#0B1220] border-b border-slate-800 text-slate-400 uppercase text-[10px]">
                              <tr>
                                <th className="text-left px-3 py-1.5">Item</th>
                                <th className="text-left px-3 py-1.5">Type</th>
                                <th className="text-right px-3 py-1.5">Current Stock</th>
                                <th className="text-right px-3 py-1.5">Reorder Level</th>
                                <th className="text-right px-3 py-1.5">Suggested Reorder</th>
                                <th className="text-center px-3 py-1.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {previewRows.map((item) => {
                                const cur = Number(item.current_stock || 0);
                                const reord = Number(item.reorder_level || 0);
                                const sug = Number(item.suggested_reorder_qty || 0);
                                const badgeClass =
                                  cur <= 0
                                    ? 'bg-rose-950/80 text-rose-300 border border-rose-500/40'
                                    : item.status === 'Critical'
                                    ? 'bg-red-950/80 text-red-300 border border-red-500/40'
                                    : 'bg-amber-950/80 text-amber-300 border border-amber-500/40';
                                const badgeText =
                                  cur <= 0 ? 'Out of Stock' : item.status === 'Critical' ? 'Critical' : 'Nearing Reorder';
                                return (
                                  <tr key={`${item.itemType}-${item.id}`} className="hover:bg-[#162032]">
                                    <td className="px-3 py-1.5 font-semibold text-white">
                                      {item.name}
                                    </td>
                                    <td className="px-3 py-1.5">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                          item.itemType === 'Product'
                                            ? 'bg-cyan-950 text-cyan-300 border border-cyan-500/30'
                                            : 'bg-purple-950 text-purple-300 border border-purple-500/30'
                                        }`}
                                      >
                                        {item.itemType}
                                      </span>
                                    </td>
                                    <td
                                      className={`px-3 py-1.5 text-right font-mono font-bold tabular-nums ${
                                        cur <= 0 ? 'text-rose-400' : cur <= reord ? 'text-red-400' : 'text-amber-300'
                                      }`}
                                    >
                                      {cur.toLocaleString()}
                                    </td>
                                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-400">
                                      {reord.toLocaleString()}
                                    </td>
                                    <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-cyan-300">
                                      {sug > 0 ? `+${sug.toLocaleString()}` : '—'}
                                    </td>
                                    <td className="px-3 py-1.5 text-center">
                                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${badgeClass}`}>
                                        {badgeText}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


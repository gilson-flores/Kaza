'use client';

import React, { useMemo } from 'react';
import { X, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  formatBRL,
  formatDateBR,
  formatDayMonthBR,
  roundMoney,
  type CatalogProductRecord,
  type PriceHistoryEntry,
} from '@/lib/domain';

interface PriceEvolutionModalProps {
  product: CatalogProductRecord | null;
  priceHistory: PriceHistoryEntry[];
  onClose: () => void;
}

export function PriceEvolutionModal({
  product,
  priceHistory,
  onClose,
}: PriceEvolutionModalProps) {
  const entries = useMemo(() => {
    if (!product) return [];
    return priceHistory
      .filter(
        (e) =>
          e.productId === product.id ||
          (product.barcode && e.barcode === product.barcode) ||
          e.productName.toLowerCase() === product.name.toLowerCase()
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [product, priceHistory]);

  const stats = useMemo(() => {
    if (entries.length === 0) return null;
    const prices = entries.map((e) => e.unitPrice);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const avg = roundMoney(prices.reduce((a, b) => a + b, 0) / prices.length);
    const first = entries[0].unitPrice;
    const last = entries[entries.length - 1].unitPrice;
    const pct = first > 0 ? Math.round(((last - first) / first) * 1000) / 10 : 0;
    return { min, max, avg, first, last, pct };
  }, [entries]);

  const chartData = useMemo(
    () =>
      entries.map((e) => ({
        dateLabel: formatDayMonthBR(e.date),
        fullDate: formatDateBR(e.date),
        price: e.unitPrice,
        qty: e.qty,
        unit: e.unit,
      })),
    [entries]
  );

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-dark-scrim/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-headline text-lg font-bold text-dark-on-surface truncate">
                  {product.name}
                </h2>
                <p className="text-xs text-dark-on-surface-variant truncate">
                  {product.sector} · {product.defaultUnit}
                  {product.barcode ? ` · Cód. ${product.barcode}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {stats ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30">
                    <p className="text-[11px] text-dark-on-surface-variant">Menor</p>
                    <p className="font-mono text-sm font-semibold text-emerald-accent tabular-nums">
                      {formatBRL(stats.min)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30">
                    <p className="text-[11px] text-dark-on-surface-variant">Maior</p>
                    <p className="font-mono text-sm font-semibold text-coral-expense tabular-nums">
                      {formatBRL(stats.max)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30">
                    <p className="text-[11px] text-dark-on-surface-variant">Média</p>
                    <p className="font-mono text-sm font-semibold text-dark-on-surface tabular-nums">
                      {formatBRL(stats.avg)}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30">
                    <p className="text-[11px] text-dark-on-surface-variant">Variação</p>
                    <p
                      className={`inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums ${
                        stats.pct > 0
                          ? 'text-coral-expense'
                          : stats.pct < 0
                            ? 'text-emerald-accent'
                            : 'text-dark-on-surface-variant'
                      }`}
                    >
                      {stats.pct > 0 ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : stats.pct < 0 ? (
                        <TrendingDown className="w-3.5 h-3.5" />
                      ) : (
                        <Minus className="w-3.5 h-3.5" />
                      )}
                      {stats.pct > 0 ? `+${stats.pct}%` : `${stats.pct}%`}
                    </p>
                  </div>
                </div>

                <div className="h-52 w-full rounded-xl bg-dark-surface-container-low/80 border border-dark-outline-variant/30 p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(134,148,138,0.16)" />
                      <XAxis
                        dataKey="dateLabel"
                        stroke="#86948A"
                        fontSize={11}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="#86948A"
                        fontSize={11}
                        tickLine={false}
                        tickFormatter={(v) => `R$${Number(v).toFixed(0)}`}
                        width={52}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#222A3D',
                          borderColor: 'rgba(134,148,138,0.4)',
                          borderRadius: '12px',
                          fontSize: '12px',
                        }}
                        formatter={(value: unknown) => [formatBRL(Number(value ?? 0)), 'Preço']}
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.fullDate ?? ''
                        }
                      />
                      <Line
                        type="monotone"
                        dataKey="price"
                        stroke="#4EDEA3"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#10B981', strokeWidth: 0 }}
                        activeDot={{ r: 6, fill: '#4EDEA3' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div className="rounded-xl border border-dark-outline-variant/30 overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-dark-surface-container-low text-dark-on-surface-variant">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold">Data</th>
                        <th className="px-3 py-2 text-right font-semibold">Qtd/Peso</th>
                        <th className="px-3 py-2 text-right font-semibold">Unitário</th>
                        <th className="px-3 py-2 text-right font-semibold">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dark-outline-variant/20">
                      {[...entries].reverse().map((e) => (
                        <tr key={e.id} className="text-dark-on-surface">
                          <td className="px-3 py-2 tabular-nums">{formatDateBR(e.date)}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {e.qty} {e.unit === 'Kg' ? 'kg' : 'un.'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatBRL(e.unitPrice)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-accent">
                            {formatBRL(e.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="p-8 rounded-2xl bg-dark-surface-container-low border border-dashed border-dark-outline-variant/40 text-center space-y-1.5">
                <p className="text-sm font-semibold text-dark-on-surface">
                  Ainda não há histórico registrado
                </p>
                <p className="text-xs text-dark-on-surface-variant">
                  Ao finalizar compras com este item na aba <strong>Compras</strong>, o gráfico de
                  evolução de preço será preenchido automaticamente.
                </p>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

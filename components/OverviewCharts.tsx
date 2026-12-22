'use client';

import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, PieChart as PieChartIcon, CalendarClock, Plus } from 'lucide-react';
import { formatBRL, formatCompactBRL, type Category } from '@/lib/domain';
import type {
  CashflowPoint,
  CategorySlice,
  InstallmentCommitment,
  ProjectionPoint,
} from '@/lib/projection';

interface OverviewChartsProps {
  cashflowData: CashflowPoint[];
  cashflowWindow: 6 | 12;
  onChangeCashflowWindow: (w: 6 | 12) => void;
  categorySlices: CategorySlice[];
  totalExpense: number;
  projectionData: ProjectionPoint[];
  projectionWindow: 6 | 12;
  onChangeProjectionWindow: (w: 6 | 12) => void;
  installments: InstallmentCommitment[];
  onNewTransaction: () => void;
  onEditBudgets: () => void;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
}

function DarkChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-xl bg-dark-surface-container-highest/95 backdrop-blur-md border border-dark-outline-variant/60 px-3 py-2.5 text-xs shadow-lg min-w-[160px]">
      {label && <p className="font-semibold text-dark-on-surface mb-1.5">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={entry.dataKey ?? idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-dark-on-surface-variant">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#DAE2FD' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono font-medium text-dark-on-surface tabular-nums">
              {formatBRL(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function WindowToggle({
  value,
  onChange,
}: {
  value: 6 | 12;
  onChange: (w: 6 | 12) => void;
}) {
  return (
    <div className="inline-flex p-1 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/40 shrink-0">
      {([6, 12] as const).map((w) => {
        const active = value === w;
        return (
          <button
            key={w}
            type="button"
            onClick={() => onChange(w)}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              active
                ? 'bg-dark-secondary-container text-dark-primary'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            {w} meses
          </button>
        );
      })}
    </div>
  );
}

export function OverviewCharts({
  cashflowData,
  cashflowWindow,
  onChangeCashflowWindow,
  categorySlices,
  totalExpense,
  projectionData,
  projectionWindow,
  onChangeProjectionWindow,
  installments,
  onNewTransaction,
  onEditBudgets,
}: OverviewChartsProps) {
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);

  const hasCashflow = cashflowData.some((p) => p.receitas > 0 || p.despesas > 0);
  const hasCategories = categorySlices.some((s) => s.amount > 0);
  const hasProjection = projectionData.some((p) => p.total > 0);

  const pieData = categorySlices.filter((s) => s.amount > 0);
  const activeSlice = selectedCategory
    ? categorySlices.find((s) => s.category === selectedCategory) ?? null
    : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Chart 1: Monthly Cashflow (Income vs Expense + Net Balance) */}
      <section
        aria-label="Fluxo de caixa mensal"
        className="p-5 lg:p-6 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-base lg:text-lg font-semibold text-dark-on-surface">
              Fluxo de Caixa Mensal
            </h2>
            <p className="text-xs text-dark-on-surface-variant mt-0.5">
              Receitas vs. despesas e saldo líquido acumulado em cada mês
            </p>
          </div>
          <WindowToggle value={cashflowWindow} onChange={onChangeCashflowWindow} />
        </div>

        {!hasCashflow ? (
          <div className="h-60 rounded-xl bg-dark-surface-container-low/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center justify-center text-center gap-3 p-6">
            <BarChart3 className="w-7 h-7 text-dark-outline" strokeWidth={1.75} />
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-semibold text-dark-on-surface">
                Sem movimentações no período
              </p>
              <p className="text-xs text-dark-on-surface-variant">
                Adicione sua primeira receita ou despesa em Finanças para visualizar a evolução
                mensal do seu caixa.
              </p>
            </div>
            <button
              type="button"
              onClick={onNewTransaction}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              Novo Lançamento
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={cashflowData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#3C4A42" strokeOpacity={0.35} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#BBCABF', fontSize: 12 }}
                    axisLine={{ stroke: '#3C4A42', strokeOpacity: 0.5 }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCompactBRL(Number(v))}
                    tick={{ fill: '#BBCABF', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip content={<DarkChartTooltip />} cursor={{ fill: '#222A3D', fillOpacity: 0.45 }} />
                  <Bar
                    dataKey="receitas"
                    name="Receitas"
                    fill="#10B981"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="despesas"
                    name="Despesas"
                    fill="#EF4444"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />
                  <Line
                    type="monotone"
                    dataKey="saldo"
                    name="Saldo Líquido"
                    stroke="#DAE2FD"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#0B1326', stroke: '#DAE2FD', strokeWidth: 2 }}
                    activeDot={{ r: 5, fill: '#4EDEA3', stroke: '#0B1326', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-dark-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-accent" />
                Receitas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-coral-expense" />
                Despesas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-dark-on-surface rounded-full" />
                Saldo Líquido
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Charts 2 & 3 Side-by-Side on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Chart 2: Category Distribution Donut + Budget Bars */}
        <section
          aria-label="Distribuição por categoria e orçamento"
          className="lg:col-span-6 p-5 lg:p-6 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-headline text-base lg:text-lg font-semibold text-dark-on-surface">
                Categorias e Orçamento
              </h2>
              <p className="text-xs text-dark-on-surface-variant mt-0.5">
                Clique em uma fatia para inspecionar o peso e o teto
              </p>
            </div>
            <button
              type="button"
              onClick={onEditBudgets}
              className="text-xs font-semibold text-dark-primary hover:underline whitespace-nowrap shrink-0"
            >
              Ajustar tetos
            </button>
          </div>

          {!hasCategories && categorySlices.length === 0 ? (
            <div className="flex-1 min-h-[240px] rounded-xl bg-dark-surface-container-low/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center justify-center text-center gap-3 p-6">
              <PieChartIcon className="w-7 h-7 text-dark-outline" strokeWidth={1.75} />
              <div className="space-y-1 max-w-xs">
                <p className="text-sm font-semibold text-dark-on-surface">
                  Nenhuma despesa neste mês
                </p>
                <p className="text-xs text-dark-on-surface-variant">
                  Registre despesas ou defina tetos por categoria para acompanhar a distribuição.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center flex-1">
              <div className="sm:col-span-5 h-52 relative flex items-center justify-center">
                {hasCategories ? (
                  <>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={pieData}
                          dataKey="amount"
                          nameKey="category"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={82}
                          paddingAngle={2}
                          stroke="none"
                          onClick={(_, index) => {
                            const clicked = pieData[index];
                            if (!clicked) return;
                            setSelectedCategory((prev) =>
                              prev === clicked.category ? null : clicked.category
                            );
                          }}
                        >
                          {pieData.map((slice) => {
                            const dimmed =
                              selectedCategory !== null && selectedCategory !== slice.category;
                            return (
                              <Cell
                                key={slice.category}
                                fill={slice.color}
                                fillOpacity={dimmed ? 0.25 : 1}
                                style={{ cursor: 'pointer', outline: 'none' }}
                              />
                            );
                          })}
                        </Pie>
                        <Tooltip
                          formatter={(val: unknown) => formatBRL(Number(val ?? 0))}
                          contentStyle={{
                            backgroundColor: '#2D3449',
                            border: '1px solid rgba(60,74,66,0.6)',
                            borderRadius: '12px',
                            fontSize: '12px',
                            color: '#DAE2FD',
                          }}
                          itemStyle={{ color: '#DAE2FD' }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center text-center px-4">
                      <span className="text-[11px] text-dark-on-surface-variant truncate max-w-[96px]">
                        {activeSlice ? activeSlice.category : 'Total despesas'}
                      </span>
                      <span className="font-headline text-sm font-bold text-dark-on-surface tabular-nums">
                        {formatCompactBRL(activeSlice ? activeSlice.amount : totalExpense)}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-dark-on-surface-variant text-center px-4">
                    Tetos definidos; aguardando despesas no mês.
                  </p>
                )}
              </div>

              <div className="sm:col-span-7 flex flex-col gap-3 max-h-60 overflow-y-auto pr-1">
                {categorySlices.map((slice) => {
                  const selected = selectedCategory === slice.category;
                  const barPct = slice.budget > 0 ? slice.budgetPct : slice.pct;
                  const barColor =
                    slice.budget > 0
                      ? slice.budgetPct >= 100
                        ? '#EF4444'
                        : slice.budgetPct >= 80
                          ? '#F59E0B'
                          : '#10B981'
                      : slice.color;

                  return (
                    <button
                      key={slice.category}
                      type="button"
                      onClick={() =>
                        setSelectedCategory((prev) =>
                          prev === slice.category ? null : slice.category
                        )
                      }
                      className={`w-full text-left flex flex-col gap-1.5 rounded-lg p-1.5 -m-1.5 transition-colors ${
                        selected ? 'bg-dark-surface-container-high/80' : 'hover:bg-dark-surface-container-low/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-dark-on-surface font-medium truncate">
                          {slice.category}
                        </span>
                        <span className="font-mono text-dark-on-surface tabular-nums shrink-0">
                          {formatBRL(slice.amount)}
                          <span className="text-dark-on-surface-variant ml-1">
                            {slice.budget > 0 ? `/ ${formatCompactBRL(slice.budget)}` : `(${slice.pct}%)`}
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-dark-surface-container-lowest overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${Math.min(Math.max(barPct, 0), 100)}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Chart 3: Future Installments & Recurring Bills Projection */}
        <section
          aria-label="Projeção de parcelas e contas futuras"
          className="lg:col-span-6 p-5 lg:p-6 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="font-headline text-base lg:text-lg font-semibold text-dark-on-surface">
                Projeção de Contas Futuras
              </h2>
              <p className="text-xs text-dark-on-surface-variant mt-0.5">
                Fixas recorrentes, parcelas ativas e pendentes a partir deste mês
              </p>
            </div>
            <WindowToggle value={projectionWindow} onChange={onChangeProjectionWindow} />
          </div>

          {!hasProjection ? (
            <div className="flex-1 min-h-[240px] rounded-xl bg-dark-surface-container-low/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center justify-center text-center gap-3 p-6">
              <CalendarClock className="w-7 h-7 text-dark-outline" strokeWidth={1.75} />
              <div className="space-y-1 max-w-xs">
                <p className="text-sm font-semibold text-dark-on-surface">
                  Nenhum compromisso futuro projetado
                </p>
                <p className="text-xs text-dark-on-surface-variant">
                  Cadastre despesas fixas mensais ou parcelamentos para prever os próximos meses.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 flex-1">
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={projectionData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#3C4A42" strokeOpacity={0.35} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#BBCABF', fontSize: 11 }}
                      axisLine={{ stroke: '#3C4A42', strokeOpacity: 0.5 }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactBRL(Number(v))}
                      tick={{ fill: '#BBCABF', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <Tooltip content={<DarkChartTooltip />} cursor={{ fill: '#222A3D', fillOpacity: 0.45 }} />
                    <Bar dataKey="fixas" name="Fixas" stackId="a" fill="#4EDEA3" maxBarSize={30} />
                    <Bar dataKey="parcelas" name="Parcelas" stackId="a" fill="#F59E0B" maxBarSize={30} />
                    <Bar
                      dataKey="pendentes"
                      name="Pendentes"
                      stackId="a"
                      fill="#EF4444"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={30}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-dark-on-surface-variant">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-dark-primary" />
                  Fixas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-alert" />
                  Parcelas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-coral-expense" />
                  Pendentes únicas
                </span>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Active Installments Commitment Summary */}
      {installments.length > 0 && (
        <section
          aria-label="Parcelamentos ativos"
          className="p-5 lg:p-6 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-base font-semibold text-dark-on-surface">
              Parcelamentos Ativos
            </h2>
            <span className="text-xs font-mono text-dark-on-surface-variant tabular-nums">
              {installments.length} {installments.length === 1 ? 'plano' : 'planos'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-dark-outline-variant/40 text-xs text-dark-on-surface-variant">
                  <th className="py-2 pr-4 text-left font-semibold">Descrição</th>
                  <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">Parcela</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">Valor/mês</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">Saldo restante</th>
                  <th className="py-2 pl-3 text-right font-semibold whitespace-nowrap">Quitação</th>
                </tr>
              </thead>
              <tbody>
                {installments.map((item) => (
                  <tr
                    key={item.seriesId}
                    className="border-b border-dark-outline-variant/20 last:border-b-0"
                  >
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-dark-on-surface">{item.description}</p>
                      <p className="text-xs text-dark-on-surface-variant">
                        {item.category} · {item.method}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-dark-warning tabular-nums whitespace-nowrap">
                      {item.currentIndex}/{item.totalInstallments}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs text-dark-on-surface tabular-nums whitespace-nowrap">
                      {formatBRL(item.installmentAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs text-coral-expense tabular-nums whitespace-nowrap">
                      {formatBRL(item.remainingTotal)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono text-xs text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                      {item.payoffLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

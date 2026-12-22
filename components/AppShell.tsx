'use client';

import React, { useState } from 'react';
import {
  LayoutGrid,
  DollarSign,
  ShoppingCart,
  ClipboardList,
  PanelLeft,
  Wallet,
  LogOut,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';

export type NavTab = 'overview' | 'finances' | 'calculator' | 'catalog' | 'settings';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: User;
  onLogout: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  cartItemCount: number;
  sharedLabel?: string | null;
  onOpenHousehold?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'overview', label: 'Visão Geral', mobileLabel: 'Início', icon: LayoutGrid },
  { id: 'finances', label: 'Finanças', mobileLabel: 'Finanças', icon: DollarSign },
  { id: 'calculator', label: 'Compras', mobileLabel: 'Compras', icon: ShoppingCart },
  { id: 'catalog', label: 'Listas', mobileLabel: 'Listas', icon: ClipboardList },
  { id: 'settings', label: 'Configurações', mobileLabel: 'Ajustes', icon: Settings },
];

export function AppShell({
  activeTab,
  onSelectTab,
  user,
  onLogout,
  onRefresh,
  refreshing,
  cartItemCount,
  sharedLabel,
  onOpenHousehold,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-dark-surface">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 min-h-screen sticky top-0 h-screen bg-dark-surface-container-low/85 backdrop-blur-xl border-r border-dark-outline-variant/40 p-4 gap-6 transition-[width] duration-200 ${
          collapsed ? 'w-[76px]' : 'w-60'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectTab('overview')}
            className="flex items-center gap-3 min-w-0 text-left"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-accent/15 border border-emerald-accent/30 flex items-center justify-center text-emerald-accent shrink-0">
              <Wallet className="w-5 h-5" strokeWidth={1.75} />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="font-headline text-base font-semibold text-dark-on-surface truncate leading-tight">
                  Kaza
                </p>
                <p className="text-xs text-dark-on-surface-variant truncate">Gestão Doméstica</p>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors shrink-0"
          >
            <PanelLeft className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <nav aria-label="Navegação principal" className="flex flex-col gap-1.5 flex-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? label : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-dark-secondary-container/70 border border-emerald-accent/30 text-dark-primary'
                    : 'border border-transparent text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high/60'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" strokeWidth={1.75} />
                {!collapsed && (
                  <span className="flex-1 text-left truncate">
                    {label}
                    {id === 'calculator' && cartItemCount > 0 ? (
                      <span className="ml-2 font-mono text-xs text-dark-primary tabular-nums">
                        ({cartItemCount})
                      </span>
                    ) : null}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-dark-outline-variant/30 flex flex-col gap-2">
          {!collapsed && sharedLabel && onOpenHousehold && (
            <button
              type="button"
              onClick={onOpenHousehold}
              className="mx-1 px-2.5 py-1.5 rounded-lg bg-dark-secondary-container/50 border border-emerald-accent/30 text-[11px] font-semibold text-dark-primary flex items-center gap-1.5 hover:bg-dark-secondary-container/80 transition-colors text-left truncate"
            >
              <Users className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{sharedLabel}</span>
            </button>
          )}
          {!collapsed && (
            <div className="px-2 min-w-0">
              <p className="text-xs font-semibold text-dark-on-surface truncate">
                {user.displayName || 'Minha Conta'}
              </p>
              <p className="text-xs text-dark-on-surface-variant truncate">{user.email}</p>
            </div>
          )}
          <div className={`flex ${collapsed ? 'flex-col' : 'flex-row'} gap-1.5`}>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              title="Sincronizar dados"
              aria-label="Sincronizar dados"
              className="flex-1 min-h-[38px] px-2.5 rounded-lg bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              {!collapsed && <span>Sincronizar</span>}
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="Sair da conta"
              aria-label="Sair da conta"
              className="min-h-[38px] px-2.5 rounded-lg bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface-variant hover:text-coral-expense hover:border-coral-expense/40 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              {!collapsed && <span>Sair</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact mobile utility bar only on non-calculator tabs to keep mobile sticky <= 15% */}
        {activeTab !== 'calculator' && (
          <div className="lg:hidden sticky top-0 z-30 h-12 px-4 bg-dark-surface-container-low/90 backdrop-blur-xl border-b border-dark-outline-variant/30 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wallet className="w-4 h-4 text-emerald-accent shrink-0" strokeWidth={1.75} />
              <span className="font-headline text-sm font-bold text-dark-on-surface truncate">
                Kaza
              </span>
              {sharedLabel && onOpenHousehold && (
                <button
                  type="button"
                  onClick={onOpenHousehold}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-dark-secondary-container/60 border border-emerald-accent/30 text-[10px] font-semibold text-dark-primary truncate max-w-[140px]"
                >
                  <Users className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{sharedLabel}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Sincronizar dados"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
              >
                <RefreshCw
                  className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Sair da conta"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 min-w-0">{children}</div>
      </div>

      {/* Mobile Fixed Bottom Navigation (64px) */}
      <nav
        aria-label="Navegação mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-dark-surface-container-low/95 backdrop-blur-xl border-t border-dark-outline-variant/40 grid grid-cols-5 px-1"
      >
        {NAV_ITEMS.map(({ id, mobileLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                active ? 'text-emerald-accent' : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              <span className="relative flex items-center justify-center">
                <Icon className="w-5 h-5" strokeWidth={1.75} />
                {id === 'calculator' && cartItemCount > 0 && (
                  <span className="ml-0.5 font-mono text-[10px] font-semibold text-dark-primary tabular-nums">
                    {cartItemCount}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
                {mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

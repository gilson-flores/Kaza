'use client';

import React, { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { EXPENSE_CATEGORIES, type Category, type UserProfile } from '@/lib/domain';

interface BudgetModalProps {
  open: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSave: (payload: {
    monthlyBudget: number;
    categoryBudgets: Partial<Record<Category, number>>;
  }) => Promise<void>;
}

function BudgetModalForm({
  profile,
  onClose,
  onSave,
}: Omit<BudgetModalProps, 'open'>) {
  const [monthlyBudget, setMonthlyBudget] = useState(
    profile.monthlyBudget > 0 ? String(profile.monthlyBudget) : ''
  );
  const [catValues, setCatValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      const val = profile.categoryBudgets[cat];
      initial[cat] = val && val > 0 ? String(val) : '';
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMonthly = Number(monthlyBudget.replace(',', '.') || 0);
    if (!Number.isFinite(parsedMonthly) || parsedMonthly < 0 || parsedMonthly > 10_000_000) {
      setError('Informe um teto mensal válido (entre R$ 0 e R$ 10.000.000).');
      return;
    }

    const categoryBudgets: Partial<Record<Category, number>> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      const raw = (catValues[cat] || '').replace(',', '.').trim();
      if (!raw) continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        setError(`Valor inválido para a categoria ${cat}.`);
        return;
      }
      if (num > 0) categoryBudgets[cat] = num;
    }

    setSaving(true);
    setError('');
    try {
      await onSave({ monthlyBudget: parsedMonthly, categoryBudgets });
      onClose();
    } catch {
      setError('Não foi possível salvar os tetos. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 24, opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      onClick={(e) => e.stopPropagation()}
      className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 max-h-[90vh] overflow-y-auto flex flex-col gap-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-headline text-lg font-bold text-dark-on-surface">
            Orçamento Mensal da Casa
          </h2>
          <p className="text-xs text-dark-on-surface-variant">
            Defina o teto global e limites opcionais por categoria
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="w-9 h-9 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-dark-on-surface-variant">
            Teto Mensal Global (R$)
          </span>
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="Ex.: 5000,00"
            value={monthlyBudget}
            onChange={(e) => setMonthlyBudget(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
          />
        </label>

        <div className="pt-2 border-t border-dark-outline-variant/30 space-y-3">
          <p className="text-xs font-semibold text-dark-on-surface-variant">
            Limites por categoria (opcional)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {EXPENSE_CATEGORIES.map((cat) => (
              <label key={cat} className="flex flex-col gap-1">
                <span className="text-xs text-dark-on-surface">{cat}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Sem limite"
                  value={catValues[cat] ?? ''}
                  onChange={(e) =>
                    setCatValues((prev) => ({ ...prev, [cat]: e.target.value }))
                  }
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
                />
              </label>
            ))}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs text-coral-expense">
            {error}
          </p>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] px-4 rounded-full bg-dark-surface-container border border-dark-outline-variant/40 text-dark-on-surface text-sm font-semibold hover:bg-dark-surface-bright transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[44px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Salvar tetos</span>
          </button>
        </div>
      </form>
    </motion.div>
  );
}

export function BudgetModal({ open, profile, onClose, onSave }: BudgetModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <BudgetModalForm
            key={`${profile.monthlyBudget}-${JSON.stringify(profile.categoryBudgets)}`}
            profile={profile}
            onClose={onClose}
            onSave={onSave}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

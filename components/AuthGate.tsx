'use client';

import React, { useState } from 'react';
import { Wallet, ShieldCheck, BarChart3, ShoppingCart, ArrowRight, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { signInWithGoogle } from '@/lib/firebase';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Login cancelado. Clique novamente quando quiser entrar.');
      } else if (code === 'auth/popup-blocked') {
        setError('O navegador bloqueou a janela de login. Libere pop-ups para continuar.');
      } else {
        setError('Não foi possível entrar com sua conta Google agora. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-dark-surface flex items-center justify-center p-4 lg:p-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 overflow-hidden"
      >
        {/* Left presentation panel */}
        <div className="lg:col-span-7 p-6 lg:p-10 flex flex-col justify-between gap-8 border-b lg:border-b-0 lg:border-r border-dark-outline-variant/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-accent/15 border border-emerald-accent/30 flex items-center justify-center text-emerald-accent shrink-0">
              <Wallet className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <span className="font-headline text-lg font-bold text-dark-on-surface tracking-tight">
              Kaza &amp; Atacarejo
            </span>
          </div>

          <div className="space-y-4">
            <h1 className="font-headline text-3xl lg:text-4xl font-bold text-dark-on-surface tracking-tight text-balance leading-tight">
              Controle financeiro real da casa ao corredor do mercado
            </h1>
            <p className="text-sm lg:text-base text-dark-on-surface-variant leading-relaxed max-w-xl">
              Acompanhe receitas, despesas fixas e parcelamentos por mês real, visualize gráficos
              detalhados de fluxo de caixa e projeções futuras, e controle seu carrinho com preços
              de atacado.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-dark-outline-variant/30">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-dark-primary text-xs font-semibold">
                <BarChart3 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>Gráficos detalhados</span>
              </div>
              <p className="text-xs text-dark-on-surface-variant">
                Fluxo mensal, categorias e projeção de parcelas.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-dark-primary text-xs font-semibold">
                <ShoppingCart className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>Calculadora ágil</span>
              </div>
              <p className="text-xs text-dark-on-surface-variant">
                Atacado, unidade/kg e lançamento direto nas despesas.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-dark-primary text-xs font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>Dados privados</span>
              </div>
              <p className="text-xs text-dark-on-surface-variant">
                Sincronização segura em nuvem na sua conta.
              </p>
            </div>
          </div>
        </div>

        {/* Right sign-in panel */}
        <div className="lg:col-span-5 p-6 lg:p-10 bg-dark-surface-container-low/70 flex flex-col justify-center gap-6">
          <div className="space-y-2">
            <h2 className="font-headline text-xl font-bold text-dark-on-surface">
              Acessar sua conta
            </h2>
            <p className="text-sm text-dark-on-surface-variant leading-relaxed">
              Seu painel inicia totalmente zerado e salvo com segurança no Firebase Firestore.
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogin}
            disabled={loading}
            className="w-full min-h-[48px] px-5 py-3 rounded-full bg-emerald-accent text-dark-on-primary font-semibold text-sm hover:bg-dark-primary active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2} />
                <span>Conectando...</span>
              </>
            ) : (
              <>
                <span>Entrar com Google</span>
                <ArrowRight className="w-4 h-4" strokeWidth={2} />
              </>
            )}
          </button>

          {error && (
            <p role="alert" className="text-xs text-coral-expense leading-relaxed">
              {error}
            </p>
          )}

          <p className="text-xs text-dark-on-surface-variant/80 leading-relaxed">
            Sem dados de exemplo pré-carregados. Seus lançamentos, tetos de orçamento e catálogo são
            exclusivos da sua conta.
          </p>
        </div>
      </motion.div>
    </main>
  );
}

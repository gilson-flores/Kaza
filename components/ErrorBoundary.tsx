'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Ocorreu um erro inesperado ao carregar os dados.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary capturou:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Não foi possível concluir a operação no banco de dados.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (typeof parsed?.error === 'string') {
          if (parsed.error.toLowerCase().includes('quota exceeded')) {
            friendly =
              'Limite diário gratuito do banco de dados atingido. A cota será redefinida amanhã.';
          } else if (parsed.error.toLowerCase().includes('permission')) {
            friendly = 'Permissão recusada. Verifique sua sessão e tente entrar novamente.';
          } else {
            friendly = parsed.error;
          }
        }
      } catch {
        friendly = this.state.message;
      }

      return (
        <div className="min-h-screen bg-dark-surface flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-dark-surface-container border border-coral-expense/40 p-6 flex flex-col items-center text-center gap-4">
            <div className="w-12 h-12 rounded-full bg-dark-error-container/70 text-dark-error flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-headline text-xl font-bold text-dark-on-surface">
                Algo deu errado
              </h1>
              <p className="text-sm text-dark-on-surface-variant leading-relaxed">{friendly}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
              Recarregar aplicativo
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

import type { Metadata } from 'next';
import { Red_Hat_Text, Instrument_Sans, Spline_Sans_Mono } from 'next/font/google';
import './globals.css';

const redHatText = Red_Hat_Text({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-red-hat-text',
  display: 'swap',
});

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-instrument-sans',
  display: 'swap',
});

const splineSansMono = Spline_Sans_Mono({
  subsets: ['latin'],
  weight: ['500'],
  variable: '--font-spline-sans-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Kaza & Atacarejo — Finanças Pessoais e Atacarejo Inteligente',
  description:
    'Gestão de finanças pessoais e domésticas com gráficos detalhados, recorrências mensais, parcelamentos, calculadora de atacarejo em tempo real e catálogo canônico sem marcas.',
  openGraph: {
    title: 'Kaza & Atacarejo — Finanças Pessoais e Atacarejo Inteligente',
    description:
      'Gestão de finanças pessoais e domésticas com gráficos detalhados, recorrências mensais, parcelamentos, calculadora de atacarejo em tempo real e catálogo canônico sem marcas.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kaza & Atacarejo — Finanças Pessoais e Atacarejo Inteligente',
    description:
      'Gestão de finanças pessoais e domésticas com gráficos detalhados, recorrências mensais, parcelamentos, calculadora de atacarejo em tempo real e catálogo canônico sem marcas.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="pt-BR"
      className={`dark ${redHatText.variable} ${instrumentSans.variable} ${splineSansMono.variable}`}
    >
      <body className="min-h-screen bg-dark-surface text-dark-on-surface font-body antialiased selection:bg-emerald-accent/30" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}

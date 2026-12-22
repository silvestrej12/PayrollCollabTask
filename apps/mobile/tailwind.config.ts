import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  future: {
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      fontFamily: {
        sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      colors: {
        navy: 'var(--navy)',
        royal: 'var(--blue)',
        violet: {
          DEFAULT: 'var(--violet)',
          strong: 'var(--violet-strong)',
          ink: 'var(--violet-ink)',
          50: 'var(--violet-50)',
          100: 'var(--violet-100)',
          700: 'var(--violet-700)',
        },
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        border: 'var(--border)',
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        paid: {
          bg: 'var(--paid-bg)',
          fg: 'var(--paid-fg)',
        },
        pending: {
          bg: 'var(--pend-bg)',
          fg: 'var(--pend-fg)',
        },
        error: {
          bg: 'var(--error-bg)',
          fg: 'var(--error-fg)',
        },
        success: {
          fg: 'var(--success-fg)',
        },
        warning: {
          fg: 'var(--warning-fg)',
        },
      },
      borderRadius: {
        card: 'var(--radius-card)',
        btn: 'var(--radius-btn)',
        input: 'var(--radius-input)',
      },
      boxShadow: {
        paylo: 'var(--shadow)',
      },
    },
  },
  plugins: [],
};

export default config;

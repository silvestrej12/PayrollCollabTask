# Paylo: UI/UX Design Spec

**Palette selected:** Blue + Violet
**Product:** Payroll management web app (desktop-first, responsive to mobile)
**Version:** 1.0, December 15, 2026

---

## 1. Design direction

Paylo should feel **calm, trustworthy, and a little premium**. Payroll is high-stakes and often stressful, so the interface stays quiet: white surfaces, deep navy structure, and a single violet accent that points to the next action.

**Principles**

1. **Blue is the structure.** Navy and royal blue carry navigation, charts, and links.
2. **Violet means "do this next."** It marks the primary action, the current progress step, and the current period. It is never decorative.
3. **Numbers first.** Money figures are large, bold, right-aligned, and use tabular numerals.
4. **Show progress.** Every payroll run shows where it stands and what blocks it.
5. **Plain language.** Buttons say what they do: "Run payroll," "Review," "Download payslip." Sentence case throughout.

---

## 2. Color palette: Blue + Violet

### 2.1 Core palette

| Role | Name | Hex | Use |
|---|---|---|---|
| Structure | **Navy** | `#0B2A6F` | Sidebar, hero card, headings, deep fills |
| Primary | **Royal blue** | `#1D4ED8` | Charts, links, avatars, "Paid" status |
| Accent | **Violet** | `#B9A7FF` | Primary button on navy, progress fill, sidebar active marker |
| Accent strong | **Violet strong** | `#8B5CF6` | Current-period chart bar, tinted badges, key highlights on white |
| Accent ink | **Deep violet** | `#1B1146` | Text and icons placed on Violet `#B9A7FF` |
| Background | **Mist** | `#F4F7FC` | App background |
| Surface | **White** | `#FFFFFF` | Cards, tables, top bar, modals |
| Border | **Blue grey** | `#DCE4F2` | Dividers, input borders |
| Text | **Ink** | `#0F1B33` | Body text, table text |
| Muted text | **Slate** | `#5B6B8C` | Labels, helper text, column headers |

### 2.2 Violet tints (for badges and highlights)

| Token | Hex | Use |
|---|---|---|
| Violet 50 | `#F3F0FF` | Subtle row or panel highlight |
| Violet 100 | `#EDE9FE` | "Pending" badge background |
| Violet 300 | `#B9A7FF` | Accent (buttons on navy, progress) |
| Violet 500 | `#8B5CF6` | Accent strong (chart bar, icons on white) |
| Violet 700 | `#5B21B6` | "Pending" badge text on Violet 100 |

### 2.3 Status colors

| Status | Background | Text |
|---|---|---|
| Paid / completed | `#E6EEFF` | `#1D4ED8` |
| Pending / needs action | `#EDE9FE` | `#5B21B6` |
| Failed / overdue | `#FEE4E2` | `#B42318` |
| Info / neutral | `#F4F7FC` | `#5B6B8C` |

Red is used only for errors and overdue items, so violet and blue never compete with it.

### 2.4 Dark mode

| Token | Hex |
|---|---|
| Background | `#0A1630` |
| Surface | `#112248` |
| Border | `#22345F` |
| Text | `#EAF0FF` |
| Muted text | `#9FB0D3` |

The sidebar and hero card keep their navy and royal blue fills. Violet stays the same in both modes.

### 2.5 Contrast and usage rules

- **Navy on white** is about 13:1. **Royal blue on white** is about 6.7:1. **Slate on white** is about 5.3:1. All pass for body text.
- **Deep violet `#1B1146` on Violet `#B9A7FF`** is about 8:1. Always use dark text on the bright violet. **Never put white text on `#B9A7FF`.**
- **Violet `#B9A7FF` on Navy** is about 6.4:1, so it works for buttons, progress bars, and icons on dark surfaces.
- **Violet strong `#8B5CF6` on white** is about 4.2:1. Use it for graphics and fills (bars, icons), not for small body text. For text on white, use Violet 700 `#5B21B6`.
- Status is never shown by color alone. Badges always include a text label.
- Use **one** violet element per region as the focal point.

---

## 3. Typography

**Typeface:** Plus Jakarta Sans (fallback: `Inter, system-ui, sans-serif`).
Enable `font-variant-numeric: tabular-nums` for all currency and table figures.

| Style | Size / line | Weight | Use |
|---|---|---|---|
| Hero figure | 46 / 54 | 800 | Net pay in the run card |
| Page title | 28 / 36 | 800 | "Good morning, Maria" |
| Figure | 30 / 38 | 800 | Stat values |
| Card title | 17 / 24 | 700 | Card headings |
| Body | 15 / 24 | 400 | Paragraphs |
| Table text | 14 / 20 | 500 | Cells |
| Label | 13 / 18 | 500 to 600 | Labels, column headers, helper text (Slate) |

Sentence case everywhere. No all-caps labels. Keep line length under 75 characters.

---

## 4. Layout, spacing, and shape

- **Grid:** 12 columns on desktop, 20 to 24 px gutters, max content width 1240 px.
- **Spacing scale:** 4 / 8 / 12 / 16 / 20 / 24 / 28 / 32.
- **Sidebar:** 240 px, Navy. Active item has a lighter fill and a 4 px Violet bar on the left edge.
- **Top bar:** 64 px, white, search on the left, pay period, notifications, avatar on the right.
- **Radius:** 16 px cards, 12 px primary buttons, 10 px inputs and nav items, 999 px badges.
- **Elevation:** one soft shadow (`0 1px 2px rgba(11,42,111,.06), 0 4px 16px rgba(11,42,111,.04)`) plus a 1 px Blue grey border. No other shadows.
- **Breakpoints:** 1000 px (side cards stack under the hero), 768 px (sidebar becomes a bottom tab bar, tables scroll horizontally).

---

## 5. Design tokens (CSS)

```css
:root {
  /* Brand */
  --navy: #0B2A6F;
  --blue: #1D4ED8;
  --violet: #B9A7FF;          /* accent */
  --violet-strong: #8B5CF6;   /* graphics, current bar */
  --violet-ink: #1B1146;      /* text on --violet */
  --violet-50: #F3F0FF;
  --violet-100: #EDE9FE;
  --violet-700: #5B21B6;

  /* Neutrals */
  --bg: #F4F7FC;
  --surface: #FFFFFF;
  --border: #DCE4F2;
  --ink: #0F1B33;
  --muted: #5B6B8C;

  /* Status */
  --paid-bg: #E6EEFF;   --paid-fg: #1D4ED8;
  --pend-bg: #EDE9FE;   --pend-fg: #5B21B6;
  --error-bg: #FEE4E2;  --error-fg: #B42318;

  /* Shape */
  --radius-card: 16px;
  --radius-btn: 12px;
  --radius-input: 10px;
  --shadow: 0 1px 2px rgba(11,42,111,.06), 0 4px 16px rgba(11,42,111,.04);
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0A1630;
    --surface: #112248;
    --border: #22345F;
    --ink: #EAF0FF;
    --muted: #9FB0D3;
    --paid-bg: #1B3270;  --paid-fg: #A9C3FF;
    --pend-bg: #2A2160;  --pend-fg: #D4C9FF;
  }
}
```

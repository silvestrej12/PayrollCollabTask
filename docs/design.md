# Paylo PH — UI/UX Design Specification

**Version:** 2.1 (Living Document — update this file in place; do not create duplicate design specs)  
**Product:** Paylo PH — Philippine Small Business Payroll & Basic Accounting System  
**Last Updated:** December 22, 2026

---

## 1. Maintenance Rule

This file (`docs/design.md`) is the **single source of truth** for Paylo PH's visual design, layout, and UI rules.
- Update this document in place whenever tokens, layout patterns, or semantic colors change.
- Do not create separate/duplicate design markdown files.
- Keep `apps/web/src/styles/tokens.css` synchronized with Section 3 below.

---

## 2. Visual Direction

Paylo PH uses a **calm, authoritative Navy + Royal Blue + Ice-Blue Canvas** payroll aesthetic:
- **Full-height deep navy left sidebar (`#0d356b`, `224px`):** Clean text branding (`Paylo PH / Philippine Payroll System`), royal blue active pill (`#1d70d6`), bottom user status (`EMP-001 · On shift · Admin`), and crisp full-width white **Log out** button.
- **No separate top navigation bar:** Page title, cutoff subtitle + status pill, Role switcher, Branch scope selector, and primary CTA sit inline at the top of the main canvas.
- **Ice-blue canvas (`#eff5fb`)** with crisp white `rounded-2xl` panels (`border-[#dce6f2]`, soft blue-slate shadow).
- **Equation-style payroll summary banner:** `Gross pay + Bonuses − Deductions = Total net pay` in one unified white panel with a royal-navy `#0e529d` Total Net Pay highlight card on the right.

---

## 3. Color Palette & Semantic Tokens

| Role | Token / Value | Hex | Usage |
|---|---|---|---|
| Sidebar Navy | `--navy` | `#0d356b` | Full-height left sidebar, mobile bar |
| Primary Royal Blue | `--blue` / `--violet` | `#1d70d6` | Active nav pill, primary CTA buttons, links |
| Net Pay Deep Blue | `--violet-strong` | `#0e529d` | Total Net Pay highlight box, Net Pay table column & footer |
| Bonus Blue | `#1d66c2` | `#1d66c2` | Bonus summary figure & editable bonus input text |
| Deduction Red | `--error-fg` | `#b91c1c` | Deductions summary figure & error alerts |
| Canvas Background | `--bg` | `#eff5fb` | Main app background |
| Surface | `--surface` | `#ffffff` | Cards, tables, dropdowns, modals |
| Table Header Tint | `#e9f0f8` | `#e9f0f8` | Table header rows, progress tracks |
| Bonus Input Tint | `#eef5fc` | `#eef5fc` | Inline editable bonus input (`border-[#b9d2ec]`) |
| Warning Row Tint | `#fffaf0` | `#fffaf0` | Table rows with compliance warnings + `#fef0c7` badge |
| Border | `--border` | `#dce6f2` | Card borders, table footers |
| Primary Text | `--ink` | `#0f2544` | Headings, names, figures |
| Muted Text | `--muted` | `#5b708b` | Subtitles, column headers, helper copy |

---

## 4. Layout & Roles (`ADMIN` & `EMPLOYEE`)

- **Desktop:** Full-height sticky `224px` navy sidebar on the left; main content (`max-w-[1160px]`) on `#eff5fb` canvas with generous `px-8 lg:px-10 py-8` padding.
- **Mobile (`< 768px`):** Compact navy bar with Menu trigger opening a slide-over navy drawer with body scroll-lock.
- **Admin (`ADMIN`):**
  - Inline controls in the page header: `Admin/Employee` role dropdown, `All branches / Main Branch / Mandaue Branch` scope dropdown (disabled once `APPROVED`), and `Approve & lock payroll` button.
  - Inline bonus editing in `DRAFT` via soft ice-blue numeric inputs; locked automatically once `APPROVED`.
- **Employee (`EMPLOYEE`):**
  - Sees `Dashboard`, `My Payslips`, and `Time & Attendance`.
  - Branch scope, bonus editing, and approval CTA are hidden; shows pending notice in `DRAFT` and finalized equation banner + payslip row in `APPROVED`.

---

## 5. Changelog

- **v2.1 (2026-12-22):** Adopted full-height `#0d356b` navy sidebar with `#1d70d6` active pill and white logout button, `#eff5fb` ice-blue canvas, inline header controls, unified `Gross + Bonuses − Deductions = Total net pay` equation banner with `#0e529d` highlight card, `#e9f0f8` table headers, and `#fffaf0` warning row tinting.
- **v2.0 (2026-12-22):** Two-role UI (`ADMIN`/`EMPLOYEE`) and removed top header bar.
- **v1.0 (2026-12-15):** Initial Blue + Violet Navy sidebar spec.

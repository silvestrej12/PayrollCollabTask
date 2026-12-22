import { StaffRole } from '../types/auth';

export type OfficialReportId =
  | 'ncr-min-wage'
  | 'bir-withholding'
  | 'sss-contributions'
  | 'philhealth-pagibig';

export type SourceApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OfficialComputationRow {
  category: string;
  basis: string;
  formulaOrRate: string;
  computedAmount: string;
  notes: string;
}

export interface OfficialReportSummaryMetric {
  label: string;
  value: string;
  helper: string;
}

export interface OfficialReportSource {
  id: OfficialReportId;
  title: string;
  shortDesc: string;
  agency: string;
  sourceReference: string;
  sourceUrl: string;
  regionScope: string;
  isUpdatedForNcr: boolean;
  publishedDate: string; // YYYY-MM-DD
  effectiveDate: string; // YYYY-MM-DD
  lastVerifiedBy: string;
  lastVerifiedAt: string; // YYYY-MM-DD
  easySummary: {
    headline: string;
    plainExplanation: string;
    keyTakeaways: string[];
    metrics: OfficialReportSummaryMetric[];
  };
  computationRows: OfficialComputationRow[];
  workedExample: {
    title: string;
    steps: string[];
    resultLabel: string;
    resultValue: string;
  };
}

export interface SourceUpdateRequest {
  id: string;
  reportId: OfficialReportId;
  reportTitle: string;
  requestedByCode: string;
  requestedByRole: StaffRole;
  requestedAt: string; // ISO string
  status: SourceApprovalStatus;
  reviewedByCode?: string;
  reviewedAt?: string;
  reviewRemarks?: string;
  // Snapshot of current values at submission time
  currentSourceReference: string;
  currentPublishedDate: string;
  // Proposed new values
  proposedSourceReference: string;
  proposedAgency: string;
  proposedSourceUrl: string;
  proposedPublishedDate: string;
  proposedEffectiveDate: string;
  proposedIsUpdatedForNcr: boolean;
  proposedSummaryNote: string;
  reason: string;
}

const SOURCES_STORAGE_KEY = 'paylo_official_report_sources_v1';
const REQUESTS_STORAGE_KEY = 'paylo_official_source_requests_v1';
export const OFFICIAL_SOURCES_EVENT = 'paylo:official-sources-updated';

export const DEFAULT_OFFICIAL_REPORT_SOURCES: OfficialReportSource[] = [
  {
    id: 'ncr-min-wage',
    title: 'NCR Minimum Wage Order Computation',
    shortDesc:
      'Official daily minimum wage rates, monthly equivalents, and overtime/holiday base computations for NCR.',
    agency: 'DOLE — NWPC / RTWPB-NCR',
    sourceReference: 'Wage Order No. NCR-25 (DOLE-RTWPB-NCR)',
    sourceUrl: 'https://nwpc.dole.gov.ph/regionandwages/national-capital-region/',
    regionScope: 'NCR (National Capital Region)',
    isUpdatedForNcr: true,
    publishedDate: '2024-06-27',
    effectiveDate: '2024-07-17',
    lastVerifiedBy: 'ADM-001',
    lastVerifiedAt: '2026-12-01',
    easySummary: {
      headline:
        'NCR minimum wage is ₱645/day for Non-Agriculture and ₱608/day for Agriculture & Small Retail/Service.',
      plainExplanation:
        'Every full-time employee working in Metro Manila (NCR) must earn at least the statutory daily minimum set by RTWPB-NCR. All overtime, night shift differential (+10%), and holiday pay premiums are calculated from this basic daily rate divided by 8 hours.',
      keyTakeaways: [
        'Non-Agriculture workers in NCR must receive at least ₱645.00 per 8-hour workday (₱80.63/hour).',
        'Agriculture, retail/service establishments employing ≤15 workers, and small manufacturing (<10 workers) have a ₱608.00/day floor.',
        'Estimated monthly equivalent (26-day factor / 313 days ÷ 12) is ₱16,823.75/month for Non-Agriculture.',
        'Minimum wage earners (MWE) are 100% exempt from BIR withholding tax on basic pay, OT, holiday, and night differential.',
      ],
      metrics: [
        {
          label: 'NCR Non-Agriculture',
          value: '₱645.00 / day',
          helper: '₱80.63 hourly base rate',
        },
        {
          label: 'NCR Agriculture / Retail ≤15',
          value: '₱608.00 / day',
          helper: '₱76.00 hourly base rate',
        },
        {
          label: 'Monthly Equivalent (313d)',
          value: '₱16,823.75',
          helper: '(₱645 × 313) ÷ 12 months',
        },
      ],
    },
    computationRows: [
      {
        category: 'Non-Agriculture (NCR)',
        basis: '8 hours / regular workday',
        formulaOrRate: '₱645.00 / day (₱80.625 / hr)',
        computedAmount: '₱8,385.00 / semi-monthly (13 days)',
        notes: 'Standard Metro Manila commercial & office workers',
      },
      {
        category: 'Agriculture / Retail & Service (≤15)',
        basis: '8 hours / regular workday',
        formulaOrRate: '₱608.00 / day (₱76.00 / hr)',
        computedAmount: '₱7,904.00 / semi-monthly (13 days)',
        notes: 'Small retail, service, and agricultural establishments',
      },
      {
        category: 'Regular Overtime (OT)',
        basis: 'Hours worked beyond 8 hrs',
        formulaOrRate: 'Hourly Rate × 125%',
        computedAmount: '₱100.78 / OT hour (Non-Agri)',
        notes: 'Rest day / Special holiday OT uses 130% × 130%',
      },
      {
        category: 'Night Shift Differential (NSD)',
        basis: '10:00 PM – 6:00 AM window',
        formulaOrRate: 'Hourly Rate × +10%',
        computedAmount: '+₱8.06 / night hour (Non-Agri)',
        notes: 'Added on top of basic or OT hourly rate',
      },
      {
        category: 'Regular Holiday Pay (Worked)',
        basis: '8 hours on Regular Holiday',
        formulaOrRate: 'Daily Rate × 200%',
        computedAmount: '₱1,290.00 / day (Non-Agri)',
        notes: '100% paid even if unworked (if present prior workday)',
      },
    ],
    workedExample: {
      title: 'Sample NCR Employee (13 regular days + 4 hrs OT, Non-Agriculture)',
      steps: [
        'Basic Pay: 13 days × ₱645.00 = ₱8,385.00',
        'Overtime Pay: 4 hrs × (₱645 ÷ 8 × 1.25) = 4 × ₱100.78 = ₱403.13',
        'Withholding Tax: ₱0.00 (Statutory Minimum Wage Earner exemption)',
      ],
      resultLabel: 'Gross Semi-Monthly Earnings',
      resultValue: '₱8,788.13',
    },
  },
  {
    id: 'bir-withholding',
    title: 'BIR Withholding Tax Computation (1601-C & 2316)',
    shortDesc:
      'Official TRAIN Law graduated withholding tax brackets, tax-exempt thresholds, and annual 2316 computation.',
    agency: 'Bureau of Internal Revenue (BIR)',
    sourceReference: 'RA 10963 (TRAIN Law) / BIR RR No. 11-2018 (2023+ Table)',
    sourceUrl: 'https://www.bir.gov.ph/withholding-tax',
    regionScope: 'Nationwide (Applies to NCR)',
    isUpdatedForNcr: true,
    publishedDate: '2023-01-01',
    effectiveDate: '2023-01-01',
    lastVerifiedBy: 'ADM-001',
    lastVerifiedAt: '2026-12-01',
    easySummary: {
      headline:
        'Taxable income up to ₱10,417 per payday (₱250,000/year) pays ₱0.00 withholding tax.',
      plainExplanation:
        'Withholding tax is only computed AFTER subtracting employee SSS, PhilHealth, and Pag-IBIG contributions and non-taxable de minimis benefits. If the remaining semi-monthly taxable pay is ₱10,417 or less—or if the employee is a Minimum Wage Earner—tax is zero.',
      keyTakeaways: [
        'Employee shares of SSS, PhilHealth, and Pag-IBIG are deducted BEFORE computing taxable income.',
        '0% tax applies to annual taxable income ≤ ₱250,000 (≤ ₱10,417 semi-monthly / ≤ ₱20,833 monthly).',
        '13th-month pay and other bonuses are tax-exempt up to ₱90,000 per calendar year.',
        'Form 1601-C is remitted monthly; Form 2316 summarizes annual compensation & tax withheld per employee.',
      ],
      metrics: [
        {
          label: 'Zero-Tax Semi-Monthly',
          value: '≤ ₱10,417',
          helper: '₱0.00 withholding tax',
        },
        {
          label: 'Entry Tax Bracket',
          value: '15%',
          helper: 'On excess over ₱10,417 up to ₱16,666',
        },
        {
          label: '13th-Month Exemption',
          value: '₱90,000 / yr',
          helper: 'Combined statutory bonus ceiling',
        },
      ],
    },
    computationRows: [
      {
        category: 'Bracket 1 (Tax-Exempt)',
        basis: 'Semi-monthly ≤ ₱10,417',
        formulaOrRate: '₱0.00 + 0%',
        computedAmount: '₱0.00',
        notes: 'Also covers all NCR Minimum Wage Earners',
      },
      {
        category: 'Bracket 2',
        basis: '₱10,417 – ₱16,666',
        formulaOrRate: '₱0.00 + 15% over ₱10,417',
        computedAmount: 'Up to ₱937.35 / payday',
        notes: 'Most supervisory & mid-level staff',
      },
      {
        category: 'Bracket 3',
        basis: '₱16,667 – ₱33,332',
        formulaOrRate: '₱937.50 + 20% over ₱16,667',
        computedAmount: '₱937.50 – ₱4,270.50 / payday',
        notes: 'Senior & managerial roles',
      },
      {
        category: 'Bracket 4',
        basis: '₱33,333 – ₱83,332',
        formulaOrRate: '₱4,270.70 + 25% over ₱33,333',
        computedAmount: '₱4,270.70 – ₱16,770.45 / payday',
        notes: 'Department heads & executives',
      },
      {
        category: 'Brackets 5 & 6',
        basis: '₱83,333 and above',
        formulaOrRate: '30% (up to ₱333,332) / 35% above',
        computedAmount: 'Graduated per TRAIN 2023 table',
        notes: 'Top statutory compensation brackets',
      },
    ],
    workedExample: {
      title: 'Sample NCR Supervisor (₱20,000.00 semi-monthly gross)',
      steps: [
        'Subtract Statutory EE Shares: ₱20,000.00 − (₱875 SSS + ₱500 PhilHealth + ₱100 Pag-IBIG) = ₱18,525.00 taxable',
        'Bracket 3 applies (₱16,667 – ₱33,332): ₱937.50 + 20% × (₱18,525.00 − ₱16,667.00)',
        'Excess tax: 20% × ₱1,858.00 = ₱371.60 → Total Tax = ₱937.50 + ₱371.60',
      ],
      resultLabel: 'Semi-Monthly Withholding Tax (1601-C)',
      resultValue: '₱1,309.10',
    },
  },
  {
    id: 'sss-contributions',
    title: 'SSS & Employees’ Compensation (EC) Schedule',
    shortDesc:
      'Official 2025–2026 15% SSS contribution table, Monthly Salary Credit (MSC) caps, WISP, and employer EC fee.',
    agency: 'Social Security System (SSS)',
    sourceReference: 'RA 11199 / SSS Circular No. 2024-006 (2025 Schedule)',
    sourceUrl: 'https://www.sss.gov.ph/sss-contribution-table/',
    regionScope: 'Nationwide (Applies to NCR)',
    isUpdatedForNcr: true,
    publishedDate: '2024-12-19',
    effectiveDate: '2025-01-01',
    lastVerifiedBy: 'ADM-001',
    lastVerifiedAt: '2026-12-01',
    easySummary: {
      headline:
        'Total SSS rate is 15% of Monthly Salary Credit (5% Employee, 10% Employer) plus ₱10–₱30 Employer EC.',
      plainExplanation:
        'Under the final tranche of RA 11199 effective January 2025, SSS takes 5% from the employee and 10% from the employer based on the employee’s Monthly Salary Credit (MSC), capped at ₱35,000/month. The employer also pays a small Employees’ Compensation (EC) fee.',
      keyTakeaways: [
        'Employee share is 5% of MSC (capped at ₱1,750/month or ₱875.00 per semi-monthly payday).',
        'Employer share is 10% of MSC (capped at ₱3,500/month) plus ₱10 (MSC < ₱15k) or ₱30 (MSC ≥ ₱15k) EC fee.',
        'Minimum MSC is ₱5,000/month and maximum total MSC (Regular SS + Mandatory Provident Fund WISP) is ₱35,000/month.',
        'For an NCR minimum wage earner (~₱16,824/mo → ₱17,000 MSC), EE share is ₱850/mo (₱425/payday).',
      ],
      metrics: [
        {
          label: 'Total SSS Rate',
          value: '15% of MSC',
          helper: '5% Employee / 10% Employer',
        },
        {
          label: 'MSC Floor – Cap',
          value: '₱5k – ₱35k',
          helper: 'Includes Regular SS + WISP',
        },
        {
          label: 'Max EE Semi-Monthly',
          value: '₱875.00',
          helper: '50/50 split of ₱1,750/mo cap',
        },
      ],
    },
    computationRows: [
      {
        category: 'Regular SS (MSC ₱5,000 – ₱20,000)',
        basis: 'Monthly Salary Credit bracket',
        formulaOrRate: '5% EE + 10% ER',
        computedAmount: '₱250 – ₱1,000 EE / mo',
        notes: 'Applies to basic monthly compensation up to ₱20k',
      },
      {
        category: 'WISP Mandatory Provident Fund',
        basis: 'MSC excess above ₱20,000 up to ₱35,000',
        formulaOrRate: '5% EE + 10% ER',
        computedAmount: 'Up to +₱750 EE / mo',
        notes: 'Automatically bundled into total SSS remittance',
      },
      {
        category: 'Employees’ Compensation (EC)',
        basis: 'Employer-only statutory fee',
        formulaOrRate: '₱10 (< ₱15k MSC) or ₱30 (≥ ₱15k MSC)',
        computedAmount: '₱10.00 or ₱30.00 / mo (ER only)',
        notes: 'Never deducted from employee salary',
      },
      {
        category: 'NCR Min-Wage Reference (₱17,000 MSC)',
        basis: '₱645/day × 26 days ≈ ₱16,770/mo',
        formulaOrRate: '5% EE / 10% ER + ₱30 EC',
        computedAmount: '₱850 EE + ₱1,730 ER / mo',
        notes: '₱425.00 EE per semi-monthly payday (50/50 split)',
      },
    ],
    workedExample: {
      title: 'Sample NCR Worker at ₱17,000 Monthly Salary Credit (MSC)',
      steps: [
        'Employee Share (Monthly): ₱17,000 × 5% = ₱850.00 (₱425.00 per semi-monthly cutoff)',
        'Employer Share (Monthly): ₱17,000 × 10% = ₱1,700.00 + ₱30.00 EC = ₱1,730.00',
        'Total Monthly SSS Remittance (EE + ER + EC): ₱850.00 + ₱1,730.00',
      ],
      resultLabel: 'Total Monthly SSS Remittance',
      resultValue: '₱2,580.00',
    },
  },
  {
    id: 'philhealth-pagibig',
    title: 'PhilHealth & Pag-IBIG (HDMF) Statutory Fees',
    shortDesc:
      'Official PhilHealth 5% premium bounds and Pag-IBIG ₱10,000 MFS cap computations split by employee and employer.',
    agency: 'PhilHealth & Pag-IBIG Fund (HDMF)',
    sourceReference: 'PhilHealth Cir. 2023-0016 & HDMF Cir. No. 460',
    sourceUrl: 'https://www.philhealth.gov.ph/partners/employers/',
    regionScope: 'Nationwide (Applies to NCR)',
    isUpdatedForNcr: true,
    publishedDate: '2024-02-01',
    effectiveDate: '2024-02-01',
    lastVerifiedBy: 'ADM-001',
    lastVerifiedAt: '2026-12-01',
    easySummary: {
      headline:
        'PhilHealth is 5% of monthly basic pay (2.5% each) and Pag-IBIG is capped at ₱200/month each.',
      plainExplanation:
        'Both PhilHealth and Pag-IBIG are shared equally 50/50 between the employee and employer. PhilHealth applies a 5% total rate bounded between ₱10,000 and ₱100,000 basic monthly salary, while Pag-IBIG applies 2% each capped at a ₱10,000 Monthly Fund Salary (max ₱200/month per side).',
      keyTakeaways: [
        'PhilHealth: 2.5% employee + 2.5% employer of monthly basic pay (min ₱500 total/mo, max ₱5,000 total/mo).',
        'Pag-IBIG (HDMF): 2% employee + 2% employer on up to ₱10,000 MFS — capped at ₱200/mo EE (₱100/payday) + ₱200/mo ER.',
        'For an NCR minimum wage earner (~₱16,823.75/mo), PhilHealth EE is ₱420.59/mo and Pag-IBIG EE is ₱200.00/mo.',
        'Both employee shares are tax-deductible before calculating BIR withholding tax.',
      ],
      metrics: [
        {
          label: 'PhilHealth Rate',
          value: '5.0% Total',
          helper: '2.5% EE / 2.5% ER (₱10k–₱100k)',
        },
        {
          label: 'Pag-IBIG Cap (EE)',
          value: '₱200.00 / mo',
          helper: '₱100.00 per semi-monthly payday',
        },
        {
          label: 'Pag-IBIG Cap (ER)',
          value: '₱200.00 / mo',
          helper: '2% of ₱10,000 MFS cap',
        },
      ],
    },
    computationRows: [
      {
        category: 'PhilHealth Floor (≤ ₱10,000/mo)',
        basis: 'Monthly Basic Salary',
        formulaOrRate: '₱500.00 fixed total',
        computedAmount: '₱250.00 EE + ₱250.00 ER / mo',
        notes: 'Applies to basic salaries at or below ₱10,000',
      },
      {
        category: 'PhilHealth Standard (₱10k – ₱100k)',
        basis: 'Monthly Basic Salary',
        formulaOrRate: '2.5% EE + 2.5% ER',
        computedAmount: '₱250 – ₱2,500 EE / mo',
        notes: 'Split 50/50 across semi-monthly paydays',
      },
      {
        category: 'PhilHealth Ceiling (≥ ₱100,000/mo)',
        basis: 'Monthly Basic Salary',
        formulaOrRate: '₱5,000.00 max total',
        computedAmount: '₱2,500.00 EE + ₱2,500.00 ER / mo',
        notes: 'No additional premium above ₱100k basic pay',
      },
      {
        category: 'Pag-IBIG / HDMF Contribution',
        basis: 'Monthly Fund Salary (capped at ₱10,000)',
        formulaOrRate: '2% EE + 2% ER (1% EE if ≤ ₱1,500)',
        computedAmount: '₱200.00 EE + ₱200.00 ER / mo max',
        notes: 'Effective Feb 2024 under HDMF Circular 460',
      },
    ],
    workedExample: {
      title: 'Sample NCR Non-Agri Minimum Wage Earner (₱16,823.75/mo)',
      steps: [
        'PhilHealth Monthly Total: ₱16,823.75 × 5% = ₱841.19 (₱420.59 EE + ₱420.60 ER)',
        'Pag-IBIG Monthly Total: ₱10,000 MFS cap × 2% each = ₱200.00 EE + ₱200.00 ER',
        'Employee Combined Semi-Monthly Deduction: (₱420.59 + ₱200.00) ÷ 2',
      ],
      resultLabel: 'Employee Semi-Monthly (PhilHealth + Pag-IBIG)',
      resultValue: '₱310.30',
    },
  },
];

function dispatchSourcesChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFICIAL_SOURCES_EVENT));
  }
}

export function loadOfficialReportSources(): OfficialReportSource[] {
  if (typeof window === 'undefined') return DEFAULT_OFFICIAL_REPORT_SOURCES;
  try {
    const raw = window.localStorage.getItem(SOURCES_STORAGE_KEY);
    if (!raw) return DEFAULT_OFFICIAL_REPORT_SOURCES;
    const parsed = JSON.parse(raw) as OfficialReportSource[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_OFFICIAL_REPORT_SOURCES;
    }
    // Ensure all default reports exist even if new ones are added later
    const byId = new Map(parsed.map((item) => [item.id, item]));
    return DEFAULT_OFFICIAL_REPORT_SOURCES.map(
      (def) => byId.get(def.id) ?? def,
    );
  } catch {
    return DEFAULT_OFFICIAL_REPORT_SOURCES;
  }
}

export function saveOfficialReportSources(sources: OfficialReportSource[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify(sources));
    dispatchSourcesChanged();
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSourceUpdateRequests(): SourceUpdateRequest[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(REQUESTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SourceUpdateRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSourceUpdateRequests(requests: SourceUpdateRequest[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REQUESTS_STORAGE_KEY, JSON.stringify(requests));
    dispatchSourcesChanged();
  } catch {
    // Ignore storage quota errors
  }
}

export function submitSourceUpdateRequest(input: {
  report: OfficialReportSource;
  requestedByCode: string;
  requestedByRole: StaffRole;
  proposedSourceReference: string;
  proposedAgency: string;
  proposedSourceUrl: string;
  proposedPublishedDate: string;
  proposedEffectiveDate: string;
  proposedIsUpdatedForNcr: boolean;
  proposedSummaryNote: string;
  reason: string;
}): SourceUpdateRequest {
  const newReq: SourceUpdateRequest = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `src-req-${Date.now()}`,
    reportId: input.report.id,
    reportTitle: input.report.title,
    requestedByCode: input.requestedByCode,
    requestedByRole: input.requestedByRole,
    requestedAt: new Date().toISOString(),
    status: 'PENDING',
    currentSourceReference: input.report.sourceReference,
    currentPublishedDate: input.report.publishedDate,
    proposedSourceReference: input.proposedSourceReference.trim(),
    proposedAgency: input.proposedAgency.trim(),
    proposedSourceUrl: input.proposedSourceUrl.trim(),
    proposedPublishedDate: input.proposedPublishedDate,
    proposedEffectiveDate: input.proposedEffectiveDate,
    proposedIsUpdatedForNcr: input.proposedIsUpdatedForNcr,
    proposedSummaryNote: input.proposedSummaryNote.trim(),
    reason: input.reason.trim(),
  };

  const existing = loadSourceUpdateRequests();
  saveSourceUpdateRequests([newReq, ...existing]);
  return newReq;
}

export function reviewSourceUpdateRequest(
  requestId: string,
  decision: 'APPROVED' | 'REJECTED',
  reviewerCode: string,
  remarks?: string,
): {
  updatedRequest: SourceUpdateRequest | null;
  sources: OfficialReportSource[];
  requests: SourceUpdateRequest[];
} {
  const requests = loadSourceUpdateRequests();
  const target = requests.find((r) => r.id === requestId);
  if (!target) {
    return {
      updatedRequest: null,
      sources: loadOfficialReportSources(),
      requests,
    };
  }

  const reviewedAt = new Date().toISOString();
  const updatedRequest: SourceUpdateRequest = {
    ...target,
    status: decision,
    reviewedByCode: reviewerCode,
    reviewedAt,
    reviewRemarks:
      remarks?.trim() ||
      (decision === 'APPROVED'
        ? 'Verified and approved by Admin.'
        : 'Rejected by Admin.'),
  };

  const nextRequests = requests.map((r) =>
    r.id === requestId ? updatedRequest : r,
  );

  let nextSources = loadOfficialReportSources();
  if (decision === 'APPROVED') {
    nextSources = nextSources.map((src) => {
      if (src.id !== target.reportId) return src;
      const updatedTakeaways = target.proposedSummaryNote
        ? [
            `Latest NCR Source Update (${target.proposedPublishedDate}): ${target.proposedSummaryNote}`,
            ...src.easySummary.keyTakeaways.slice(0, 3),
          ]
        : src.easySummary.keyTakeaways;
      return {
        ...src,
        sourceReference: target.proposedSourceReference || src.sourceReference,
        agency: target.proposedAgency || src.agency,
        sourceUrl: target.proposedSourceUrl || src.sourceUrl,
        publishedDate: target.proposedPublishedDate || src.publishedDate,
        effectiveDate: target.proposedEffectiveDate || src.effectiveDate,
        isUpdatedForNcr: target.proposedIsUpdatedForNcr,
        lastVerifiedBy: reviewerCode,
        lastVerifiedAt: reviewedAt.slice(0, 10),
        easySummary: {
          ...src.easySummary,
          headline: target.proposedSummaryNote || src.easySummary.headline,
          keyTakeaways: updatedTakeaways,
        },
      };
    });
    saveOfficialReportSources(nextSources);
  }

  saveSourceUpdateRequests(nextRequests);
  return {
    updatedRequest,
    sources: nextSources,
    requests: nextRequests,
  };
}

export function formatReadableDate(isoDate: string): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

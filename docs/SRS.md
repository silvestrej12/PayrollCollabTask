# SOFTWARE REQUIREMENTS SPECIFICATION (SRS)
## Small Business Payroll and Basic Accounting Management System

**Version:** 1.2 (Multi-Branch & 5-Role Alignment)  
**Project Type:** Web-Based Business Management Application  
**Initial Market:** Philippines  
**Target Users:** Small Businesses  
**Proposed Technology:** React, TypeScript, Node.js, NestJS, PostgreSQL, Prisma ORM  
**Initial Payroll Frequency:** Semi-monthly

---

# 1. Project Overview

## 1.1 Project Description

The proposed system is a web-based Payroll and Basic Accounting Management System designed to automate employee attendance tracking, salary computation, statutory deductions, payroll processing, and basic payroll-related accounting operations for small businesses in the Philippines.

The system aims to minimize manual payroll processing, improve computational accuracy, maintain employee compensation records, and assist employers in complying with applicable Philippine labor and taxation regulations.

The application will provide separate interfaces for administrators, payroll personnel, supervisors, and employees, with access permissions determined by their assigned roles. All staff members—regardless of role—have access to personal attendance and self-service features, including clocking in and clocking out, viewing their own attendance history and payslips, and submitting attendance correction requests.

## 1.2 Project Objectives

The system shall:

1. Automate employee attendance recording through a web-based interface for all staff members.
2. Calculate employee compensation based on recorded working hours and applicable salary arrangements.
3. Implement configurable Philippine labor regulations, including minimum wage, overtime, night shift differential, rest-day premiums, and holiday compensation.
4. Calculate applicable statutory deductions and withholding taxes.
5. Generate payroll summaries and employee payslips.
6. Maintain payroll-related financial records through basic double-entry accounting.
7. Provide an audit trail for payroll adjustments, approvals, and financial transactions.
8. Reduce administrative workload and manual encoding errors.

## 1.3 Project Scope

The system will focus on payroll and basic accounting functions.

**Included:**
- Employee information management
- Employee scheduling
- Web-based attendance (for all staff roles)
- Attendance validation and correction
- Payroll calculation
- Minimum wage compliance
- Overtime and night shift differential
- Holiday and rest-day compensation
- Statutory deductions and withholding tax
- 13th-month pay computation
- Payslip generation
- Payroll-related journal entries
- Payroll expense and liability reports
- User management and audit logs

**Excluded from the initial release:**
- Inventory management
- Sales and purchasing management
- Full accounts receivable and payable management
- Full general ledger for non-payroll transactions
- Direct banking integrations
- Biometric hardware integration
- Automated filing and submission of government returns
- Multi-company consolidation

---

# 2. User Roles and Permissions

All five staff roles (**Owner**, **Accountant**, **Payroll Officer**, **Branch Manager**, and **Employee**) inherit baseline **personal attendance and self-service** capabilities:
- Clock in and clock out.
- View personal employee information, current attendance status, and attendance history.
- Submit personal attendance correction, overtime, and leave requests.
- View personal payslips and payroll breakdowns.

### Mandatory Role & System Guardrails
1. **Branch Manager:** Strictly scoped to `home_branch_id` (cannot view or modify staff, attendance, or payroll of other branches).
2. **Employee:** Strictly scoped to own `user_id` (cannot view anyone else's attendance or pay).
3. **Accountant:** Blocked from editing attendance records or adjustments.
4. **Owner:** Blocked from editing any `APPROVED` or `FINALIZED` payroll (changes require an adjustment-in-next-payroll or reversal flow).
5. **Maker-Checker (Payroll Officer):** Blocked from approving a payroll where `prepared_by === current_user_id`.
6. **No Self-Approval & Balanced Books:** No user may approve their own attendance/OT/leave request; the system blocks payroll approval if Journal Entry debits ≠ credits and prevents duplicate payroll runs for the same employee and cutoff.

## 2.1 Owner

Responsibilities:
- Manage business settings, branches, and user accounts/roles.
- Review company-wide and branch reports, payroll summaries, and audit logs.
- View locked `APPROVED`/`FINALIZED` payrolls (editing approved payroll is blocked).
- Clock in and clock out, view personal attendance history and payslips, and submit personal attendance/leave requests (self-approval prohibited).

## 2.2 Accountant

Responsibilities:
- Review and approve prepared payroll runs (maker-checker separation from Payroll Officer).
- Manage effective-dated rate tables (SSS, PhilHealth, Pag-IBIG, BIR, Minimum Wage, Holidays) and Chart of Accounts.
- Verify balanced auto-generated Journal Entries, record payments, and export financial/BIR reports.
- Explicitly blocked from editing attendance records.
- Clock in and clock out, view personal attendance history and payslips, and submit personal attendance/leave requests (self-approval prohibited).

## 2.3 Payroll Officer

Responsibilities:
- Review approved attendance, overtime, and leave summaries.
- Prepare and compute payroll runs (single branch or all branches), validate warnings (below minimum wage, negative net pay), and submit for Accountant approval.
- Generate payslips and payroll summaries.
- Blocked from approving any payroll they prepared (`prepared_by === current_user_id`).
- Clock in and clock out, view personal attendance history and payslips, and submit personal attendance/leave requests (self-approval prohibited).

## 2.4 Branch Manager

Responsibilities:
- Manage and monitor attendance, overtime, and leave requests strictly within their assigned `home_branch_id`.
- Perform manager attendance corrections with mandatory reason and audit trail (self-approval prohibited).
- Clock in and clock out, view personal attendance history and payslips, and submit personal attendance/leave requests (approved by another authorized approver).

## 2.5 Employee

Responsibilities:
- Access personal employee information (strictly scoped to own `user_id`).
- Clock in and clock out.
- View attendance history, leave balances, personal payslips, and payroll breakdowns.
- Submit attendance correction, overtime, and leave requests.

---

# 3. Functional Requirements

## 3.1 Employee Management

The system shall allow authorized users to create, update, view, and deactivate employee records.

Employee information shall include:

- Employee identification number
- Full name
- Contact information
- Address
- Employment date
- Employment status
- Department
- Position
- Employment classification
- Salary type
- Basic salary or wage rate
- Work schedule
- Applicable benefits and deductions

The system shall maintain historical salary records to preserve the accuracy of previously processed payrolls.

## 3.2 Web-Based Attendance Management

The system shall provide an authenticated web-based attendance interface accessible through desktop and mobile browsers for all staff members.

### Staff self-service functions (all roles: Administrator, Payroll Officer, Supervisor, Employee)

- Clock in.
- Clock out.
- View current attendance status.
- View recorded working hours.
- View attendance history.
- Submit correction requests.
- Provide explanations for missing attendance records.

### Administrative functions

- View employee attendance.
- Configure employee schedules.
- Monitor incomplete attendance records.
- Review late arrivals and undertime.
- Review overtime records.
- Approve attendance adjustments (excluding one's own records).
- Generate attendance reports.

### Attendance processing

The system shall:

1. Generate timestamps using the backend server.
2. Store timestamps using a consistent time standard and display them in Philippine Standard Time (`Asia/Manila`).
3. Record the staff member and attendance event.
4. Prevent duplicate attendance events where appropriate.
5. Detect missing time-in and time-out records.
6. Calculate actual compensable working hours.
7. Separate regular hours from overtime and qualifying night hours.
8. Preserve original attendance logs.
9. Record adjustments separately with the identity of the approving user.
10. Enforce segregation of duties by prohibiting any user from approving their own attendance correction requests.

The system shall not automatically classify an incomplete attendance record as a completed workday.

## 3.3 Work Schedule Management

The system shall support configurable employee work schedules.

Schedule information shall include:

- Scheduled start time
- Scheduled end time
- Meal break duration
- Rest-day schedule
- Shift classification
- Applicable overnight shift settings

The system shall support overnight shifts crossing midnight.

Example:

| Schedule | Time |
|---|---|
| Start | 10:00 PM |
| End | 7:00 AM |
| Meal break | 1 hour |
| Scheduled working hours | 8 hours |

The system shall calculate night differential only for qualifying hours actually worked between 10:00 PM and 6:00 AM.

## 3.4 Payroll Management

The system shall calculate employee payroll based on approved attendance, salary records, applicable labor rules, and authorized compensation adjustments.

### Earnings

- Basic salary
- Regular hourly pay
- Overtime pay
- Night shift differential
- Rest-day premium
- Special non-working holiday pay
- Regular holiday pay
- Allowances
- Bonuses
- Other authorized earnings

### Deductions

- SSS employee contribution
- PhilHealth employee contribution
- Pag-IBIG employee contribution
- Withholding tax
- Cash advances
- Authorized company deductions
- Other applicable deductions

The system shall distinguish employee deductions from employer contributions.

## 3.5 Philippine Labor Compliance Engine

The system shall implement configurable labor rules based on applicable Philippine regulations.

### A. Normal working hours

For covered employees, the normal working hours shall not exceed eight hours per day.

The system shall:
- Calculate compensable working hours.
- Exclude qualifying unpaid meal periods.
- Include compensable short rest periods.
- Identify work beyond eight hours.
- Prevent undertime from being offset against overtime on another day.

### B. Meal periods

The system shall recognize the general requirement of at least 60 minutes for regular meal periods, subject to applicable rules and exceptions.

### C. Weekly rest periods

The system shall monitor the requirement for at least 24 consecutive hours of rest after six consecutive normal workdays, subject to applicable legal provisions.

### D. Overtime compensation

For ordinary working days, overtime shall be calculated using at least 125% of the applicable regular hourly rate.

For overtime on a holiday or rest day, the applicable first-eight-hour premium rate shall be increased by at least 30%.

### E. Night shift differential

For covered employees, work performed between 10:00 PM and 6:00 AM shall receive at least 10% additional compensation based on the applicable regular wage for each qualifying hour.

The system shall:

- Identify qualifying night hours.
- Calculate night shift differential separately.
- Support overnight shifts.
- Account for overlapping overtime and night work.
- Apply employee eligibility rules.
- Support more favorable company policies.

### F. Rest-day compensation

For work performed on a scheduled rest day, the system shall apply at least 130% of the regular wage for the first eight hours, subject to applicable coverage and rules.

### G. Holiday compensation

The system shall maintain a configurable holiday calendar.

It shall distinguish:
- Regular holidays
- Special non-working days
- Special working days, where applicable
- Holidays coinciding with scheduled rest days

The applicable statutory multipliers shall be determined by holiday classification and work circumstances.

### H. Service incentive leave

The system shall maintain service incentive leave eligibility and balances, including applicable statutory exceptions.

### I. Thirteenth-month pay

The system shall calculate 13th-month pay based on qualifying basic salary earned during the calendar year.

General computation:

13th-month pay = Total qualifying basic salary earned during the calendar year / 12

The system shall support year-end computation and separation-related calculations where applicable.

---

# 4. Minimum Wage Management

The system shall maintain regional minimum wage information based on applicable NWPC regional wage orders.

Each wage record shall include:

- Wage order reference
- Region
- Geographical classification
- Industry or sector applicability, where relevant
- Daily minimum wage
- Effective date
- Superseding wage order
- Source publication
- Verification date

The system shall validate applicable employee wage rates against the minimum wage requirements.

### Initial configuration example

For a business located in Consolacion, Cebu:

**Region VII – Central Visayas**

Wage Order ROVII-27:
- Class A: ₱582 per day
- Class B: ₱542 per day
- Effective October 14, 2026

Consolacion is classified under Class A.

These values shall be stored as configurable historical records and must not be hardcoded into the calculation engine.

The system shall also support legally applicable exemptions, including qualified BMBE exemptions, only after the necessary eligibility and documentation have been verified.

---

# 5. Taxation and Statutory Contributions

## 5.1 BIR Withholding Tax

The system shall calculate withholding tax on compensation using the applicable BIR withholding tax tables and procedures.

The calculation shall account for:

- Payroll frequency
- Taxable regular compensation
- Taxable supplementary compensation
- Mandatory employee contributions
- Non-taxable compensation
- Minimum wage earner exemptions
- Taxable 13th-month pay and other benefits exceeding the applicable ₱90,000 aggregate exclusion
- Annualized tax adjustments, where applicable

The system shall maintain effective-dated tax tables and support the applicable BIR reporting classifications.

## 5.2 Government Contributions

The system shall support configurable contribution schedules for:

- Social Security System (SSS)
- Philippine Health Insurance Corporation (PhilHealth)
- Home Development Mutual Fund (Pag-IBIG)

Employee and employer contributions shall be stored separately.

Contribution schedules shall be versioned according to their effective dates and official publications.

## 5.3 BIR Reporting Support

The system shall provide payroll information suitable for preparing relevant tax reports, including:

- BIR Form 1601-C
- BIR Form 2316
- Annual compensation and withholding tax summaries

The initial release shall support report preparation and export rather than automatic filing.

---

# 6. Basic Accounting Management

The accounting component shall focus exclusively on payroll-related financial transactions.

## 6.1 Chart of Accounts

The system shall provide a configurable chart of accounts.

Suggested accounts:

**Assets**
- Cash in Bank
- Cash on Hand

**Liabilities**
- Salaries Payable
- SSS Payable
- PhilHealth Payable
- Pag-IBIG Payable
- Withholding Tax Payable

**Expenses**
- Salaries Expense
- Overtime Expense
- Night Differential Expense
- Holiday Pay Expense
- Employer Contributions Expense

## 6.2 Journal Entries

The system shall generate balanced journal entries from finalized payroll transactions.

Example:

| Account | Debit | Credit |
|---|---:|---:|
| Salaries Expense | ₱100,000 | |
| Employer Contributions Expense | ₱8,000 | |
| Employee Deductions Payable | | ₱10,000 |
| Employer Contributions Payable | | ₱8,000 |
| Salaries Payable | | ₱90,000 |
| **Total** | **₱108,000** | **₱108,000** |

This is an illustrative transaction. Actual accounting entries shall distinguish the individual deduction and contribution liabilities.

## 6.3 Payroll Payment Recording

The system shall allow authorized users to record salary payments.

Payment records shall contain:

- Payroll reference
- Employee reference
- Payment date
- Payment method
- Amount paid
- Payment status
- Transaction reference

The system shall distinguish finalized payroll from actually paid payroll.

## 6.4 Financial Reports

The system shall generate:

- Payroll expense summary
- Employee salary summary
- Deduction summary
- Employer contribution summary
- Outstanding salary liabilities
- Payroll payment history
- Payroll journal entries

---

# 7. Payroll Processing Workflow

The system shall follow this general workflow:

1. Register employee information.
2. Configure salary and employment arrangements.
3. Assign work schedules.
4. Collect attendance through the web application.
5. Validate and approve attendance.
6. Create the payroll period.
7. Retrieve approved attendance.
8. Calculate regular compensation.
9. Calculate overtime and night shift differential.
10. Apply rest-day and holiday premiums.
11. Validate applicable minimum wage requirements.
12. Calculate statutory contributions and withholding tax.
13. Calculate net pay.
14. Submit payroll for administrative review.
15. Approve and finalize payroll.
16. Generate payslips and accounting entries.
17. Record salary payments.
18. Generate payroll and financial reports.

Finalized payroll records shall not be directly overwritten. Corrections shall be processed through authorized adjustment or reversal transactions.

---

# 8. Database Requirements

The system shall use PostgreSQL as its primary relational database.

Proposed database entities:

| Category | Tables |
|---|---|
| Authentication | users, roles, permissions |
| Employees | employees, departments, positions, employment_contracts |
| Compensation | salary_history, allowances |
| Attendance | work_schedules, attendance_events, attendance_records, attendance_adjustments, attendance_approvals |
| Payroll | payroll_periods, payroll, payroll_items, payroll_deductions, payslips |
| Compliance | wage_orders, minimum_wage_rates, labor_rules, holiday_calendar, tax_tables, contribution_tables |
| Accounting | chart_of_accounts, journal_entries, journal_entry_lines |
| Payments | payment_records |
| Auditing | audit_logs |

### Important database principles

- Use primary and foreign keys.
- Preserve historical compensation and regulatory rates.
- Store timestamps consistently.
- Use decimal data types for monetary values.
- Use transactions for payroll finalization and journal generation.
- Prevent duplicate payroll processing for the same employee and period.
- Preserve audit records.
- Separate raw attendance data from processed attendance summaries.

---

# 9. Non-Functional Requirements

## 9.1 Security

- Password hashing using a secure algorithm.
- Role-based access control.
- Secure session management.
- Protection against unauthorized payroll access.
- Validation of all submitted data.
- Audit logging for sensitive operations.
- Encryption in transit and appropriate protection of stored sensitive information.

## 9.2 Accuracy

- Use decimal arithmetic for monetary calculations.
- Maintain explicit rounding policies.
- Use configurable legal calculation rules.
- Preserve historical payroll calculations.
- Provide detailed payroll computation breakdowns.

## 9.3 Performance

- Support concurrent employee attendance submissions.
- Process payroll for all registered employees without duplicate transactions.
- Support efficient attendance and payroll queries.

## 9.4 Privacy

The system shall comply with applicable Philippine Data Privacy Act requirements.

Employee personal information, salary information, attendance information, and government identifiers shall only be accessible to authorized personnel.

The application shall implement data retention, access controls, and appropriate privacy notices.

## 9.5 Availability and Recovery

- Regular database backups.
- Error logging and monitoring.
- Recovery procedures.
- Protection against partial payroll finalization.

---

# 10. Proposed Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React + TypeScript |
| Styling | Tailwind CSS |
| Backend | Node.js + NestJS |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | Secure session or JWT-based authentication |
| Background Jobs | BullMQ + Redis (optional) |
| Document Generation | PDF generation library |
| Deployment | Docker |

The application shall follow a modular monolithic architecture initially. Separate services and microservices are not necessary for the expected scale of a small business.

---

# 11. Development Phases

## Phase 1 – Project Foundation
- Project initialization
- Database configuration
- Authentication
- User roles and permissions

## Phase 2 – Employee Management
- Employee registration
- Employment information
- Salary history
- Work schedules

## Phase 3 – Attendance Management
- Web-based clock-in and clock-out for all staff roles
- Attendance event recording
- Attendance processing
- Attendance correction and approval (with self-approval prevention)

## Phase 4 – Payroll Calculation
- Basic salary calculation
- Minimum wage validation
- Overtime computation
- Night shift differential
- Holiday and rest-day premiums
- Deductions and contributions
- Withholding tax

## Phase 5 – Accounting
- Chart of accounts
- Journal entries
- Salary payment records
- Payroll financial reports

## Phase 6 – Finalization
- Payslip generation
- Audit trail
- Security testing
- Payroll calculation testing
- Deployment

---

# 12. Regulatory References

The system shall use official publications and guidance from the following authorities:

**Department of Labor and Employment (DOLE)**
- Philippine Labor Code, particularly Book III
- Working hours and rest periods
- Overtime and night shift differential
- Holiday and rest-day compensation
- Service incentive leave
- 13th-month pay, together with the applicable governing issuance

Official website: https://dole.gov.ph/

**National Wages and Productivity Commission (NWPC)**
- Regional wage orders
- Minimum wage schedules
- Wage classifications
- Wage order effectivity and exemptions

Official website: https://nwpc.dole.gov.ph/

**Bureau of Internal Revenue (BIR)**
- Withholding tax on compensation
- Taxable and non-taxable compensation
- Minimum wage earner tax exemptions
- 13th-month pay and other benefits
- Compensation tax reporting

Official website: https://www.bir.gov.ph/

Additional official references:
- Social Security System: https://www.sss.gov.ph/
- PhilHealth: https://www.philhealth.gov.ph/
- Pag-IBIG Fund: https://www.pagibigfund.gov.ph/
- National Privacy Commission: https://privacy.gov.ph/

All regulatory values and calculation rules must be verified against the latest applicable official publications before production deployment.

---

# 13. Expected Project Outcome

The completed application shall provide small businesses with a centralized system for managing employee attendance, payroll computation, statutory deductions, payslips, and payroll-related financial transactions.

The system shall reduce manual payroll processing, improve calculation consistency, maintain historical records, and provide an auditable foundation for small-business payroll administration.

**End of Specification**

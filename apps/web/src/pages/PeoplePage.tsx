import { useMemo, useState } from 'react';
import { STAFF_ROLE_LABELS, StaffRole } from '../types/auth';

interface StaffMember {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  role: StaffRole;
  branchId: string;
  branchName: string;
  dailyRate: number;
  hireDate: string;
  status: 'Active' | 'Inactive';
}

interface Branch {
  id: string;
  code: string;
  name: string;
  region: string;
  geoClass: string;
}

const INITIAL_BRANCHES: Branch[] = [
  {
    id: 'br-main',
    code: 'MAIN',
    name: 'Main Branch — Consolacion',
    region: 'Region VII - Central Visayas',
    geoClass: 'Class A (₱582/day min)',
  },
  {
    id: 'br-mandaue',
    code: 'MND',
    name: 'Mandaue Branch',
    region: 'Region VII - Central Visayas',
    geoClass: 'Class A (₱582/day min)',
  },
  {
    id: 'br-carcar',
    code: 'CCR',
    name: 'Carcar Branch',
    region: 'Region VII - Central Visayas',
    geoClass: 'Class B (₱542/day min)',
  },
];

const INITIAL_STAFF: StaffMember[] = [
  {
    id: 'u-1',
    employeeCode: 'EMP-001',
    name: 'Maria Clara Santos',
    email: 'owner@paylo.ph',
    role: 'OWNER',
    branchId: 'br-main',
    branchName: 'Main Branch — Consolacion',
    dailyRate: 1818.18,
    hireDate: '2026-01-01',
    status: 'Active',
  },
  {
    id: 'u-2',
    employeeCode: 'EMP-002',
    name: 'Elena Navarro',
    email: 'accountant@paylo.ph',
    role: 'ACCOUNTANT',
    branchId: 'br-main',
    branchName: 'Main Branch — Consolacion',
    dailyRate: 1500.0,
    hireDate: '2026-01-05',
    status: 'Active',
  },
  {
    id: 'u-3',
    employeeCode: 'EMP-003',
    name: 'Marco Villanueva',
    email: 'payroll@paylo.ph',
    role: 'PAYROLL_OFFICER',
    branchId: 'br-main',
    branchName: 'Main Branch — Consolacion',
    dailyRate: 1050.0,
    hireDate: '2026-01-10',
    status: 'Active',
  },
  {
    id: 'u-4',
    employeeCode: 'EMP-004',
    name: 'Liza Mendoza',
    email: 'manager.main@paylo.ph',
    role: 'BRANCH_MANAGER',
    branchId: 'br-main',
    branchName: 'Main Branch — Consolacion',
    dailyRate: 920.0,
    hireDate: '2026-01-12',
    status: 'Active',
  },
  {
    id: 'u-5',
    employeeCode: 'EMP-TEST',
    name: 'Juan Dela Cruz',
    email: 'test@paylo.ph',
    role: 'EMPLOYEE',
    branchId: 'br-main',
    branchName: 'Main Branch — Consolacion',
    dailyRate: 755.0,
    hireDate: '2026-01-15',
    status: 'Active',
  },
  {
    id: 'u-6',
    employeeCode: 'EMP-014',
    name: 'Jose Reyes',
    email: 'jose.reyes@paylo.ph',
    role: 'EMPLOYEE',
    branchId: 'br-mandaue',
    branchName: 'Mandaue Branch',
    dailyRate: 620.0,
    hireDate: '2026-02-01',
    status: 'Active',
  },
];

interface PeoplePageProps {
  activeRole: StaffRole;
  currentEmployeeCode: string;
  searchQuery: string;
}

export function PeoplePage({
  activeRole,
  currentEmployeeCode,
  searchQuery,
}: PeoplePageProps) {
  const [staff, setStaff] = useState<StaffMember[]>(INITIAL_STAFF);
  const [selectedBranch, setSelectedBranch] = useState<string>('ALL');
  const [showAddForm, setShowAddForm] = useState(false);

  // New staff form
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('EMPLOYEE');
  const [newBranchId, setNewBranchId] = useState('br-main');
  const [newDailyRate, setNewDailyRate] = useState('582');
  const [feedback, setFeedback] = useState<string | null>(null);

  const canManageStaff = activeRole === 'OWNER';
  const isBranchScoped = activeRole === 'BRANCH_MANAGER';
  const isSelfOnly = activeRole === 'EMPLOYEE';

  const visibleStaff = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return staff.filter((member) => {
      if (isSelfOnly && member.employeeCode !== currentEmployeeCode) {
        return false;
      }
      if (isBranchScoped && member.branchId !== 'br-main') {
        return false;
      }
      if (
        !isBranchScoped &&
        !isSelfOnly &&
        selectedBranch !== 'ALL' &&
        member.branchId !== selectedBranch
      ) {
        return false;
      }
      if (!query) return true;
      return (
        member.name.toLowerCase().includes(query) ||
        member.employeeCode.toLowerCase().includes(query) ||
        member.email.toLowerCase().includes(query) ||
        member.branchName.toLowerCase().includes(query)
      );
    });
  }, [staff, isSelfOnly, isBranchScoped, selectedBranch, searchQuery, currentEmployeeCode]);

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newName.trim() || !newEmail.trim()) return;

    const branch =
      INITIAL_BRANCHES.find((b) => b.id === newBranchId) ?? INITIAL_BRANCHES[0];

    const created: StaffMember = {
      id: crypto.randomUUID(),
      employeeCode: newCode.trim().toUpperCase(),
      name: newName.trim(),
      email: newEmail.trim().toLowerCase(),
      role: newRole,
      branchId: branch.id,
      branchName: branch.name,
      dailyRate: Number(newDailyRate) || 582,
      hireDate: new Date().toISOString().slice(0, 10),
      status: 'Active',
    };

    setStaff((prev) => [created, ...prev]);
    setFeedback(
      `Added ${created.name} (${created.employeeCode}) to ${branch.name}. Unique TOTP secret will be provisioned on first mobile sign-in.`,
    );
    setNewCode('');
    setNewName('');
    setNewEmail('');
    setShowAddForm(false);
  };

  const toggleStatus = (id: string) => {
    setStaff((prev) =>
      prev.map((member) =>
        member.id === id
          ? {
              ...member,
              status: member.status === 'Active' ? 'Inactive' : 'Active',
            }
          : member,
      ),
    );
  };

  return (
    <div className="space-y-7">
      {/* Branch Overview Strip */}
      {!isSelfOnly && (
        <section className="grid gap-5 md:grid-cols-3">
          {INITIAL_BRANCHES.filter(
            (b) => !isBranchScoped || b.id === 'br-main',
          ).map((branch) => {
            const count = staff.filter(
              (s) => s.branchId === branch.id && s.status === 'Active',
            ).length;
            const isSelected = selectedBranch === branch.id;
            return (
              <button
                key={branch.id}
                type="button"
                onClick={() =>
                  setSelectedBranch(isSelected ? 'ALL' : branch.id)
                }
                className={`rounded-card border p-6 text-left shadow-paylo transition ${
                  isSelected
                    ? 'border-royal bg-paid-bg/60'
                    : 'border-border bg-surface hover:border-royal/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-navy px-3 py-1 text-sm font-bold text-white">
                    {branch.code}
                  </span>
                  <span className="text-base font-bold tabular-nums text-royal">
                    {count} active staff
                  </span>
                </div>
                <h2 className="mt-3 text-lg font-bold text-ink">
                  {branch.name}
                </h2>
                <p className="mt-1 text-base text-muted">{branch.geoClass}</p>
              </button>
            );
          })}
        </section>
      )}

      {/* Staff Directory Card */}
      <section className="overflow-hidden rounded-card border border-border bg-surface shadow-paylo">
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <h2 className="text-xl font-bold text-ink">
              {isSelfOnly ? 'My staff profile' : 'Staff directory'}
            </h2>
            <p className="mt-1 text-base text-muted">
              {isBranchScoped
                ? 'Strictly scoped to your home branch (Main Branch — Consolacion).'
                : isSelfOnly
                  ? 'Viewing your personal employee record only.'
                  : 'All active and deactivated staff accounts across branches.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isBranchScoped && !isSelfOnly && selectedBranch !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedBranch('ALL')}
                className="h-11 rounded-btn border border-border bg-bg px-4 text-base font-semibold text-ink hover:bg-surface"
              >
                Show all branches
              </button>
            )}

            {canManageStaff && (
              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className="h-11 rounded-btn bg-violet px-5 text-base font-extrabold text-violet-ink transition hover:brightness-95"
              >
                {showAddForm ? 'Close form' : 'Add staff member'}
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className="mx-6 mb-5 rounded-input bg-paid-bg px-4 py-3 text-base font-semibold text-paid-fg">
            {feedback}
          </div>
        )}

        {showAddForm && canManageStaff && (
          <form
            onSubmit={handleAddStaff}
            className="mx-6 mb-6 grid gap-5 rounded-card border border-border bg-bg p-6 md:grid-cols-3"
          >
            <div>
              <label
                htmlFor="new-emp-code"
                className="block text-base font-bold text-ink"
              >
                Employee code
              </label>
              <input
                id="new-emp-code"
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="EMP-045"
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-surface px-4 text-base text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="new-emp-name"
                className="block text-base font-bold text-ink"
              >
                Full name
              </label>
              <input
                id="new-emp-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ana Lim"
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-surface px-4 text-base text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="new-emp-email"
                className="block text-base font-bold text-ink"
              >
                Staff email
              </label>
              <input
                id="new-emp-email"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="ana.lim@paylo.ph"
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-surface px-4 text-base text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="new-emp-role"
                className="block text-base font-bold text-ink"
              >
                Role
              </label>
              <select
                id="new-emp-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as StaffRole)}
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-surface px-4 text-base text-ink"
              >
                {(
                  [
                    'OWNER',
                    'ACCOUNTANT',
                    'PAYROLL_OFFICER',
                    'BRANCH_MANAGER',
                    'EMPLOYEE',
                  ] as StaffRole[]
                ).map((role) => (
                  <option key={role} value={role}>
                    {STAFF_ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-emp-branch"
                className="block text-base font-bold text-ink"
              >
                Home branch
              </label>
              <select
                id="new-emp-branch"
                value={newBranchId}
                onChange={(e) => setNewBranchId(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-surface px-4 text-base text-ink"
              >
                {INITIAL_BRANCHES.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-emp-rate"
                className="block text-base font-bold text-ink"
              >
                Daily rate (₱)
              </label>
              <input
                id="new-emp-rate"
                type="number"
                step="0.01"
                min="0"
                required
                value={newDailyRate}
                onChange={(e) => setNewDailyRate(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-input border border-border bg-surface px-4 text-base tabular-nums text-ink"
              />
            </div>

            <div className="flex justify-end md:col-span-3">
              <button
                type="submit"
                className="h-12 rounded-btn bg-navy px-6 text-base font-bold text-white hover:brightness-110"
              >
                Create staff account
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-y border-border bg-bg text-sm font-semibold text-muted">
                <th className="px-6 py-3.5">Employee</th>
                <th className="px-4 py-3.5">Role</th>
                <th className="px-4 py-3.5">Home branch</th>
                <th className="px-4 py-3.5 text-right">Daily rate</th>
                <th className="px-4 py-3.5">Status</th>
                {canManageStaff && (
                  <th className="px-6 py-3.5 text-right">Action</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-base">
              {visibleStaff.map((member) => (
                <tr key={member.id} className="hover:bg-bg/60">
                  <td className="px-6 py-4">
                    <p className="font-bold text-ink">{member.name}</p>
                    <p className="text-sm text-muted">
                      {member.employeeCode} &middot; {member.email}
                    </p>
                  </td>
                  <td className="px-4 py-4 font-medium text-ink">
                    {STAFF_ROLE_LABELS[member.role]}
                  </td>
                  <td className="px-4 py-4 text-muted">{member.branchName}</td>
                  <td className="px-4 py-4 text-right font-bold tabular-nums text-ink">
                    ₱{member.dailyRate.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex rounded-full px-3.5 py-1 text-sm font-bold ${
                        member.status === 'Active'
                          ? 'bg-paid-bg text-paid-fg'
                          : 'bg-error-bg text-error-fg'
                      }`}
                    >
                      {member.status}
                    </span>
                  </td>
                  {canManageStaff && (
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleStatus(member.id)}
                        className="font-bold text-royal hover:underline"
                      >
                        {member.status === 'Active' ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

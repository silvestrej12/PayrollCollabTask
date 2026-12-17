import type {
  AttendanceRecord,
  HolidayEntry,
  ScanPayload,
} from '../../types/payroll.ts';

const PH_HOLIDAYS_BY_MONTH_DAY: Record<string, string> = {
  '01-01': "New Year's Day",
  '04-09': 'Araw ng Kagitingan',
  '05-01': 'Labor Day',
  '06-12': 'Independence Day',
  '08-21': 'Ninoy Aquino Day',
  '11-01': "All Saints' Day",
  '11-30': 'Bonifacio Day',
  '12-25': 'Christmas Day',
  '12-30': 'Rizal Day',
};

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatMonthKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

export function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function getHolidaysForMonth(month: string): HolidayEntry[] {
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(monthNum)) {
    return [];
  }

  const holidays: HolidayEntry[] = [];
  const days = getDaysInMonth(year, monthNum - 1);

  for (let day = 1; day <= days; day += 1) {
    const mmdd = `${pad2(monthNum)}-${pad2(day)}`;
    const name = PH_HOLIDAYS_BY_MONTH_DAY[mmdd];
    if (name) {
      holidays.push({ date: `${yearStr}-${mmdd}`, name });
    }
  }

  // Ensure every month has at least one holiday so calendar holiday state is always testable.
  if (holidays.length === 0) {
    holidays.push({
      date: `${yearStr}-${pad2(monthNum)}-15`,
      name: 'Company Foundation Holiday',
    });
  }

  return holidays;
}

/**
 * Generates a realistic full month of attendance records with present days,
 * absent days, weekends (non-working), and holidays.
 */
export function generateRealisticMonthRecords(
  month: string,
  serverNow: Date,
): { records: AttendanceRecord[]; holidays: HolidayEntry[] } {
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(monthNum)) {
    return { records: [], holidays: [] };
  }

  const holidays = getHolidaysForMonth(month);
  const holidayDates = new Set(holidays.map((h) => h.date));
  const days = getDaysInMonth(year, monthNum - 1);
  const todayKey = formatDateKey(serverNow);
  const records: AttendanceRecord[] = [];

  let workdayCounter = 0;

  for (let day = 1; day <= days; day += 1) {
    const dateObj = new Date(year, monthNum - 1, day);
    const dayOfWeek = dateObj.getDay();
    const dateKey = `${yearStr}-${pad2(monthNum)}-${pad2(day)}`;

    // Weekends and holidays have no workday attendance record by default.
    if (dayOfWeek === 0 || dayOfWeek === 6 || holidayDates.has(dateKey)) {
      continue;
    }

    // Leave future dates unrecorded (and today unrecorded until scanned, unless past).
    if (dateKey >= todayKey) {
      continue;
    }

    workdayCounter += 1;
    // Mark every 7th workday as absent so both present and absent states are represented.
    if (workdayCounter % 7 === 0) {
      records.push({
        date: dateKey,
        status: 'absent',
        timeIn: null,
        timeOut: null,
      });
      continue;
    }

    // Realistic Manila shift: 08:50-09:04 in, 18:01-18:16 out (+08:00).
    const inMinute = 50 + (day % 10);
    const inHour = inMinute >= 60 ? 9 : 8;
    const normalizedInMin = inMinute % 60;
    const outMinute = 1 + (day % 15);

    records.push({
      date: dateKey,
      status: 'present',
      timeIn: `${dateKey}T${pad2(inHour)}:${pad2(normalizedInMin)}:00+08:00`,
      timeOut: `${dateKey}T18:${pad2(outMinute)}:00+08:00`,
    });
  }

  return { records, holidays };
}

export function createTestQrPayload(options?: {
  expired?: boolean;
  siteId?: string;
  now?: Date;
}): ScanPayload {
  const now = options?.now ?? new Date();
  const offsetMs = options?.expired ? -5 * 60 * 1000 : 5 * 60 * 1000;
  const expiresAt = new Date(now.getTime() + offsetMs).toISOString();
  const randomPart = Math.random().toString(36).slice(2, 10).toUpperCase();

  return {
    siteId: options?.siteId ?? 'BRANCH-MAIN-01',
    token: `QR-${options?.expired ? 'EXP' : 'LIVE'}-${randomPart}`,
    expiresAt,
  };
}

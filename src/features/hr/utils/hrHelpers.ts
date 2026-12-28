import type {
  HrAttendanceLog,
  HrEmployee,
  HrLeaveRequest,
} from '../../../models/hrTypes';
import { getLocalTodayIso } from '../../../utils/dateUtils';

export const HR_DEPARTMENTS = [
  'Direksi & Manajemen',
  'Operasional & Manajemen',
  'Sales & Marketing',
  'Pengadaan (Procurement)',
  'Gudang & Logistik',
  'Finance & Accounting',
  'HR & GA',
  'IT & Sistem',
  'Umum & Administrasi',
] as const;

export const LEAVE_TYPE_LABELS: Record<HrLeaveRequest['leaveType'], string> = {
  CUTI_TAHUNAN: 'Cuti Tahunan',
  IZIN: 'Izin Pribadi',
  SAKIT: 'Sakit',
  CUTI_MELAHIRKAN: 'Cuti Melahirkan',
  CUTI_KHUSUS: 'Cuti Khusus',
};

export function buildNextEmployeeNik(
  existingNiks: string[],
  year = new Date().getFullYear()
): string {
  const prefix = `DQH-${year}-`;
  let maxSeq = 0;
  for (const nik of existingNiks) {
    if (nik && nik.startsWith(prefix)) {
      const seq = Number(nik.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function listWorkingDatesInRange(startDate: string, endDate: string): string[] {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];

  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    if (cursor.getUTCDay() !== 0) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/**
 * Counts working days (Mon–Sat minus Sun) between two YYYY-MM-DD dates inclusively.
 * Returns 0 if range is invalid or contains only Sundays.
 */
export function computeInclusiveWorkingDays(startDate: string, endDate: string): number {
  return listWorkingDatesInRange(startDate, endDate).length;
}

export function hasOverlappingLeaveRequest(
  existing: HrLeaveRequest[],
  employeeId: string,
  startDate: string,
  endDate: string,
  ignoreRequestId?: string
): HrLeaveRequest | undefined {
  return existing.find(
    (req) =>
      req.id !== ignoreRequestId &&
      req.employeeId === employeeId &&
      req.status !== 'REJECTED' &&
      req.startDate <= endDate &&
      req.endDate >= startDate
  );
}

export function computeEmployeeLeaveBalance(
  employee: HrEmployee,
  leaveRequests: HrLeaveRequest[],
  year = new Date().getFullYear()
): { quota: number; used: number; pending: number; remaining: number; remainingAfterPending: number } {
  const yearPrefix = `${year}-`;
  const matching = leaveRequests.filter(
    (req) =>
      req.employeeId === employee.id &&
      req.leaveType === 'CUTI_TAHUNAN' &&
      req.startDate.startsWith(yearPrefix)
  );
  const used = matching
    .filter((req) => req.status === 'APPROVED')
    .reduce((sum, req) => sum + (Number(req.totalDays) || 0), 0);
  const pending = matching
    .filter((req) => req.status === 'PENDING')
    .reduce((sum, req) => sum + (Number(req.totalDays) || 0), 0);
  const rawQuota = Number(employee.annualLeaveQuota);
  const quota = Number.isFinite(rawQuota) ? Math.max(0, rawQuota) : 12;
  return {
    quota,
    used,
    pending,
    remaining: Math.max(0, quota - used),
    remainingAfterPending: Math.max(0, quota - used - pending),
  };
}

export interface AttendanceSummary {
  totalLogs: number;
  hadirCount: number;
  terlambatCount: number;
  izinCount: number;
  sakitCount: number;
  cutiCount: number;
  alphaCount: number;
  attendanceRatePct: number;
}

export function computeAttendanceSummary(
  logs: HrAttendanceLog[],
  periodKey?: string
): AttendanceSummary {
  const filtered = periodKey
    ? logs.filter((l) => l.attendanceDate.startsWith(periodKey))
    : logs;
  let hadirCount = 0;
  let terlambatCount = 0;
  let izinCount = 0;
  let sakitCount = 0;
  let cutiCount = 0;
  let alphaCount = 0;

  for (const log of filtered) {
    switch (log.status) {
      case 'HADIR':
        hadirCount += 1;
        break;
      case 'TERLAMBAT':
        terlambatCount += 1;
        break;
      case 'IZIN':
        izinCount += 1;
        break;
      case 'SAKIT':
        sakitCount += 1;
        break;
      case 'CUTI':
        cutiCount += 1;
        break;
      case 'ALPHA':
        alphaCount += 1;
        break;
    }
  }

  const totalLogs = filtered.length;
  const present = hadirCount + terlambatCount;
  const attendanceRatePct =
    totalLogs > 0 ? Math.round((present / totalLogs) * 100) : 0;

  return {
    totalLogs,
    hadirCount,
    terlambatCount,
    izinCount,
    sakitCount,
    cutiCount,
    alphaCount,
    attendanceRatePct,
  };
}

export interface ContractExpiryAlert {
  employee: HrEmployee;
  daysRemaining: number;
  severity: 'EXPIRED' | 'URGENT' | 'SOON' | 'OK';
}

export function computeContractExpiryAlerts(
  employees: HrEmployee[],
  asOfDate = getLocalTodayIso(),
  thresholdDays = 45
): ContractExpiryAlert[] {
  const todayMs = new Date(`${asOfDate.slice(0, 10)}T00:00:00Z`).getTime();
  const alerts: ContractExpiryAlert[] = [];

  for (const emp of employees) {
    if (emp.employmentStatus === 'RESIGN' || emp.employmentStatus === 'TETAP') continue;
    if (!emp.contractEndDate) continue;
    const endMs = new Date(`${emp.contractEndDate.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(endMs)) continue;
    const daysRemaining = Math.round((endMs - todayMs) / 86400000);
    const severity: ContractExpiryAlert['severity'] =
      daysRemaining < 0
        ? 'EXPIRED'
        : daysRemaining <= 30
        ? 'URGENT'
        : daysRemaining <= thresholdDays
        ? 'SOON'
        : 'OK';
    alerts.push({ employee: emp, daysRemaining, severity });
  }

  return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export interface DivisionHeadcountRow {
  department: string;
  activeCount: number;
  permanentCount: number;
  contractOrProbationCount: number;
  totalBaseSalaryIdr: number;
}

export function computeDivisionHeadcount(employees: HrEmployee[]): DivisionHeadcountRow[] {
  const map = new Map<string, DivisionHeadcountRow>();
  for (const emp of employees) {
    if (emp.employmentStatus === 'RESIGN') continue;
    const existing = map.get(emp.department) || {
      department: emp.department,
      activeCount: 0,
      permanentCount: 0,
      contractOrProbationCount: 0,
      totalBaseSalaryIdr: 0,
    };
    existing.activeCount += 1;
    if (emp.employmentStatus === 'TETAP') existing.permanentCount += 1;
    else existing.contractOrProbationCount += 1;
    existing.totalBaseSalaryIdr += Number(emp.baseSalaryIdr) || 0;
    map.set(emp.department, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.activeCount - a.activeCount);
}

function escapeCsv(val: unknown): string {
  const str = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (str.includes(',') || str.includes('"') || str.includes(';')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildEmployeesCsv(
  employees: HrEmployee[],
  includeSensitive = true
): string {
  const header = includeSensitive
    ? 'NIK,NAMA_LENGKAP,JABATAN,DIVISI,STATUS_KERJA,TGL_MASUK,BERAKHIR_KONTRAK,EMAIL,TELEPON,GAJI_POKOK_IDR,NPWP,BPJS_KES,BPJS_TK'
    : 'NIK,NAMA_LENGKAP,JABATAN,DIVISI,STATUS_KERJA,TGL_MASUK,BERAKHIR_KONTRAK,EMAIL,TELEPON';
  const rows = employees.map((e) => {
    const baseCols: Array<string | number> = [
      e.nik,
      e.fullName,
      e.position,
      e.department,
      e.employmentStatus,
      e.joinDate,
      e.contractEndDate || '',
      e.email || '',
      e.phone || '',
    ];
    if (includeSensitive) {
      baseCols.push(
        e.baseSalaryIdr,
        e.npwp || '',
        e.bpjsKesehatan || '',
        e.bpjsKetenagakerjaan || ''
      );
    }
    return baseCols.map(escapeCsv).join(',');
  });
  return [header, ...rows].join('\n');
}

export function buildAttendanceCsv(
  employees: HrEmployee[],
  logs: HrAttendanceLog[],
  periodKey: string
): string {
  const empById = new Map(employees.map((e) => [e.id, e]));
  const header = 'TANGGAL,NIK,NAMA_KARYAWAN,DIVISI,STATUS,JAM_MASUK,JAM_PULANG,CATATAN';
  const rows = logs
    .filter((l) => !periodKey || l.attendanceDate.startsWith(periodKey))
    .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate))
    .map((l) => {
      const emp = empById.get(l.employeeId);
      return [
        l.attendanceDate,
        emp?.nik || '-',
        emp?.fullName || l.employeeId,
        emp?.department || '-',
        l.status,
        l.checkInTime || '',
        l.checkOutTime || '',
        l.notes || '',
      ]
        .map(escapeCsv)
        .join(',');
    });
  return [header, ...rows].join('\n');
}

export type EmployeeSortKey =
  | 'name'
  | 'nik'
  | 'joinDate'
  | 'department'
  | 'status'
  | 'leaveRemaining'
  | 'docCount'
  | 'salary';

export type SortDirection = 'asc' | 'desc';

const STATUS_SORT_ORDER: Record<HrEmployee['employmentStatus'], number> = {
  TETAP: 1,
  KONTRAK: 2,
  PROBATION: 3,
  MAGANG: 4,
  RESIGN: 5,
};

export function sortEmployees(
  employees: HrEmployee[],
  leaveRequests: HrLeaveRequest[],
  sortKey: EmployeeSortKey,
  direction: SortDirection,
  year = new Date().getFullYear()
): HrEmployee[] {
  const factor = direction === 'asc' ? 1 : -1;
  const leaveRemainingCache = new Map<string, number>();

  if (sortKey === 'leaveRemaining') {
    for (const emp of employees) {
      leaveRemainingCache.set(
        emp.id,
        computeEmployeeLeaveBalance(emp, leaveRequests, year).remaining
      );
    }
  }

  return [...employees].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'name':
        cmp = a.fullName.localeCompare(b.fullName, 'id');
        break;
      case 'nik':
        cmp = a.nik.localeCompare(b.nik, 'id');
        break;
      case 'joinDate':
        cmp = (a.joinDate || '').localeCompare(b.joinDate || '');
        break;
      case 'department':
        cmp = a.department.localeCompare(b.department, 'id') || a.position.localeCompare(b.position, 'id');
        break;
      case 'status':
        cmp = (STATUS_SORT_ORDER[a.employmentStatus] ?? 99) - (STATUS_SORT_ORDER[b.employmentStatus] ?? 99);
        break;
      case 'leaveRemaining':
        cmp = (leaveRemainingCache.get(a.id) ?? 0) - (leaveRemainingCache.get(b.id) ?? 0);
        break;
      case 'docCount':
        cmp = (a.documents?.length || 0) - (b.documents?.length || 0);
        break;
      case 'salary':
        cmp = (Number(a.baseSalaryIdr) || 0) - (Number(b.baseSalaryIdr) || 0);
        break;
    }
    if (cmp !== 0) return cmp * factor;
    return a.fullName.localeCompare(b.fullName, 'id');
  });
}


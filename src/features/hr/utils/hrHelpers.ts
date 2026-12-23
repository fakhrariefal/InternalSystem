import type {
  HrAttendanceLog,
  HrEmployee,
  HrLeaveRequest,
} from '../../../models/hrTypes';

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

/**
 * Counts working days (Mon–Sat minus Sun) between two YYYY-MM-DD dates inclusively.
 */
export function computeInclusiveWorkingDays(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;

  let days = 0;
  const cursor = new Date(start);
  while (cursor <= end) {
    const dayOfWeek = cursor.getUTCDay(); // 0 = Sunday
    if (dayOfWeek !== 0) days += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return Math.max(1, days);
}

export function computeEmployeeLeaveBalance(
  employee: HrEmployee,
  leaveRequests: HrLeaveRequest[],
  year = new Date().getFullYear()
): { quota: number; used: number; remaining: number } {
  const yearPrefix = `${year}-`;
  const used = leaveRequests
    .filter(
      (req) =>
        req.employeeId === employee.id &&
        req.leaveType === 'CUTI_TAHUNAN' &&
        req.status === 'APPROVED' &&
        req.startDate.startsWith(yearPrefix)
    )
    .reduce((sum, req) => sum + (Number(req.totalDays) || 0), 0);
  const quota = Math.max(0, Number(employee.annualLeaveQuota) || 12);
  return {
    quota,
    used,
    remaining: Math.max(0, quota - used),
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
  asOfDate = new Date().toISOString().slice(0, 10),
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

export function buildEmployeesCsv(employees: HrEmployee[]): string {
  const header =
    'NIK,NAMA_LENGKAP,JABATAN,DIVISI,STATUS_KERJA,TGL_MASUK,BERAKHIR_KONTRAK,EMAIL,TELEPON,GAJI_POKOK_IDR,NPWP,BPJS_KES,BPJS_TK';
  const rows = employees.map((e) =>
    [
      e.nik,
      e.fullName,
      e.position,
      e.department,
      e.employmentStatus,
      e.joinDate,
      e.contractEndDate || '',
      e.email || '',
      e.phone || '',
      e.baseSalaryIdr,
      e.npwp || '',
      e.bpjsKesehatan || '',
      e.bpjsKetenagakerjaan || '',
    ]
      .map(escapeCsv)
      .join(',')
  );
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

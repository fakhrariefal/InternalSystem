import { computeContractExpiryAlerts } from '../features/hr/utils/hrHelpers';
import type { HrEmployee, HrWorkspaceData } from '../models/hrTypes';
import type { ErpState } from '../models/types';
import { addLocalDaysIso, getLocalTodayIso } from '../utils/dateUtils';

const HR_STORAGE_PREFIX = 'dqh_erp_hr_v1_';

function roleToDepartment(role: string): string {
  switch (role) {
    case 'Direktur':
      return 'Direksi & Manajemen';
    case 'Manager':
      return 'Operasional & Manajemen';
    case 'Sales':
      return 'Sales & Marketing';
    case 'Purchasing':
      return 'Pengadaan (Procurement)';
    case 'Warehouse':
      return 'Gudang & Logistik';
    case 'Finance':
      return 'Finance & Accounting';
    default:
      return 'Umum & Administrasi';
  }
}

function roleToPosition(role: string): string {
  switch (role) {
    case 'Direktur':
      return 'Direktur Utama';
    case 'Manager':
      return 'Operations Manager';
    case 'Sales':
      return 'Account Executive';
    case 'Purchasing':
      return 'Purchasing Staff';
    case 'Warehouse':
      return 'Staff Gudang & Logistik';
    case 'Finance':
      return 'Finance & Tax Staff';
    default:
      return 'Staff Administrasi';
  }
}

function roleToBaseSalary(role: string): number {
  switch (role) {
    case 'Direktur':
      return 28000000;
    case 'Manager':
      return 16500000;
    case 'Finance':
      return 9500000;
    case 'Sales':
      return 8500000;
    case 'Purchasing':
      return 8500000;
    case 'Warehouse':
      return 6200000;
    default:
      return 6000000;
  }
}

export function buildDefaultHrData(state: ErpState): HrWorkspaceData {
  const nowIso = new Date().toISOString();
  const today = getLocalTodayIso();
  const in18Days = addLocalDaysIso(18);
  const in95Days = addLocalDaysIso(95);
  const in5Days = addLocalDaysIso(5);
  const in6Days = addLocalDaysIso(6);

  const eligibleUsers = (state.users || []).filter(
    (u) => u.active !== false && u.role !== 'Angel Investor'
  );

  const employees: HrEmployee[] = eligibleUsers.slice(0, 8).map((u, idx) => {
    const isContract = idx === 2 || idx === 4;
    const isProbation = idx === 5;
    return {
      id: `emp_seed_${u.uid}`,
      nik: `DQH-2025-${String(idx + 1).padStart(3, '0')}`,
      fullName: u.displayName,
      email: u.email,
      phone: `0812-8800-0${100 + idx}`,
      department: roleToDepartment(u.role),
      position: roleToPosition(u.role),
      employmentStatus: isContract ? 'KONTRAK' : isProbation ? 'PROBATION' : 'TETAP',
      joinDate: isProbation ? '2026-10-15' : idx === 0 ? '2023-02-01' : `2025-0${Math.min(9, idx + 1)}-10`,
      contractEndDate: idx === 2 ? in18Days : idx === 4 ? in95Days : isProbation ? in95Days : undefined,
      managerName: idx === 0 ? undefined : eligibleUsers[0]?.displayName || 'Direktur',
      linkedUserId: u.uid,
      baseSalaryIdr: roleToBaseSalary(u.role),
      annualLeaveQuota: 12,
      npwp: idx < 4 ? `09.123.456.${idx}-401.000` : undefined,
      bpjsKesehatan: `00018899000${idx + 1}`,
      bpjsKetenagakerjaan: `25009911000${idx + 1}`,
      hasKtpDoc: true,
      hasContractDoc: idx !== 5,
      address: 'Jabodetabek',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  if (employees.length === 0) {
    employees.push(
      {
        id: 'emp_seed_1',
        nik: 'DQH-2025-001',
        fullName: 'Budi Santoso',
        email: 'budi@domestiqhub.com',
        phone: '0812-8800-0101',
        department: 'Operasional & Manajemen',
        position: 'Operations Manager',
        employmentStatus: 'TETAP',
        joinDate: '2024-03-01',
        baseSalaryIdr: 16500000,
        annualLeaveQuota: 12,
        npwp: '09.123.456.1-401.000',
        bpjsKesehatan: '000188990001',
        bpjsKetenagakerjaan: '250099110001',
        hasKtpDoc: true,
        hasContractDoc: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'emp_seed_2',
        nik: 'DQH-2025-002',
        fullName: 'Rina Wijaya',
        email: 'rina@domestiqhub.com',
        phone: '0812-8800-0102',
        department: 'Finance & Accounting',
        position: 'Finance & Tax Staff',
        employmentStatus: 'KONTRAK',
        joinDate: '2025-01-10',
        contractEndDate: in18Days,
        managerName: 'Budi Santoso',
        baseSalaryIdr: 9500000,
        annualLeaveQuota: 12,
        hasKtpDoc: true,
        hasContractDoc: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    );
  }

  const attendanceLogs = employees.map((emp, idx) => ({
    id: `att_seed_${emp.id}_${today}`,
    employeeId: emp.id,
    attendanceDate: today,
    status: (idx === 3 ? 'TERLAMBAT' : 'HADIR') as 'HADIR' | 'TERLAMBAT',
    checkInTime: idx === 3 ? '08:42' : `07:5${idx % 9}`,
    checkOutTime: undefined,
    notes: idx === 3 ? 'Kendala lalu lintas tol' : undefined,
    createdAt: nowIso,
  }));

  const sampleLeaveEmp = employees[1] || employees[0];
  const leaveRequests = sampleLeaveEmp
    ? [
        {
          id: 'lv_seed_1',
          employeeId: sampleLeaveEmp.id,
          employeeName: sampleLeaveEmp.fullName,
          department: sampleLeaveEmp.department,
          leaveType: 'CUTI_TAHUNAN' as const,
          startDate: in5Days,
          endDate: in6Days,
          totalDays: 2,
          reason: 'Keperluan keluarga di luar kota',
          status: 'PENDING' as const,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]
    : [];

  return {
    employees,
    attendanceLogs,
    leaveRequests,
  };
}

export function loadHrData(companyId: string, state: ErpState): HrWorkspaceData {
  const key = `${HR_STORAGE_PREFIX}${companyId || 'default'}`;
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return buildDefaultHrData(state);
    const parsed = JSON.parse(raw) as Partial<HrWorkspaceData>;
    const defaults = buildDefaultHrData(state);
    return {
      employees: Array.isArray(parsed.employees) ? parsed.employees : defaults.employees,
      attendanceLogs: Array.isArray(parsed.attendanceLogs)
        ? parsed.attendanceLogs
        : defaults.attendanceLogs,
      leaveRequests: Array.isArray(parsed.leaveRequests)
        ? parsed.leaveRequests
        : defaults.leaveRequests,
    };
  } catch {
    return buildDefaultHrData(state);
  }
}

export function saveHrData(companyId: string, data: HrWorkspaceData): void {
  const key = `${HR_STORAGE_PREFIX}${companyId || 'default'}`;
  try {
    window.localStorage?.setItem(key, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function getHrBadgeCounts(companyId: string, state: ErpState): {
  pendingLeaves: number;
  urgentContracts: number;
  total: number;
} {
  const data = loadHrData(companyId, state);
  const pendingLeaves = data.leaveRequests.filter((l) => l.status === 'PENDING').length;
  const urgentContracts = computeContractExpiryAlerts(data.employees, getLocalTodayIso(), 45).filter(
    (a) => a.severity === 'EXPIRED' || a.severity === 'URGENT'
  ).length;
  return {
    pendingLeaves,
    urgentContracts,
    total: pendingLeaves + urgentContracts,
  };
}

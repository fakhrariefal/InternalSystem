import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAttendanceCsv,
  buildEmployeesCsv,
  buildNextEmployeeNik,
  computeAttendanceSummary,
  computeContractExpiryAlerts,
  computeDivisionHeadcount,
  computeEmployeeLeaveBalance,
  computeInclusiveWorkingDays,
  hasOverlappingLeaveRequest,
  listWorkingDatesInRange,
  sortEmployees,
} from './hrHelpers';

test('buildNextEmployeeNik increments sequence cleanly', () => {
  assert.equal(buildNextEmployeeNik(['DQH-2026-001', 'DQH-2026-009'], 2026), 'DQH-2026-010');
  assert.equal(buildNextEmployeeNik([], 2026), 'DQH-2026-001');
});

test('computeInclusiveWorkingDays excludes Sundays and returns 0 for Sunday-only range', () => {
  // 2026-12-19 (Sat) to 2026-12-21 (Mon) -> Sat + Mon = 2 working days
  assert.equal(computeInclusiveWorkingDays('2026-12-19', '2026-12-21'), 2);
  assert.deepEqual(listWorkingDatesInRange('2026-12-19', '2026-12-21'), [
    '2026-12-19',
    '2026-12-21',
  ]);
  // 2026-12-20 is Sunday -> 0 working days
  assert.equal(computeInclusiveWorkingDays('2026-12-20', '2026-12-20'), 0);
  assert.equal(computeInclusiveWorkingDays('2026-12-22', '2026-12-20'), 0);
});

test('computeEmployeeLeaveBalance respects 0 quota, tracks pending, and detects overlaps', () => {
  const emp = {
    id: 'e1',
    nik: 'DQH-2026-001',
    fullName: 'Budi',
    department: 'Sales',
    position: 'AE',
    employmentStatus: 'TETAP' as const,
    joinDate: '2025-01-01',
    baseSalaryIdr: 8000000,
    annualLeaveQuota: 12,
    hasKtpDoc: true,
    hasContractDoc: true,
    createdAt: '',
    updatedAt: '',
  };

  const requests = [
    {
      id: 'l1',
      employeeId: 'e1',
      employeeName: 'Budi',
      department: 'Sales',
      leaveType: 'CUTI_TAHUNAN' as const,
      startDate: '2026-05-01',
      endDate: '2026-05-03',
      totalDays: 3,
      reason: 'Libur',
      status: 'APPROVED' as const,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'l2',
      employeeId: 'e1',
      employeeName: 'Budi',
      department: 'Sales',
      leaveType: 'CUTI_TAHUNAN' as const,
      startDate: '2026-08-01',
      endDate: '2026-08-02',
      totalDays: 2,
      reason: 'Pending',
      status: 'PENDING' as const,
      createdAt: '',
      updatedAt: '',
    },
  ];

  const bal = computeEmployeeLeaveBalance(emp, requests, 2026);
  assert.equal(bal.quota, 12);
  assert.equal(bal.used, 3);
  assert.equal(bal.pending, 2);
  assert.equal(bal.remaining, 9);
  assert.equal(bal.remainingAfterPending, 7);

  // Zero quota (e.g. internship/probation) must stay 0 instead of defaulting to 12
  const zeroQuotaBal = computeEmployeeLeaveBalance({ ...emp, annualLeaveQuota: 0 }, [], 2026);
  assert.equal(zeroQuotaBal.quota, 0);
  assert.equal(zeroQuotaBal.remaining, 0);

  // Overlap detection ignores rejected and catches active overlaps
  assert.ok(hasOverlappingLeaveRequest(requests, 'e1', '2026-05-02', '2026-05-04'));
  assert.equal(hasOverlappingLeaveRequest(requests, 'e1', '2026-06-01', '2026-06-02'), undefined);
});

test('computeAttendanceSummary and computeContractExpiryAlerts work accurately', () => {
  const sum = computeAttendanceSummary(
    [
      { id: 'a1', employeeId: 'e1', attendanceDate: '2026-12-20', status: 'HADIR', createdAt: '' },
      { id: 'a2', employeeId: 'e2', attendanceDate: '2026-12-20', status: 'TERLAMBAT', createdAt: '' },
      { id: 'a3', employeeId: 'e3', attendanceDate: '2026-12-20', status: 'CUTI', createdAt: '' },
      { id: 'a4', employeeId: 'e4', attendanceDate: '2026-12-20', status: 'ALPHA', createdAt: '' },
    ],
    '2026-12'
  );
  assert.equal(sum.totalLogs, 4);
  assert.equal(sum.cutiCount, 1);
  assert.equal(sum.attendanceRatePct, 50);

  const alerts = computeContractExpiryAlerts(
    [
      {
        id: 'e1',
        nik: 'DQH-2026-001',
        fullName: 'Rina',
        department: 'Finance',
        position: 'Staff',
        employmentStatus: 'KONTRAK',
        joinDate: '2025-12-01',
        contractEndDate: '2027-01-05',
        baseSalaryIdr: 9000000,
        annualLeaveQuota: 12,
        hasKtpDoc: true,
        hasContractDoc: true,
        createdAt: '',
        updatedAt: '',
      },
    ],
    '2026-12-22',
    45
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, 'URGENT');
  assert.equal(alerts[0].daysRemaining, 14);
});

test('computeDivisionHeadcount and CSV builders exclude resigned employees and respect sensitive flag', () => {
  const employees = [
    {
      id: 'e1',
      nik: 'DQH-2026-001',
      fullName: 'Andi',
      department: 'Gudang & Logistik',
      position: 'Staff',
      employmentStatus: 'TETAP' as const,
      joinDate: '2024-01-01',
      baseSalaryIdr: 6000000,
      annualLeaveQuota: 12,
      npwp: '09.999.888.7-401.000',
      hasKtpDoc: true,
      hasContractDoc: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'e2',
      nik: 'DQH-2026-002',
      fullName: 'Siti',
      department: 'Gudang & Logistik',
      position: 'Admin',
      employmentStatus: 'RESIGN' as const,
      joinDate: '2024-01-01',
      baseSalaryIdr: 6000000,
      annualLeaveQuota: 12,
      hasKtpDoc: true,
      hasContractDoc: true,
      createdAt: '',
      updatedAt: '',
    },
  ];
  const divs = computeDivisionHeadcount(employees);
  assert.equal(divs.length, 1);
  assert.equal(divs[0].activeCount, 1);
  assert.equal(divs[0].totalBaseSalaryIdr, 6000000);

  const fullCsv = buildEmployeesCsv(employees, true);
  assert.ok(fullCsv.includes('GAJI_POKOK_IDR'));
  assert.ok(fullCsv.includes('09.999.888.7-401.000'));

  const safeCsv = buildEmployeesCsv(employees, false);
  assert.ok(safeCsv.includes('DQH-2026-001'));
  assert.equal(safeCsv.includes('GAJI_POKOK_IDR'), false);
  assert.equal(safeCsv.includes('09.999.888.7-401.000'), false);

  assert.ok(
    buildAttendanceCsv(
      employees,
      [{ id: 'a1', employeeId: 'e1', attendanceDate: '2026-12-22', status: 'HADIR', createdAt: '' }],
      '2026-12'
    ).includes('HADIR')
  );
});

test('sortEmployees sorts deterministically by name, salary, docCount, status, and joinDate', () => {
  const base = {
    department: 'Sales',
    position: 'AE',
    annualLeaveQuota: 12,
    hasKtpDoc: true,
    hasContractDoc: true,
    createdAt: '',
    updatedAt: '',
  };
  const list = [
    {
      ...base,
      id: '1',
      nik: 'DQH-2025-002',
      fullName: 'Zaki',
      employmentStatus: 'KONTRAK' as const,
      joinDate: '2025-03-01',
      baseSalaryIdr: 9000000,
      documents: [{ id: 'd1' }, { id: 'd2' }] as any[],
    },
    {
      ...base,
      id: '2',
      nik: 'DQH-2025-001',
      fullName: 'Andi',
      employmentStatus: 'TETAP' as const,
      joinDate: '2024-01-10',
      baseSalaryIdr: 15000000,
      documents: [] as any[],
    },
  ];

  assert.deepEqual(
    sortEmployees(list, [], 'name', 'asc', 2026).map((e) => e.id),
    ['2', '1']
  );
  assert.deepEqual(
    sortEmployees(list, [], 'salary', 'desc', 2026).map((e) => e.id),
    ['2', '1']
  );
  assert.deepEqual(
    sortEmployees(list, [], 'docCount', 'desc', 2026).map((e) => e.id),
    ['1', '2']
  );
  assert.deepEqual(
    sortEmployees(list, [], 'status', 'asc', 2026).map((e) => e.id),
    ['2', '1']
  );
  assert.deepEqual(
    sortEmployees(list, [], 'joinDate', 'desc', 2026).map((e) => e.id),
    ['1', '2']
  );
});


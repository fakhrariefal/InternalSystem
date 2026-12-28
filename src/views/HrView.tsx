import {
  Building2,
  CalendarCheck,
  CalendarOff,
  CheckCircle2,
  Download,
  Edit3,
  FileWarning,
  Plus,
  Search,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ModuleTabBar } from '../components/SubMenuNav';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
  Tabs,
  TabsContent,
  Textarea,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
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
  HR_DEPARTMENTS,
  LEAVE_TYPE_LABELS,
  listWorkingDatesInRange,
} from '../features/hr/utils/hrHelpers';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { formatCurrency } from '../models/erpShared';
import type {
  AttendanceStatus,
  EmploymentStatus,
  HrEmployee,
  HrLeaveRequest,
  HrWorkspaceData,
  LeaveType,
} from '../models/hrTypes';
import { hasPermission } from '../models/rbac';
import { loadHrData, saveHrData } from '../services/hrStore';
import { addLocalDaysIso, getLocalTodayIso } from '../utils/dateUtils';

interface HrViewProps {
  erp: ErpController;
}

const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
  TETAP: 'Tetap (PKWTT)',
  KONTRAK: 'Kontrak (PKWT)',
  PROBATION: 'Probation',
  MAGANG: 'Magang',
  RESIGN: 'Resign',
};

const ATTENDANCE_STATUS_OPTIONS: Array<{ value: AttendanceStatus; label: string }> = [
  { value: 'HADIR', label: 'Hadir' },
  { value: 'TERLAMBAT', label: 'Terlambat' },
  { value: 'IZIN', label: 'Izin' },
  { value: 'SAKIT', label: 'Sakit' },
  { value: 'CUTI', label: 'Cuti' },
  { value: 'ALPHA', label: 'Alpha' },
];

function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([`\uFEFF${csvText}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

interface EmployeeFormState {
  id?: string;
  nik: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  position: string;
  employmentStatus: EmploymentStatus;
  joinDate: string;
  contractEndDate: string;
  managerName: string;
  baseSalaryIdr: string;
  annualLeaveQuota: string;
  npwp: string;
  bpjsKesehatan: string;
  bpjsKetenagakerjaan: string;
  hasKtpDoc: boolean;
  hasContractDoc: boolean;
  address: string;
  emergencyContact: string;
}

function emptyEmployeeForm(nextNik: string): EmployeeFormState {
  return {
    nik: nextNik,
    fullName: '',
    email: '',
    phone: '',
    department: HR_DEPARTMENTS[2],
    position: '',
    employmentStatus: 'KONTRAK',
    joinDate: getLocalTodayIso(),
    contractEndDate: addLocalDaysIso(365),
    managerName: '',
    baseSalaryIdr: '7500000',
    annualLeaveQuota: '12',
    npwp: '',
    bpjsKesehatan: '',
    bpjsKetenagakerjaan: '',
    hasKtpDoc: true,
    hasContractDoc: true,
    address: '',
    emergencyContact: '',
  };
}

export function HrView({ erp }: HrViewProps) {
  const { state, currentUser } = erp;
  const { lang, tr } = useI18n();
  const { getModuleTab, setModuleTab } = useUiPreferences();
  const activeTab = getModuleTab('hr', 'employees');
  const setActiveTab = (tab: string) => setModuleTab('hr', tab);

  const companyId = state.settings.id || 'default';
  const canManageHr = hasPermission(currentUser?.role, 'hr:write');
  const canViewSensitive = hasPermission(currentUser?.role, 'hr:sensitive');

  const [hrData, setHrData] = useState<HrWorkspaceData>(() => loadHrData(companyId, state));
  const [confirmDeleteEmp, setConfirmDeleteEmp] = useState<HrEmployee | null>(null);

  useEffect(() => {
    setHrData(loadHrData(companyId, state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const persist = (updater: (prev: HrWorkspaceData) => HrWorkspaceData) => {
    setHrData((prev) => {
      const next = updater(prev);
      saveHrData(companyId, next);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dqh:hr-updated'));
      }
      return next;
    });
  };

  // --- Computed Metrics ---
  const today = getLocalTodayIso();
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();

  const activeEmployees = useMemo(
    () => hrData.employees.filter((e) => e.employmentStatus !== 'RESIGN'),
    [hrData.employees]
  );

  const contractAlerts = useMemo(
    () => computeContractExpiryAlerts(hrData.employees, today, 45),
    [hrData.employees, today]
  );
  const urgentContractCount = contractAlerts.filter(
    (a) => a.severity === 'EXPIRED' || a.severity === 'URGENT'
  ).length;

  const pendingLeavesCount = hrData.leaveRequests.filter((l) => l.status === 'PENDING').length;

  const divisionSummary = useMemo(
    () => computeDivisionHeadcount(hrData.employees),
    [hrData.employees]
  );

  // --- Tab 1: Employee Directory ---
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ACTIVE');
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [empForm, setEmpForm] = useState<EmployeeFormState>(() =>
    emptyEmployeeForm(buildNextEmployeeNik(hrData.employees.map((e) => e.nik)))
  );

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return hrData.employees.filter((e) => {
      if (statusFilter === 'ACTIVE' && e.employmentStatus === 'RESIGN') return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'ACTIVE' && e.employmentStatus !== statusFilter) {
        return false;
      }
      if (deptFilter !== 'ALL' && e.department !== deptFilter) return false;
      if (q) {
        const hay = `${e.nik} ${e.fullName} ${e.position} ${e.department} ${e.email || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [hrData.employees, searchQuery, deptFilter, statusFilter]);

  const openCreateEmployee = () => {
    setEmpForm(emptyEmployeeForm(buildNextEmployeeNik(hrData.employees.map((e) => e.nik))));
    setEmpModalOpen(true);
  };

  const openEditEmployee = (emp: HrEmployee) => {
    setEmpForm({
      id: emp.id,
      nik: emp.nik,
      fullName: emp.fullName,
      email: emp.email || '',
      phone: emp.phone || '',
      department: emp.department,
      position: emp.position,
      employmentStatus: emp.employmentStatus,
      joinDate: emp.joinDate,
      contractEndDate: emp.contractEndDate || '',
      managerName: emp.managerName || '',
      baseSalaryIdr: String(emp.baseSalaryIdr ?? 0),
      annualLeaveQuota: String(emp.annualLeaveQuota ?? 12),
      npwp: emp.npwp || '',
      bpjsKesehatan: emp.bpjsKesehatan || '',
      bpjsKetenagakerjaan: emp.bpjsKetenagakerjaan || '',
      hasKtpDoc: emp.hasKtpDoc,
      hasContractDoc: emp.hasContractDoc,
      address: emp.address || '',
      emergencyContact: emp.emergencyContact || '',
    });
    setEmpModalOpen(true);
  };

  const handleSaveEmployee = () => {
    if (!empForm.fullName.trim() || !empForm.position.trim()) {
      toast.error(tr('Nama lengkap dan jabatan wajib diisi.', 'Full name and position are required.'));
      return;
    }
    const nowIso = new Date().toISOString();
    const record: HrEmployee = {
      id: empForm.id || `emp_${Date.now()}`,
      nik: empForm.nik.trim() || buildNextEmployeeNik(hrData.employees.map((e) => e.nik)),
      fullName: empForm.fullName.trim(),
      email: empForm.email.trim() || undefined,
      phone: empForm.phone.trim() || undefined,
      department: empForm.department,
      position: empForm.position.trim(),
      employmentStatus: empForm.employmentStatus,
      joinDate: empForm.joinDate || today,
      contractEndDate:
        empForm.employmentStatus === 'TETAP' ? undefined : empForm.contractEndDate || undefined,
      managerName: empForm.managerName.trim() || undefined,
      baseSalaryIdr: Math.max(0, Number(empForm.baseSalaryIdr) || 0),
      annualLeaveQuota: Number.isFinite(Number(empForm.annualLeaveQuota))
        ? Math.max(0, Math.round(Number(empForm.annualLeaveQuota)))
        : 12,
      npwp: empForm.npwp.trim() || undefined,
      bpjsKesehatan: empForm.bpjsKesehatan.trim() || undefined,
      bpjsKetenagakerjaan: empForm.bpjsKetenagakerjaan.trim() || undefined,
      hasKtpDoc: empForm.hasKtpDoc,
      hasContractDoc: empForm.hasContractDoc,
      address: empForm.address.trim() || undefined,
      emergencyContact: empForm.emergencyContact.trim() || undefined,
      createdAt: empForm.id
        ? hrData.employees.find((x) => x.id === empForm.id)?.createdAt || nowIso
        : nowIso,
      updatedAt: nowIso,
    };

    persist((prev) => {
      const exists = prev.employees.some((e) => e.id === record.id);
      return {
        ...prev,
        employees: exists
          ? prev.employees.map((e) => (e.id === record.id ? record : e))
          : [record, ...prev.employees],
      };
    });
    setEmpModalOpen(false);
    toast.success(
      empForm.id
        ? tr(`Data karyawan ${record.fullName} diperbarui.`, `Employee ${record.fullName} updated.`)
        : tr(`Karyawan baru ${record.fullName} ditambahkan.`, `Employee ${record.fullName} added.`)
    );
  };

  const handleConfirmDeleteEmployee = () => {
    if (!confirmDeleteEmp) return;
    const target = confirmDeleteEmp;
    persist((prev) => ({
      ...prev,
      employees: prev.employees.filter((e) => e.id !== target.id),
      attendanceLogs: prev.attendanceLogs.filter((l) => l.employeeId !== target.id),
      leaveRequests: prev.leaveRequests.filter((l) => l.employeeId !== target.id),
    }));
    setConfirmDeleteEmp(null);
    toast.success(tr(`Data ${target.fullName} dihapus.`, `${target.fullName} removed.`));
  };

  // --- Tab 2: Attendance ---
  const [attDate, setAttDate] = useState(today);
  const attMonthKey = attDate.slice(0, 7) || currentMonth;

  const monthlyAttSummary = useMemo(
    () => computeAttendanceSummary(hrData.attendanceLogs, attMonthKey),
    [hrData.attendanceLogs, attMonthKey]
  );

  const upsertAttendance = (
    employeeId: string,
    patch: { status?: AttendanceStatus; checkInTime?: string; checkOutTime?: string; notes?: string }
  ) => {
    persist((prev) => {
      const idx = prev.attendanceLogs.findIndex(
        (l) => l.employeeId === employeeId && l.attendanceDate === attDate
      );
      if (idx >= 0) {
        const next = [...prev.attendanceLogs];
        next[idx] = { ...next[idx], ...patch };
        return { ...prev, attendanceLogs: next };
      }
      return {
        ...prev,
        attendanceLogs: [
          {
            id: `att_${employeeId}_${attDate}`,
            employeeId,
            attendanceDate: attDate,
            status: patch.status || 'HADIR',
            checkInTime: patch.checkInTime ?? (patch.status === 'HADIR' ? '08:00' : undefined),
            checkOutTime: patch.checkOutTime,
            notes: patch.notes,
            createdAt: new Date().toISOString(),
          },
          ...prev.attendanceLogs,
        ],
      };
    });
  };

  const markAllPresent = () => {
    persist((prev) => {
      const existing = new Set(
        prev.attendanceLogs.filter((l) => l.attendanceDate === attDate).map((l) => l.employeeId)
      );
      const added = activeEmployees
        .filter((e) => !existing.has(e.id))
        .map((e) => ({
          id: `att_${e.id}_${attDate}`,
          employeeId: e.id,
          attendanceDate: attDate,
          status: 'HADIR' as const,
          checkInTime: '08:00',
          checkOutTime: '17:00',
          createdAt: new Date().toISOString(),
        }));
      return {
        ...prev,
        attendanceLogs: [...added, ...prev.attendanceLogs],
      };
    });
    toast.success(
      tr(
        `Semua karyawan aktif tanpa absen tanggal ${attDate} ditandai Hadir.`,
        `All unmarked active employees on ${attDate} marked Present.`
      )
    );
  };

  // --- Tab 3: Leave Requests ---
  const myLinkedEmp = useMemo(
    () =>
      activeEmployees.find(
        (e) =>
          (currentUser?.uid && e.linkedUserId === currentUser.uid) ||
          (currentUser?.email && e.email?.toLowerCase() === currentUser.email.toLowerCase())
      ),
    [activeEmployees, currentUser?.uid, currentUser?.email]
  );

  const selectableLeaveEmployees = canManageHr
    ? activeEmployees
    : myLinkedEmp
    ? [myLinkedEmp]
    : [];

  const [lvEmpId, setLvEmpId] = useState(selectableLeaveEmployees[0]?.id || '');
  const [lvType, setLvType] = useState<LeaveType>('CUTI_TAHUNAN');
  const [lvStart, setLvStart] = useState(today);
  const [lvEnd, setLvEnd] = useState(today);
  const [lvReason, setLvReason] = useState('');

  useEffect(() => {
    if (!selectableLeaveEmployees.some((e) => e.id === lvEmpId)) {
      setLvEmpId(selectableLeaveEmployees[0]?.id || '');
    }
  }, [selectableLeaveEmployees, lvEmpId]);

  const lvSelectedEmp =
    selectableLeaveEmployees.find((e) => e.id === lvEmpId) || selectableLeaveEmployees[0];
  const lvDays = computeInclusiveWorkingDays(lvStart, lvEnd);
  const lvBalance = lvSelectedEmp
    ? computeEmployeeLeaveBalance(lvSelectedEmp, hrData.leaveRequests, currentYear)
    : { quota: 12, used: 0, pending: 0, remaining: 12, remainingAfterPending: 12 };

  const handleSubmitLeave = () => {
    if (!lvSelectedEmp) {
      toast.error(
        canManageHr
          ? tr('Pilih karyawan terlebih dahulu.', 'Select an employee first.')
          : tr(
              'Akun Anda belum terhubung ke profil karyawan HR. Hubungi Manager/Direktur.',
              'Your account is not linked to an HR employee profile. Contact Manager/Director.'
            )
      );
      return;
    }
    if (lvDays <= 0) {
      toast.error(
        tr(
          'Rentang tanggal tidak memiliki hari kerja valid (Minggu dikecualikan).',
          'Date range has no valid working days (Sundays excluded).'
        )
      );
      return;
    }
    const overlap = hasOverlappingLeaveRequest(
      hrData.leaveRequests,
      lvSelectedEmp.id,
      lvStart,
      lvEnd
    );
    if (overlap) {
      toast.error(
        tr(
          `Tanggal bentrok dengan pengajuan ${LEAVE_TYPE_LABELS[overlap.leaveType]} (${overlap.startDate} s/d ${overlap.endDate}).`,
          `Dates overlap with existing ${LEAVE_TYPE_LABELS[overlap.leaveType]} request (${overlap.startDate} to ${overlap.endDate}).`
        )
      );
      return;
    }
    if (!lvReason.trim()) {
      toast.error(tr('Alasan pengajuan cuti/izin wajib diisi.', 'Reason is required.'));
      return;
    }
    if (lvType === 'CUTI_TAHUNAN' && lvDays > lvBalance.remainingAfterPending) {
      toast.error(
        tr(
          `Sisa kuota cuti tahunan ${lvSelectedEmp.fullName} (setelah pengajuan pending) hanya ${lvBalance.remainingAfterPending} hari.`,
          `Remaining annual leave quota (after pending requests) is only ${lvBalance.remainingAfterPending} days.`
        )
      );
      return;
    }
    const nowIso = new Date().toISOString();
    const req: HrLeaveRequest = {
      id: `lv_${Date.now()}`,
      employeeId: lvSelectedEmp.id,
      employeeName: lvSelectedEmp.fullName,
      department: lvSelectedEmp.department,
      leaveType: lvType,
      startDate: lvStart,
      endDate: lvEnd,
      totalDays: lvDays,
      reason: lvReason.trim(),
      status: 'PENDING',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    persist((prev) => ({
      ...prev,
      leaveRequests: [req, ...prev.leaveRequests],
    }));
    setLvReason('');
    toast.success(
      tr(
        `Pengajuan ${LEAVE_TYPE_LABELS[lvType]} untuk ${lvSelectedEmp.fullName} diajukan.`,
        `Leave request submitted for ${lvSelectedEmp.fullName}.`
      )
    );
  };

  const handleReviewLeave = (reqId: string, decision: 'APPROVED' | 'REJECTED') => {
    persist((prev) => {
      const target = prev.leaveRequests.find((l) => l.id === reqId);
      const nextLeaves = prev.leaveRequests.map((l) =>
        l.id === reqId
          ? {
              ...l,
              status: decision,
              reviewedBy: currentUser?.displayName || 'Manager',
              reviewedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          : l
      );

      if (decision !== 'APPROVED' || !target) {
        return { ...prev, leaveRequests: nextLeaves };
      }

      const attStatus: AttendanceStatus =
        target.leaveType === 'SAKIT'
          ? 'SAKIT'
          : target.leaveType === 'IZIN'
          ? 'IZIN'
          : 'CUTI';
      const dates = listWorkingDatesInRange(target.startDate, target.endDate);
      const nextLogs = [...prev.attendanceLogs];
      for (const dateStr of dates) {
        const idx = nextLogs.findIndex(
          (l) => l.employeeId === target.employeeId && l.attendanceDate === dateStr
        );
        const entry = {
          id: `att_${target.employeeId}_${dateStr}`,
          employeeId: target.employeeId,
          attendanceDate: dateStr,
          status: attStatus,
          notes: `${LEAVE_TYPE_LABELS[target.leaveType]}: ${target.reason}`,
          createdAt: new Date().toISOString(),
        };
        if (idx >= 0) nextLogs[idx] = { ...nextLogs[idx], ...entry };
        else nextLogs.unshift(entry);
      }

      return { ...prev, leaveRequests: nextLeaves, attendanceLogs: nextLogs };
    });
    toast.success(
      decision === 'APPROVED'
        ? tr(
            'Pengajuan disetujui & status absensi otomatis diperbarui.',
            'Leave approved & attendance sheet updated automatically.'
          )
        : tr('Pengajuan cuti/izin ditolak.', 'Leave request rejected.')
    );
  };

  const totalBasePayrollIdr = activeEmployees.reduce(
    (sum, e) => sum + (Number(e.baseSalaryIdr) || 0),
    0
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B1B3A] dark:text-white">
            {tr('HR & Manajemen Karyawan', 'HR & Employee Management')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {tr(
              'Database karyawan, absensi harian, pengajuan cuti/izin dengan kuota tahunan, serta pengingat masa kontrak.',
              'Employee directory, daily attendance tracking, leave approvals with quota tracking, and contract expiry reminders.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              downloadCsv(
                `Data_Karyawan_${today}.csv`,
                buildEmployeesCsv(hrData.employees, canViewSensitive)
              );
              toast.success(tr('CSV data karyawan diunduh.', 'Employee CSV downloaded.'));
            }}
          >
            <Download className="h-4 w-4" />
            {tr('Export CSV', 'Export CSV')}
          </Button>
          {canManageHr && (
            <Button type="button" variant="accent" size="sm" onClick={openCreateEmployee}>
              <Plus className="h-4 w-4" />
              {tr('Tambah Karyawan', 'Add Employee')}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Karyawan Aktif', 'Active Employees')}</p>
            <p className="text-2xl font-bold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
              {activeEmployees.length}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {activeEmployees.filter((e) => e.employmentStatus === 'TETAP').length} Tetap ·{' '}
              {activeEmployees.filter((e) => e.employmentStatus !== 'TETAP').length} Kontrak/Probation
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Tingkat Kehadiran', 'Attendance Rate')}</p>
            <p className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
              {monthlyAttSummary.attendanceRatePct}%
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {monthlyAttSummary.hadirCount} Hadir · {monthlyAttSummary.terlambatCount} Terlambat
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Cuti Menunggu Approval', 'Pending Leave')}</p>
            <p className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1">
              {pendingLeavesCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {tr('perlu keputusan HR/Manager', 'awaiting HR/Manager decision')}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Kontrak Berakhir ≤30 Hr', 'Expiring ≤30 Days')}</p>
            <p
              className={`text-2xl font-bold tabular-nums mt-1 ${
                urgentContractCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-[#0B1B3A] dark:text-white'
              }`}
            >
              {urgentContractCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {divisionSummary.length} {tr('divisi aktif', 'active divisions')}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Module Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <ModuleTabBar
          lang={lang}
          activeValue={activeTab}
          onSelect={setActiveTab}
          items={[
            { value: 'employees', label: tr('Karyawan', 'Employees'), icon: Users },
            { value: 'attendance', label: tr('Absensi', 'Attendance'), icon: CalendarCheck },
            {
              value: 'leaves',
              label: tr('Cuti & Izin', 'Leave Requests'),
              icon: CalendarOff,
              badge:
                pendingLeavesCount > 0
                  ? {
                      count: pendingLeavesCount,
                      tone: 'warning',
                      tooltipId: `${pendingLeavesCount} pengajuan cuti menunggu persetujuan`,
                      tooltipEn: `${pendingLeavesCount} pending leave requests`,
                    }
                  : null,
            },
            {
              value: 'contracts',
              label: tr('Kontrak & Divisi', 'Contracts & Divisions'),
              icon: FileWarning,
              badge:
                urgentContractCount > 0
                  ? {
                      count: urgentContractCount,
                      tone: 'danger',
                      tooltipId: `${urgentContractCount} kontrak segera berakhir`,
                      tooltipEn: `${urgentContractCount} expiring contracts`,
                    }
                  : null,
            },
          ]}
        />

        {/* TAB 1: DIRECTORY */}
        <TabsContent value="employees" className="space-y-4">
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr('Cari NIK, nama, jabatan, atau divisi...', 'Search NIK, name, position, or division...')}
                className="pl-9"
              />
            </div>
            <NativeSelect
              className="md:w-52"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            >
              <option value="ALL">{tr('Semua Divisi', 'All Divisions')}</option>
              {HR_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </NativeSelect>
            <NativeSelect
              className="md:w-44"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ACTIVE">{tr('Semua Aktif', 'Active Only')}</option>
              <option value="ALL">{tr('Termasuk Resign', 'All Status')}</option>
              {Object.entries(EMPLOYMENT_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </NativeSelect>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('NIK / Karyawan', 'ID / Employee')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Jabatan & Divisi', 'Role & Division')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Kontak', 'Contact')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                    <th className="text-center px-4 py-2.5 font-medium">{tr('Sisa Cuti', 'Leave Left')}</th>
                    {canViewSensitive && (
                      <th className="text-right px-4 py-2.5 font-medium">{tr('Gaji Pokok', 'Base Salary')}</th>
                    )}
                    {canManageHr && (
                      <th className="text-right px-4 py-2.5 font-medium w-24">{tr('Aksi', 'Action')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {filteredEmployees.map((emp) => {
                    const bal = computeEmployeeLeaveBalance(emp, hrData.leaveRequests, currentYear);
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[#0B1B3A] dark:text-white">{emp.fullName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {emp.nik} · {tr('Masuk', 'Joined')} {emp.joinDate}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{emp.position}</div>
                          <div className="text-[11px] text-slate-500">{emp.department}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div>{emp.phone || '-'}</div>
                          <div className="text-[11px] text-slate-500">{emp.email || '-'}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusLabel
                            status={EMPLOYMENT_STATUS_LABELS[emp.employmentStatus]}
                            tone={
                              emp.employmentStatus === 'TETAP'
                                ? 'success'
                                : emp.employmentStatus === 'KONTRAK'
                                ? 'info'
                                : emp.employmentStatus === 'RESIGN'
                                ? 'danger'
                                : 'warning'
                            }
                          />
                        </td>
                        <td className="px-4 py-2.5 text-center tabular-nums">
                          <span className="font-semibold">{bal.remaining}</span>
                          <span className="text-slate-400"> / {bal.quota} {tr('hr', 'd')}</span>
                        </td>
                        {canViewSensitive && (
                          <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                            {formatCurrency(emp.baseSalaryIdr, 'IDR')}
                          </td>
                        )}
                        {canManageHr && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => openEditEmployee(emp)}
                                title={tr('Edit karyawan', 'Edit employee')}
                                aria-label={tr(`Edit ${emp.fullName}`, `Edit ${emp.fullName}`)}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-slate-400 hover:text-red-500"
                                onClick={() => setConfirmDeleteEmp(emp)}
                                title={tr('Hapus karyawan', 'Delete employee')}
                                aria-label={tr(`Hapus ${emp.fullName}`, `Delete ${emp.fullName}`)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredEmployees.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        {tr('Tidak ada data karyawan sesuai filter.', 'No employees match the current filter.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: ATTENDANCE */}
        <TabsContent value="attendance" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle>{tr('Input & Rekap Absensi Harian', 'Daily Attendance Sheet')}</CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tr(
                    `Rekap bulan ${attMonthKey}: ${monthlyAttSummary.hadirCount} Hadir · ${monthlyAttSummary.terlambatCount} Terlambat · ${monthlyAttSummary.izinCount} Izin · ${monthlyAttSummary.sakitCount} Sakit · ${monthlyAttSummary.cutiCount} Cuti · ${monthlyAttSummary.alphaCount} Alpha`,
                    `Month ${attMonthKey}: ${monthlyAttSummary.hadirCount} Present · ${monthlyAttSummary.terlambatCount} Late · ${monthlyAttSummary.izinCount} Permit · ${monthlyAttSummary.sakitCount} Sick · ${monthlyAttSummary.cutiCount} Leave · ${monthlyAttSummary.alphaCount} Absent`
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  className="w-40 h-9"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                />
                {canManageHr && (
                  <Button type="button" variant="outline" size="sm" onClick={markAllPresent}>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {tr('Tandai Semua Hadir', 'Mark All Present')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    downloadCsv(
                      `Rekap_Absensi_${attMonthKey}.csv`,
                      buildAttendanceCsv(hrData.employees, hrData.attendanceLogs, attMonthKey)
                    );
                    toast.success(tr('CSV rekap absensi diunduh.', 'Attendance CSV downloaded.'));
                  }}
                >
                  <Download className="h-4 w-4" />
                  {tr('Export Rekap', 'Export CSV')}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Karyawan', 'Employee')}</th>
                    <th className="text-left px-4 py-2.5 font-medium w-40">{tr('Status Kehadiran', 'Status')}</th>
                    <th className="text-left px-4 py-2.5 font-medium w-28">{tr('Jam Masuk', 'Check-In')}</th>
                    <th className="text-left px-4 py-2.5 font-medium w-28">{tr('Jam Pulang', 'Check-Out')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Catatan', 'Notes')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {activeEmployees.map((emp) => {
                    const log = hrData.attendanceLogs.find(
                      (l) => l.employeeId === emp.id && l.attendanceDate === attDate
                    );
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{emp.fullName}</div>
                          <div className="text-[11px] text-slate-500">{emp.nik} · {emp.department}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <NativeSelect
                            className="h-8 text-xs"
                            disabled={!canManageHr}
                            value={log?.status || ''}
                            onChange={(e) =>
                              upsertAttendance(emp.id, { status: e.target.value as AttendanceStatus })
                            }
                          >
                            <option value="">{tr('— Belum Diisi —', '— Unmarked —')}</option>
                            {ATTENDANCE_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </NativeSelect>
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            type="time"
                            className="h-8 text-xs"
                            disabled={!canManageHr}
                            value={log?.checkInTime || ''}
                            onChange={(e) =>
                              upsertAttendance(emp.id, { checkInTime: e.target.value })
                            }
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            type="time"
                            className="h-8 text-xs"
                            disabled={!canManageHr}
                            value={log?.checkOutTime || ''}
                            onChange={(e) =>
                              upsertAttendance(emp.id, { checkOutTime: e.target.value })
                            }
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            className="h-8 text-xs"
                            disabled={!canManageHr}
                            value={log?.notes || ''}
                            placeholder={tr('Keterangan opsional...', 'Optional note...')}
                            onChange={(e) => upsertAttendance(emp.id, { notes: e.target.value })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: LEAVE REQUESTS */}
        <TabsContent value="leaves" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{tr('Ajukan Cuti / Izin Karyawan', 'Submit Leave / Permit Request')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <Label>{tr('Karyawan', 'Employee')}</Label>
                  <NativeSelect
                    value={lvEmpId}
                    onChange={(e) => setLvEmpId(e.target.value)}
                    disabled={!canManageHr && selectableLeaveEmployees.length <= 1}
                  >
                    {selectableLeaveEmployees.length === 0 ? (
                      <option value="">{tr('Akun belum terhubung HR', 'No linked HR profile')}</option>
                    ) : (
                      selectableLeaveEmployees.map((e) => (
                        <option key={e.id} value={e.id}>{e.fullName}</option>
                      ))
                    )}
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('Jenis Pengajuan', 'Leave Type')}</Label>
                  <NativeSelect value={lvType} onChange={(e) => setLvType(e.target.value as LeaveType)}>
                    {Object.entries(LEAVE_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('Mulai', 'Start Date')}</Label>
                  <Input type="date" value={lvStart} onChange={(e) => setLvStart(e.target.value)} />
                </div>
                <div>
                  <Label>{tr('Selesai', 'End Date')}</Label>
                  <Input type="date" value={lvEnd} onChange={(e) => setLvEnd(e.target.value)} />
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-[#1F293B] px-3 py-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tr('Durasi', 'Days')}</span>
                    <span className="font-semibold tabular-nums">{lvDays} {tr('hari kerja', 'working d')}</span>
                  </div>
                  <div className="flex justify-between mt-0.5">
                    <span className="text-slate-500">{tr('Sisa Cuti', 'Remaining')}</span>
                    <span className="font-semibold text-[#1B5E99] dark:text-sky-400 tabular-nums">
                      {lvBalance.remainingAfterPending} / {lvBalance.quota}
                      {lvBalance.pending > 0 ? ` (${lvBalance.pending} pending)` : ''}
                    </span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div className="md:col-span-3">
                  <Label>{tr('Alasan Pengajuan', 'Reason')}</Label>
                  <Input
                    value={lvReason}
                    onChange={(e) => setLvReason(e.target.value)}
                    placeholder={tr('Contoh: Keperluan keluarga / kontrol kesehatan', 'e.g. Family matter / medical checkup')}
                  />
                </div>
                <Button type="button" onClick={handleSubmitLeave}>
                  <Plus className="h-4 w-4" />
                  {tr('Ajukan Cuti / Izin', 'Submit Request')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Riwayat & Persetujuan Cuti', 'Leave Approval Queue')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Karyawan', 'Employee')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Jenis', 'Type')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Tanggal', 'Dates')}</th>
                    <th className="text-center px-4 py-2.5 font-medium">{tr('Hari', 'Days')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Alasan', 'Reason')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Aksi', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {hrData.leaveRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{req.employeeName}</div>
                        <div className="text-[11px] text-slate-500">{req.department}</div>
                      </td>
                      <td className="px-4 py-2.5">{LEAVE_TYPE_LABELS[req.leaveType]}</td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {req.startDate} s/d {req.endDate}
                      </td>
                      <td className="px-4 py-2.5 text-center tabular-nums font-semibold">
                        {req.totalDays}
                      </td>
                      <td className="px-4 py-2.5 max-w-xs truncate">{req.reason}</td>
                      <td className="px-4 py-2.5">
                        <StatusLabel
                          status={req.status}
                          tone={
                            req.status === 'APPROVED'
                              ? 'success'
                              : req.status === 'REJECTED'
                              ? 'danger'
                              : 'warning'
                          }
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {req.status === 'PENDING' && canManageHr && (
                          <div className="inline-flex gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleReviewLeave(req.id, 'APPROVED')}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              {tr('Setujui', 'Approve')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => handleReviewLeave(req.id, 'REJECTED')}
                            >
                              <XCircle className="h-3.5 w-3.5 text-red-500" />
                            </Button>
                          </div>
                        )}
                        {req.status !== 'PENDING' && req.reviewedBy && (
                          <span className="text-[11px] text-slate-500">{req.reviewedBy}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {hrData.leaveRequests.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        {tr('Belum ada pengajuan cuti atau izin.', 'No leave requests yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: CONTRACTS & DIVISIONS */}
        <TabsContent value="contracts" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileWarning className="h-4 w-4 text-[#D9AA32]" />
                  {tr('Monitoring Kontrak & Dokumen Karyawan', 'Contract Expiry & Document Alerts')}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium">{tr('Karyawan', 'Employee')}</th>
                      <th className="text-left px-4 py-2.5 font-medium">{tr('Akhir Kontrak', 'End Date')}</th>
                      <th className="text-right px-4 py-2.5 font-medium">{tr('Sisa Hari', 'Days Left')}</th>
                      <th className="text-center px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                    {contractAlerts.map((a) => (
                      <tr key={a.employee.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{a.employee.fullName}</div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-1.5">
                            <span className="whitespace-nowrap">
                              {EMPLOYMENT_STATUS_LABELS[a.employee.employmentStatus]}
                            </span>
                            <span className="whitespace-nowrap">
                              · KTP: {a.employee.hasKtpDoc ? '✓' : '✗'}
                            </span>
                            <span className="whitespace-nowrap">
                              · {tr('Kontrak', 'Contract')}: {a.employee.hasContractDoc ? '✓' : '✗'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums">{a.employee.contractEndDate}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">
                          {a.daysRemaining} hr
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <StatusLabel
                            status={
                              a.severity === 'EXPIRED'
                                ? tr('Lewat', 'Expired')
                                : a.severity === 'URGENT'
                                ? tr('Perpanjang!', 'Renew!')
                                : a.severity === 'SOON'
                                ? tr('Segera', 'Soon')
                                : tr('Aman', 'OK')
                            }
                            tone={
                              a.severity === 'EXPIRED' || a.severity === 'URGENT'
                                ? 'danger'
                                : a.severity === 'SOON'
                                ? 'warning'
                                : 'success'
                            }
                          />
                        </td>
                      </tr>
                    ))}
                    {contractAlerts.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                          {tr('Tidak ada kontrak PKWT/Probation yang perlu dipantau.', 'No expiring contracts found.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                  {canViewSensitive
                    ? tr('Struktur Divisi & Beban Gaji Pokok', 'Division Headcount & Base Salary')
                    : tr('Struktur Divisi & Headcount', 'Division Headcount')}
                </CardTitle>
                {canViewSensitive && (
                  <span className="text-xs font-semibold tabular-nums text-[#0B1B3A] dark:text-white">
                    {formatCurrency(totalBasePayrollIdr, 'IDR')} / {tr('bln', 'mo')}
                  </span>
                )}
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium">{tr('Divisi', 'Division')}</th>
                      <th className="text-center px-4 py-2.5 font-medium">{tr('Aktif', 'Active')}</th>
                      <th className="text-center px-4 py-2.5 font-medium">{tr('Tetap / PKWT', 'Perm / Cont')}</th>
                      {canViewSensitive && (
                        <th className="text-right px-4 py-2.5 font-medium">{tr('Total Gaji Pokok', 'Base Payroll')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                    {divisionSummary.map((d) => (
                      <tr key={d.department} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 font-medium">{d.department}</td>
                        <td className="px-4 py-2.5 text-center tabular-nums font-semibold">
                          {d.activeCount}
                        </td>
                        <td className="px-4 py-2.5 text-center tabular-nums text-slate-500">
                          {d.permanentCount} / {d.contractOrProbationCount}
                        </td>
                        {canViewSensitive && (
                          <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                            {formatCurrency(d.totalBaseSalaryIdr, 'IDR')}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* ADD / EDIT EMPLOYEE MODAL */}
      <Dialog open={empModalOpen} onOpenChange={setEmpModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {empForm.id
                ? tr('Edit Data Karyawan', 'Edit Employee')
                : tr('Tambah Karyawan Baru', 'Add New Employee')}
            </DialogTitle>
            <DialogDescription>
              {tr(
                'Lengkapi profil kepegawaian, kontak darurat, status kontrak, dan data BPJS/NPWP.',
                'Fill in employment profile, emergency contact, contract terms, and BPJS/NPWP data.'
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>NIK</Label>
                <Input
                  value={empForm.nik}
                  onChange={(e) => setEmpForm((p) => ({ ...p, nik: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2">
                <Label>{tr('Nama Lengkap *', 'Full Name *')}</Label>
                <Input
                  value={empForm.fullName}
                  onChange={(e) => setEmpForm((p) => ({ ...p, fullName: e.target.value }))}
                  placeholder="Contoh: Ahmad Pratama"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>{tr('Divisi', 'Division')}</Label>
                <NativeSelect
                  value={empForm.department}
                  onChange={(e) => setEmpForm((p) => ({ ...p, department: e.target.value }))}
                >
                  {HR_DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Label>{tr('Jabatan *', 'Position *')}</Label>
                <Input
                  value={empForm.position}
                  onChange={(e) => setEmpForm((p) => ({ ...p, position: e.target.value }))}
                  placeholder="Sales Executive"
                />
              </div>
              <div>
                <Label>{tr('Status Kerja', 'Employment Status')}</Label>
                <NativeSelect
                  value={empForm.employmentStatus}
                  onChange={(e) =>
                    setEmpForm((p) => ({
                      ...p,
                      employmentStatus: e.target.value as EmploymentStatus,
                    }))
                  }
                >
                  {Object.entries(EMPLOYMENT_STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>{tr('Tanggal Masuk', 'Join Date')}</Label>
                <Input
                  type="date"
                  value={empForm.joinDate}
                  onChange={(e) => setEmpForm((p) => ({ ...p, joinDate: e.target.value }))}
                />
              </div>
              <div>
                <Label>{tr('Berakhir Kontrak', 'Contract End')}</Label>
                <Input
                  type="date"
                  disabled={empForm.employmentStatus === 'TETAP'}
                  value={empForm.contractEndDate}
                  onChange={(e) => setEmpForm((p) => ({ ...p, contractEndDate: e.target.value }))}
                />
              </div>
              <div>
                <Label>{tr('Kuota Cuti / Thn', 'Annual Leave Quota')}</Label>
                <Input
                  type="number"
                  value={empForm.annualLeaveQuota}
                  onChange={(e) => setEmpForm((p) => ({ ...p, annualLeaveQuota: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>{tr('Email', 'Email')}</Label>
                <Input
                  value={empForm.email}
                  onChange={(e) => setEmpForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="nama@domestiqhub.com"
                />
              </div>
              <div>
                <Label>{tr('No. HP / WhatsApp', 'Phone / WA')}</Label>
                <Input
                  value={empForm.phone}
                  onChange={(e) => setEmpForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="0812-xxxx-xxxx"
                />
              </div>
              <div>
                <Label>{tr('Gaji Pokok (IDR)', 'Base Salary (IDR)')}</Label>
                <Input
                  type="number"
                  value={empForm.baseSalaryIdr}
                  onChange={(e) => setEmpForm((p) => ({ ...p, baseSalaryIdr: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>NPWP</Label>
                <Input
                  value={empForm.npwp}
                  onChange={(e) => setEmpForm((p) => ({ ...p, npwp: e.target.value }))}
                />
              </div>
              <div>
                <Label>BPJS Kesehatan</Label>
                <Input
                  value={empForm.bpjsKesehatan}
                  onChange={(e) => setEmpForm((p) => ({ ...p, bpjsKesehatan: e.target.value }))}
                />
              </div>
              <div>
                <Label>BPJS Ketenagakerjaan</Label>
                <Input
                  value={empForm.bpjsKetenagakerjaan}
                  onChange={(e) =>
                    setEmpForm((p) => ({ ...p, bpjsKetenagakerjaan: e.target.value }))
                  }
                />
              </div>
            </div>
            <div>
              <Label>{tr('Alamat Domisili', 'Address')}</Label>
              <Textarea
                rows={2}
                value={empForm.address}
                onChange={(e) => setEmpForm((p) => ({ ...p, address: e.target.value }))}
              />
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={empForm.hasKtpDoc}
                  onChange={(e) => setEmpForm((p) => ({ ...p, hasKtpDoc: e.target.checked }))}
                />
                {tr('Dokumen KTP Lengkap', 'KTP Document on File')}
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={empForm.hasContractDoc}
                  onChange={(e) => setEmpForm((p) => ({ ...p, hasContractDoc: e.target.checked }))}
                />
                {tr('Surat Kontrak / PKWT Ditandatangani', 'Signed Contract on File')}
              </label>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEmpModalOpen(false)}>
              {tr('Batal', 'Cancel')}
            </Button>
            <Button type="button" variant="accent" onClick={handleSaveEmployee}>
              {empForm.id ? tr('Simpan Perubahan', 'Save Changes') : tr('Tambahkan Karyawan', 'Create Employee')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* DELETE CONFIRMATION DIALOG */}
      <Dialog
        open={Boolean(confirmDeleteEmp)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteEmp(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr('Konfirmasi Hapus Karyawan', 'Confirm Delete Employee')}</DialogTitle>
            <DialogDescription>
              {tr(
                `Hapus data ${confirmDeleteEmp?.fullName || ''} beserta seluruh riwayat absensi dan pengajuan cutinya? Tindakan ini tidak dapat dibatalkan.`,
                `Delete ${confirmDeleteEmp?.fullName || ''} along with all attendance logs and leave history? This action cannot be undone.`
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteEmp(null)}>
              {tr('Batal', 'Cancel')}
            </Button>
            <Button type="button" variant="destructive" onClick={handleConfirmDeleteEmployee}>
              {tr('Ya, Hapus Data', 'Yes, Delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

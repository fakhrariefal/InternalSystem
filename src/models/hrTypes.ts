export type EmploymentStatus = 'TETAP' | 'KONTRAK' | 'PROBATION' | 'MAGANG' | 'RESIGN';

export type AttendanceStatus = 'HADIR' | 'TERLAMBAT' | 'IZIN' | 'SAKIT' | 'CUTI' | 'ALPHA';

export type LeaveType =
  | 'CUTI_TAHUNAN'
  | 'IZIN'
  | 'SAKIT'
  | 'CUTI_MELAHIRKAN'
  | 'CUTI_KHUSUS';

export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface HrEmployee {
  id: string;
  nik: string;
  fullName: string;
  email?: string;
  phone?: string;
  department: string;
  position: string;
  employmentStatus: EmploymentStatus;
  joinDate: string; // YYYY-MM-DD
  contractEndDate?: string; // YYYY-MM-DD
  managerName?: string;
  linkedUserId?: string;
  baseSalaryIdr: number;
  annualLeaveQuota: number;
  npwp?: string;
  bpjsKesehatan?: string;
  bpjsKetenagakerjaan?: string;
  hasKtpDoc: boolean;
  hasContractDoc: boolean;
  address?: string;
  emergencyContact?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrAttendanceLog {
  id: string;
  employeeId: string;
  attendanceDate: string; // YYYY-MM-DD
  status: AttendanceStatus;
  checkInTime?: string; // HH:mm
  checkOutTime?: string; // HH:mm
  notes?: string;
  createdAt: string;
}

export interface HrLeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  leaveType: LeaveType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totalDays: number;
  reason: string;
  status: LeaveRequestStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrWorkspaceData {
  employees: HrEmployee[];
  attendanceLogs: HrAttendanceLog[];
  leaveRequests: HrLeaveRequest[];
}

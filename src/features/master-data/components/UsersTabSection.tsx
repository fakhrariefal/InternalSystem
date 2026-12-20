import { Download, Mail, Pencil, Trash2, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  Button,
  Card,
  CardContent,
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
  TabsContent,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { ALL_ROLES, getRoleDescription } from '../../../models/rbac';
import type { UserProfile, UserRole } from '../../../models/types';
import { exportTableToCsv } from '../../../services/exportService';
import type { MasterBulkSelection } from './masterDataShared';

export interface UsersTabSectionProps {
  totalUsersCount: number;
  filteredUsers: UserProfile[];
  selectableUserIds: string[];
  currentUser: UserProfile | null;
  canManageUsers: boolean;
  selection: MasterBulkSelection;
  onOpenCreate: () => void;
  onOpenEdit: (user: UserProfile) => void;
  onUpdateUserRole: ErpController['updateUserRole'];
  onSendEmployeeInviteLink: ErpController['sendEmployeeInviteLink'];
  onBulkDeleteUsers: ErpController['bulkDeleteUsers'];
  onRequestDelete: (user: UserProfile) => void;
}

export function UsersTabSection({
  totalUsersCount,
  filteredUsers,
  selectableUserIds,
  currentUser,
  canManageUsers,
  selection,
  onOpenCreate,
  onOpenEdit,
  onUpdateUserRole,
  onSendEmployeeInviteLink,
  onBulkDeleteUsers,
  onRequestDelete,
}: UsersTabSectionProps) {
  return (
    <TabsContent value="users" className="space-y-3">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
            Manajemen User &amp; Assign Role RBAC ({totalUsersCount})
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {canManageUsers || currentUser?.role === 'Manager'
              ? 'Tambahkan email Google karyawan dan tentukan role aksesnya. Pengguna otomatis memperoleh role tersebut saat masuk.'
              : 'Anda melihat profil akun Anda sendiri. Daftar seluruh user & pengaturan role hanya dapat diakses oleh Direktur atau Manager.'}
          </p>
        </div>
        {canManageUsers && (
          <Button type="button" size="sm" onClick={onOpenCreate} className="w-full sm:w-auto shrink-0">
            <UserPlus className="h-4 w-4" />
            Tambah User
          </Button>
        )}
      </div>

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="pengguna"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-usr-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              const picked = filteredUsers.filter((u) => selection.isSelected(u.uid));
              exportTableToCsv(
                'Master_User_Terpilih',
                ['Nama Lengkap', 'Email', 'Departemen', 'Role', 'Status'],
                picked.map((u) => [u.displayName, u.email, u.department || '-', u.role, u.active ? 'Aktif' : 'Nonaktif'])
              );
              toast.success(`${picked.length} user diekspor ke CSV.`);
            },
          },
          ...(canManageUsers
            ? [
                {
                  id: 'delete-usr',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const ids = Array.from(selection.selectedIds);
                    const ok = await onBulkDeleteUsers(ids);
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile User Select All + Bounded Scroll Cards */}
      {canManageUsers && selectableUserIds.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={selection.allVisibleSelected}
              indeterminate={selection.someVisibleSelected}
              onChange={selection.toggleAllVisible}
              ariaLabel="Pilih semua pengguna"
            />
            <span>Pilih Semua ({selectableUserIds.length})</span>
          </label>
          {selection.selectedCount > 0 && (
            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
              {selection.selectedCount} dipilih
            </span>
          )}
        </div>
      )}

      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {filteredUsers.map((u) => {
          const isSelf = currentUser?.uid === u.uid;
          return (
            <Card
              key={`m_usr_${u.uid}`}
              className={selection.isSelected(u.uid) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
            >
              <CardContent className="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {canManageUsers && !isSelf && (
                      <SelectCheckbox
                        checked={selection.isSelected(u.uid)}
                        onChange={() => selection.toggleOne(u.uid)}
                        ariaLabel={`Pilih user ${u.displayName}`}
                        className="mt-0.5"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                        {u.displayName}
                        {isSelf && (
                          <span className="ml-1.5 text-[10px] font-semibold text-[#1B5E99] dark:text-sky-400">
                            (Akun Anda)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{u.email}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Dept: {u.department || '-'}
                      </div>
                    </div>
                  </div>
                  {canManageUsers && !isSelf ? (
                    <button
                      type="button"
                      onClick={() => void onUpdateUserRole(u.uid, u.role, !u.active)}
                      className="cursor-pointer shrink-0"
                    >
                      <StatusLabel
                        status={u.active ? 'Aktif' : 'Nonaktif'}
                        tone={u.active ? 'success' : 'neutral'}
                      />
                    </button>
                  ) : (
                    <StatusLabel
                      status={u.active ? 'Aktif' : 'Nonaktif'}
                      tone={u.active ? 'success' : 'neutral'}
                    />
                  )}
                </div>

                {canManageUsers ? (
                  <div className="space-y-1">
                    <Label className="text-[11px] text-slate-500 dark:text-slate-400">Role RBAC</Label>
                    <NativeSelect
                      aria-label={`Ubah role mobile untuk ${u.displayName}`}
                      value={u.role}
                      disabled={isSelf}
                      onChange={(e) =>
                        void onUpdateUserRole(u.uid, e.target.value as UserRole, u.active)
                      }
                    >
                      {ALL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                ) : (
                  <StatusLabel status={u.role} tone="info" />
                )}

                {canManageUsers && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Kirim link atur password ${u.email}`}
                      onClick={() => void onSendEmployeeInviteLink(u.email)}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Kirim Link Atur Password
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => onOpenEdit(u)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit User
                    </Button>
                    {!isSelf && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onRequestDelete(u)}
                        className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Desktop User Table */}
      <Card className="hidden md:block">
        <div className="erp-table-scroll max-h-[540px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                {canManageUsers && (
                  <th className="py-3 pl-4 pr-2 w-10">
                    <SelectCheckbox
                      checked={selection.allVisibleSelected}
                      indeterminate={selection.someVisibleSelected}
                      onChange={selection.toggleAllVisible}
                      ariaLabel="Pilih semua pengguna"
                    />
                  </th>
                )}
                <th className="py-3 px-4 font-semibold">Nama &amp; Email</th>
                <th className="py-3 px-3 font-semibold">Departemen</th>
                <th className="py-3 px-3 font-semibold">Role</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                {canManageUsers && <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filteredUsers.map((u) => {
                const isSelf = currentUser?.uid === u.uid;
                return (
                  <tr
                    key={u.uid}
                    className={selection.isSelected(u.uid) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'}
                  >
                    {canManageUsers && (
                      <td className="py-3 pl-4 pr-2">
                        {!isSelf && (
                          <SelectCheckbox
                            checked={selection.isSelected(u.uid)}
                            onChange={() => selection.toggleOne(u.uid)}
                            ariaLabel={`Pilih user ${u.displayName}`}
                          />
                        )}
                      </td>
                    )}
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {u.displayName}
                        {isSelf && (
                          <span className="ml-2 text-[10px] font-semibold text-[#1B5E99] dark:text-sky-400">
                            (Akun Anda)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{u.email}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400">{u.department || '-'}</td>
                    <td className="py-3 px-3">
                      {canManageUsers ? (
                        <NativeSelect
                          aria-label={`Ubah role untuk ${u.displayName}`}
                          value={u.role}
                          disabled={isSelf}
                          onChange={(e) =>
                            void onUpdateUserRole(u.uid, e.target.value as UserRole, u.active)
                          }
                          className="min-h-[34px] h-9 w-44 text-xs"
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </NativeSelect>
                      ) : (
                        <StatusLabel status={u.role} tone="info" />
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {canManageUsers && !isSelf ? (
                        <button
                          type="button"
                          aria-label={`Toggle status aktif untuk ${u.displayName}`}
                          onClick={() => void onUpdateUserRole(u.uid, u.role, !u.active)}
                          className="cursor-pointer"
                          title="Klik untuk ubah status aktif/nonaktif"
                        >
                          <StatusLabel
                            status={u.active ? 'Aktif' : 'Nonaktif'}
                            tone={u.active ? 'success' : 'neutral'}
                          />
                        </button>
                      ) : (
                        <StatusLabel
                          status={u.active ? 'Aktif' : 'Nonaktif'}
                          tone={u.active ? 'success' : 'neutral'}
                        />
                      )}
                    </td>
                    {canManageUsers && (
                      <td className="sticky-action-col py-3 px-4 text-right space-x-1 whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Kirim link atur password ${u.email}`}
                          title="Kirim Link Atur Password / Undangan"
                          onClick={() => void onSendEmployeeInviteLink(u.email)}
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Link Password
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit user ${u.displayName}`}
                          onClick={() => onOpenEdit(u)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {!isSelf && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus user ${u.displayName}`}
                            onClick={() => onRequestDelete(u)}
                            className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </TabsContent>
  );
}

export interface UserFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingUser: UserProfile | null;
  currentUserUid?: string;
  onSaveUserAccount: ErpController['saveUserAccount'];
}

export function UserFormDialog({
  open,
  onOpenChange,
  editingUser,
  currentUserUid,
  onSaveUserAccount,
}: UserFormDialogProps) {
  const [uDisplayName, setUDisplayName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uDepartment, setUDepartment] = useState('');
  const [uRole, setURole] = useState<UserRole>('Purchasing');
  const [uActive, setUActive] = useState(true);

  useEffect(() => {
    if (!open) return;
    const usr = editingUser;
    setUDisplayName(usr?.displayName || '');
    setUEmail(usr?.email || '');
    setUDepartment(usr?.department || 'Procurement');
    setURole(usr?.role || 'Purchasing');
    setUActive(usr ? usr.active : true);
  }, [open, editingUser]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" structured>
        <DialogHeader structured>
          <DialogTitle>{editingUser ? 'Edit Pengguna' : 'Tambah User Baru'}</DialogTitle>
          <DialogDescription>
            Daftarkan akun Google karyawan beserta departemen dan hak akses RBAC.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await onSaveUserAccount({
              isNew: !editingUser,
              uid: editingUser?.uid,
              displayName: uDisplayName,
              email: uEmail,
              department: uDepartment,
              role: uRole,
              active: uActive,
            });
            if (ok) {
              onOpenChange(false);
            }
          }}
        >
          <DialogBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="usr-name">Nama Lengkap *</Label>
                <Input
                  id="usr-name"
                  required
                  placeholder="Contoh: Budi Santoso"
                  value={uDisplayName}
                  onChange={(e) => setUDisplayName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="usr-email">Email Google *</Label>
                <Input
                  id="usr-email"
                  type="email"
                  required
                  disabled={Boolean(editingUser)}
                  placeholder="nama@domestiqhub.com"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="usr-dept">Departemen</Label>
                <Input
                  id="usr-dept"
                  placeholder="Contoh: Procurement / Warehouse"
                  value={uDepartment}
                  onChange={(e) => setUDepartment(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="usr-role">Role RBAC</Label>
                <NativeSelect
                  id="usr-role"
                  value={uRole}
                  disabled={editingUser?.uid === currentUserUid}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] rounded-lg px-3.5 py-2.5">
              {getRoleDescription(uRole)}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="usr-active">Status Akun</Label>
              <NativeSelect
                id="usr-active"
                value={uActive ? 'true' : 'false'}
                disabled={editingUser?.uid === currentUserUid}
                onChange={(e) => setUActive(e.target.value === 'true')}
              >
                <option value="true">Aktif</option>
                <option value="false">Nonaktif</option>
              </NativeSelect>
            </div>
          </DialogBody>

          <DialogFooter className="sm:justify-end">
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Batal
              </Button>
              <Button type="submit" variant="accent">
                Simpan User
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

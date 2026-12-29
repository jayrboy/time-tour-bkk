"use client";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Switch,
  Stack,
} from "@mui/material";
import { LockKeyhole, UsersRound, Plus, Pencil, Trash2 } from "lucide-react";
import { roles, type Account } from "../platform";
import { useAdmin, useResource, useSave } from "./client";
import PasswordField from "./PasswordField";
import styles from "./Access.module.css";

type User = Account & { displayName?: string; disabled?: boolean };
type Action =
  | { kind: "createAccount" }
  | { kind: "updateAccount" | "deleteAccount"; user: User };

function AccountDialog({
  action,
  refresh,
  close,
}: {
  action: Action;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { t } = useAdmin();
  const { save, busy } = useSave(refresh);
  const [error, setError] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [hasConfirmation, setHasConfirmation] = useState(false);
  const creating = action.kind === "createAccount";
  const passwordRequired = creating || hasPassword || hasConfirmation;
  const deleting = action.kind === "deleteAccount";
  const user = creating ? null : action.user;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const get = (name: string) => String(form.get(name) ?? "");
    const id = user?.id ?? get("id").trim().toLowerCase();
    const password = get("password");
    if (!deleting) {
      if (
        (creating || password) &&
        (!password.trim() || password.length < 12 || password.length > 160)
      ) {
        setError(
          t(
            "Choose a password of 12–160 characters.",
            "ตั้งรหัสผ่าน 12–160 ตัวอักษร",
          ),
        );
        return;
      }
      if (password !== get("confirmPassword")) {
        setError(t("Passwords do not match.", "รหัสผ่านทั้งสองช่องไม่ตรงกัน"));
        return;
      }
    }
    setError("");
    const fields = deleting
      ? { id }
      : {
          id,
          displayName: get("displayName").trim(),
          role: get("role"),
          enabled: form.has("enabled"),
          ...(password ? { password } : {}),
        };
    if (await save(action.kind, fields)) close();
  };
  return (
    <Dialog
      open
      fullWidth
      maxWidth="xs"
      onClose={() => {
        if (!busy) close();
      }}
      aria-labelledby="account-title"
    >
      <form onSubmit={submit}>
        <DialogTitle id="account-title">
          {creating
            ? t("Add account", "เพิ่มบัญชี")
            : deleting
              ? t("Delete account", "ลบบัญชี")
              : t("Edit account", "แก้ไขบัญชี")}
        </DialogTitle>
        <DialogContent>
          {deleting ? (
            <Stack spacing={2}>
              <strong>
                {user?.id} · {user?.role}
              </strong>
              <Alert severity="warning">
                {t(
                  "This account will be signed out on all devices and removed from the list. Its username cannot be reused. Activity history will be kept.",
                  "บัญชีนี้จะออกจากระบบทุกอุปกรณ์และถูกนำออกจากรายการ ชื่อบัญชีนี้จะใช้ซ้ำไม่ได้ ระบบจะเก็บประวัติการทำงานไว้",
                )}
              </Alert>
            </Stack>
          ) : (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField
                name="id"
                label={t("Username", "ชื่อบัญชี")}
                defaultValue={user?.id ?? ""}
                autoComplete="off"
                required={creating}
                slotProps={{
                  htmlInput: {
                    readOnly: !creating,
                    minLength: 3,
                    maxLength: 40,
                    autoCapitalize: "none",
                    spellCheck: false,
                    pattern: "[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,39}",
                  },
                }}
                helperText={
                  creating
                    ? t(
                        "3–40 characters. Start with a letter or number. You can also use . _ -",
                        "ใช้ a–z หรือ 0–9 รวม 3–40 ตัวอักษร ใส่จุด ขีดล่าง หรือขีดกลางได้หลังตัวแรก",
                      )
                    : t("Username cannot be changed.", "เปลี่ยนชื่อบัญชีไม่ได้")
                }
              />
              <TextField
                name="displayName"
                label={t("Display name", "ชื่อที่แสดง")}
                defaultValue={user?.displayName ?? ""}
                slotProps={{ htmlInput: { maxLength: 80 } }}
              />
              <TextField
                select
                required
                name="role"
                label={t("Role", "บทบาท")}
                defaultValue={user?.role ?? "staff"}
                slotProps={{ select: { native: true } }}
              >
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </TextField>
              <FormControlLabel
                control={
                  <Switch name="enabled" defaultChecked={!user?.disabled} />
                }
                label={t("Enabled", "เปิดใช้งาน")}
              />
              <PasswordField
                t={t}
                required={passwordRequired}
                onFilledChange={setHasPassword}
                label={t("New password", "รหัสผ่านใหม่")}
                helperText={
                  creating
                    ? t("12–160 characters", "12–160 ตัวอักษร")
                    : t(
                        "Leave both password fields blank to keep the current password.",
                        "เว้นช่องรหัสผ่านทั้งสองช่องว่างไว้เพื่อใช้รหัสเดิม",
                      )
                }
              />
              <PasswordField
                t={t}
                required={passwordRequired}
                onFilledChange={setHasConfirmation}
                name="confirmPassword"
                label={t("Confirm password", "ยืนยันรหัสผ่าน")}
              />
              {!creating && (
                <small>
                  {t(
                    "Saving signs this account out on every device.",
                    "การบันทึกจะทำให้บัญชีนี้ออกจากระบบทุกอุปกรณ์",
                  )}
                </small>
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button type="button" disabled={busy} onClick={close}>
            {t("Cancel", "ยกเลิก")}
          </Button>
          <Button
            disabled={busy}
            variant="contained"
            color={deleting ? "error" : "primary"}
            type="submit"
          >
            {creating
              ? t("Create account", "สร้างบัญชี")
              : deleting
                ? t("Delete account", "ลบบัญชี")
                : t("Save and sign out", "บันทึกและออกจากระบบ")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export default function Access() {
  const { t, session } = useAdmin();
  const { data, refresh } = useResource<{ items: User[] }>("accounts");
  const [dialog, open] = useState<Action | null>(null);
  if (!data)
    return <LinearProgress aria-label={t("Loading accounts", "กำลังโหลดบัญชี")} />;
  const count = data.items.filter((a) => !a.disabled).length;
  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <h3>
          <UsersRound size={19} />
          {t("Staff accounts", "บัญชีเจ้าหน้าที่")}
          <small className={styles.you}>
            {t(
              `${count} of ${data.items.length} enabled`,
              `เปิดใช้ ${count} จาก ${data.items.length} บัญชี`,
            )}
          </small>
        </h3>
        <Button
          variant="contained"
          startIcon={<Plus size={17} />}
          onClick={() => open({ kind: "createAccount" })}
        >
          {t("Add account", "เพิ่มบัญชี")}
        </Button>
      </div>
      <div className={styles.scroll}>
        <table aria-label={t("Account permissions", "สิทธิ์ผู้ใช้")}>
          <thead>
            <tr>
              <th scope="col">{t("Account", "บัญชี")}</th>
              <th scope="col">{t("Role", "บทบาท")}</th>
              <th scope="col">{t("Status", "สถานะ")}</th>
              <th scope="col">{t("Actions", "จัดการ")}</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((user) => {
              const { id, role, displayName, disabled } = user;
              const self = id === session.user.id;
              return (
                <tr key={id}>
                  <th scope="row">
                    <span>{id}</span>
                    {self && (
                      <small className={styles.you}>{t("You", "คุณ")}</small>
                    )}
                    {displayName && (
                      <small className={styles.name}>{displayName}</small>
                    )}
                  </th>
                  <td>{role}</td>
                  <td>
                    <span className={styles.status} data-on={!disabled}>
                      {disabled ? t("Disabled", "ปิดใช้") : t("Enabled", "เปิดใช้")}
                    </span>
                  </td>
                  <td>
                    {self || id === "admin" ? (
                      <span className={styles.locked}>
                        <LockKeyhole
                          size={15}
                          aria-label={t("Protected", "ล็อกไว้")}
                        />
                        <span>{t("Protected", "ล็อกไว้")}</span>
                      </span>
                    ) : (
                      <div className={styles.controls}>
                        <IconButton
                          aria-label={t("Edit ", "แก้ไข ") + id}
                          color="primary"
                          onClick={() => open({ kind: "updateAccount", user })}
                        >
                          <Pencil size={17} />
                        </IconButton>
                        <IconButton
                          aria-label={t("Delete ", "ลบ ") + id}
                          color="error"
                          onClick={() => open({ kind: "deleteAccount", user })}
                        >
                          <Trash2 size={17} />
                        </IconButton>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {dialog && (
        <AccountDialog
          action={dialog}
          refresh={refresh}
          close={() => open(null)}
        />
      )}
    </section>
  );
}

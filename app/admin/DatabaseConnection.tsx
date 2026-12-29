import { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { Copy, ExternalLink, Eye, EyeOff, Settings2 } from "lucide-react";
import { useAdmin } from "./client";
import { prepareConnection, type ConnectionInput } from "./mongo-uri";

const settings =
  "https://vercel.com/jayrboys-projects/time-tour-bkk/settings/environment-variables";

function ConnectionEditor({ close }: { close: () => void }) {
  const { t } = useAdmin();
  const [input, setInput] = useState<ConnectionInput>({ uri: "" });
  const [visible, reveal] = useState(false);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const prepared = prepareConnection(input);
  const paste = "uri" in input;
  const problems = {
    missing: "",
    database: t(
      "Use timetourbkk or leave the database path empty.",
      "ระบุฐาน timetourbkk หรือเว้นชื่อฐานไว้",
    ),
    tls: t(
      "Enable TLS for the database connection.",
      "เปิด TLS สำหรับการเชื่อมต่อฐานข้อมูล",
    ),
    options: t(
      "Check for duplicate or unsupported URI options.",
      "ตรวจสอบตัวเลือกใน URI ที่ซ้ำหรือไม่รองรับ",
    ),
    format: paste
      ? t(
          "Check the MongoDB URI, including the username and encoded password.",
          "ตรวจสอบ URI รวมถึงชื่อผู้ใช้และรหัสผ่านที่เข้ารหัสอักขระพิเศษแล้ว",
        )
      : t(
          "Use a valid cluster hostname and check your credentials.",
          "ตรวจสอบชื่อโฮสต์และข้อมูลบัญชีของฐานข้อมูล",
        ),
  };
  const issue = "error" in prepared ? problems[prepared.error] : "";

  function edit(next: ConnectionInput) {
    setInput(next);
    setCopy("idle");
  }
  async function copyUri() {
    if (!("uri" in prepared)) return;
    try {
      await navigator.clipboard.writeText(prepared.uri);
      reveal(false);
      setCopy("done");
    } catch {
      setCopy("failed");
    }
  }
  return (
    <Dialog
      open
      onClose={close}
      fullWidth
      maxWidth="sm"
      slotProps={{ paper: { sx: { m: { xs: 1.5, sm: 4 }, width: "100%" } } }}
    >
      <DialogTitle>{t("MongoDB connection", "การเชื่อมต่อ MongoDB")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.25}>
          <Typography variant="body2" color="text.secondary">
            {t(
              "Prepare a new URI for timetourbkk in this browser. This checks the format only and leaves the current database unchanged.",
              "เตรียม URI สำหรับ timetourbkk ในเบราว์เซอร์นี้ ระบบตรวจเฉพาะรูปแบบ ยังไม่เชื่อมต่อหรือเปลี่ยนฐานที่ใช้งานอยู่",
            )}
          </Typography>
          <Tabs
            value={paste ? 0 : 1}
            variant="fullWidth"
            aria-label={t("Connection method", "วิธีระบุการเชื่อมต่อ")}
            onChange={(_, mode) => {
              reveal(false);
              edit(
                mode === 0
                  ? { uri: "" }
                  : { host: "", username: "", password: "" },
              );
            }}
          >
            <Tab label={t("Paste URI", "วาง URI")} />
            <Tab label={t("Username and password", "ชื่อผู้ใช้และรหัสผ่าน")} />
          </Tabs>
          {!paste && (
            <>
              <TextField
                required
                label={t("Cluster host", "โฮสต์คลัสเตอร์")}
                placeholder="cluster0.example.mongodb.net"
                autoComplete="off"
                value={input.host}
                slotProps={{
                  htmlInput: {
                    maxLength: 253,
                    spellCheck: false,
                    autoCapitalize: "none",
                  },
                }}
                onChange={(e) => edit({ ...input, host: e.target.value })}
                helperText={t(
                  "Atlas hostname only, without mongodb+srv://",
                  "กรอกชื่อโฮสต์ Atlas โดยไม่ต้องใส่ mongodb+srv://",
                )}
              />
              <TextField
                required
                label={t("Username", "ชื่อผู้ใช้ฐานข้อมูล")}
                autoComplete="off"
                value={input.username}
                onChange={(e) => edit({ ...input, username: e.target.value })}
                slotProps={{
                  htmlInput: {
                    maxLength: 256,
                    spellCheck: false,
                    autoCapitalize: "none",
                  },
                }}
              />
            </>
          )}
          <TextField
            key={paste ? "uri" : "password"}
            required
            type={visible ? "text" : "password"}
            autoComplete="new-password"
            label={paste ? "MongoDB URI" : t("Password", "รหัสผ่านฐานข้อมูล")}
            value={paste ? input.uri : input.password}
            placeholder={paste ? "mongodb+srv://…" : undefined}
            onChange={(e) =>
              edit(
                paste
                  ? { uri: e.target.value }
                  : { ...input, password: e.target.value },
              )
            }
            error={!!issue}
            helperText={
              issue ||
              (!paste &&
                t(
                  "Enter the original password. Special characters are encoded automatically.",
                  "กรอกรหัสผ่านจริง ระบบจะแปลงอักขระพิเศษให้โดยอัตโนมัติ",
                ))
            }
            slotProps={{
              htmlInput: {
                maxLength: paste ? 4096 : 1024,
                spellCheck: false,
                autoCapitalize: "none",
                autoCorrect: "off",
              },
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      edge="end"
                      aria-label={
                        visible
                          ? t("Hide value", "ซ่อนค่า")
                          : t("Show value", "แสดงค่า")
                      }
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => reveal(!visible)}
                    >
                      {visible ? <Eye size={20} /> : <EyeOff size={20} />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          {"hosts" in prepared && (
            <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
              {prepared.hosts} / timetourbkk
            </Typography>
          )}
          <Typography variant="body2" color="text.secondary">
            {t(
              "Copy the URI into MONGODB_URI in Vercel for Production only, then redeploy. Closing this window clears the fields.",
              "คัดลอก URI ไปวางใน MONGODB_URI บน Vercel เฉพาะ Production แล้ว Deploy ใหม่ เมื่อปิดหน้าต่างนี้ระบบจะล้างช่องที่กรอก",
            )}
          </Typography>
          {copy === "done" && (
            <Alert severity="success">
              {t(
                "URI copied. Your clipboard now contains the password.",
                "คัดลอก URI แล้ว คลิปบอร์ดมีรหัสผ่านอยู่",
              )}
            </Alert>
          )}
          {copy === "failed" && (
            <Alert severity="error">
              {t(
                "Allow clipboard access and try again.",
                "อนุญาตให้เบราว์เซอร์ใช้คลิปบอร์ดแล้วลองอีกครั้ง",
              )}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions
        disableSpacing
        sx={{ flexWrap: "wrap", gap: 1, px: 2, pb: 2 }}
      >
        <Button onClick={close}>{t("Close", "ปิด")}</Button>
        <Button
          href={settings}
          target="_blank"
          rel="noopener noreferrer"
          endIcon={<ExternalLink size={16} />}
        >
          {t("Open Vercel", "เปิด Vercel")}
        </Button>
        <Button
          variant="contained"
          startIcon={<Copy size={16} />}
          disabled={"error" in prepared}
          onClick={copyUri}
        >
          {t("Copy URI", "คัดลอก URI")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function DatabaseConnection() {
  const { t } = useAdmin();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="contained"
        size="small"
        startIcon={<Settings2 size={16} />}
        onClick={() => setOpen(true)}
      >
        {t("Configure connection", "ตั้งค่าการเชื่อมต่อ")}
      </Button>
      {open && <ConnectionEditor close={() => setOpen(false)} />}
    </>
  );
}

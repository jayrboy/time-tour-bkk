import { useRef, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  LinearProgress,
  Stack,
} from "@mui/material";
import { Download, Upload } from "lucide-react";
import type { Values } from "../server/settings";
import type { MasterItem, Pickup } from "../master-data";
import type { ImportPreview, MasterGroup } from "./master-excel";
import { useAdmin, type Translate } from "./client";
import { fileAudit } from "./file-audit";
import styles from "./MasterData.module.css";

type Props = {
  group: MasterGroup;
  values: Values;
  apply: (rows: MasterItem[], id: string) => void;
};
function describe(row: MasterItem | Pickup, t: Translate) {
  return [
    ...row.name,
    row.active ? t("On", "เปิด") : t("Off", "ปิด"),
    ...("point" in row
      ? [
          row.point.join(", "),
          row.bangkok
            ? t("Bangkok", "กรุงเทพฯ")
            : t("Outside Bangkok", "นอกกรุงเทพฯ"),
          row.extra ? t("Extra fee", "คิดค่ารับ") : t("Free", "ฟรี"),
        ]
      : []),
  ].join(" · ");
}

export default function MasterExcel({ group, values, apply }: Props) {
  const { t } = useAdmin();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, fail] = useState("");
  const [preview, setPreview] = useState<
    ImportPreview & { log: ReturnType<typeof fileAudit> }
  >();
  const count = preview?.changes.length ?? 0;
  const added = preview?.changes.filter((change) => !change.before).length ?? 0;

  async function processFile(file?: File) {
    setBusy(true);
    fail("");
    const log = fileAudit(
      file ? `master.${group}.import` : `master.${group}.template`,
    );
    try {
      if (!(await log("started", 0))) {
        fail(
          t(
            "Unable to record the import or download. Please try again.",
            "บันทึกกิจกรรมไม่ได้ กรุณาลองอีกครั้ง",
          ),
        );
        return;
      }
      const { masterTemplate, readMaster } = await import("./master-excel");
      if (file) {
        const result = await readMaster(file, group, values, t);
        if (result.errors.length) await log("failed", 0);
        setPreview({ ...result, log });
      } else {
        const bytes = await masterTemplate(group, values[group]);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          new Blob([bytes], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        );
        a.download = "TimeTourBKK-" + group + ".xlsx";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        await log("completed", values[group].length);
      }
    } catch {
      await log("failed", 0);
      fail(
        t(
          "Could not process this workbook. Please try again.",
          "ดำเนินการกับไฟล์ Excel ไม่สำเร็จ กรุณาลองอีกครั้ง",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function finish(accept: boolean) {
    if (!preview || busy) return;
    setBusy(true);
    if (accept && count) {
      apply(preview.items, preview.changes[0].after.id);
      await preview.log("completed", count);
    } else if (!preview.errors.length) {
      await preview.log("cancelled", 0);
    }
    setPreview(undefined);
    setBusy(false);
  }

  return (
    <>
      <div className="actions">
        <Button
          variant="outlined"
          startIcon={<Download size={16} />}
          onClick={() => processFile()}
          disabled={busy}
        >
          {t("Excel template", "ดาวน์โหลดแม่แบบ Excel")}
        </Button>
        <Button
          variant="outlined"
          startIcon={<Upload size={16} />}
          onClick={() => picker.current?.click()}
          disabled={busy}
        >
          {t("Import Excel", "นำเข้า Excel")}
        </Button>
        <input
          ref={picker}
          hidden
          type="file"
          accept=".xlsx"
          aria-label={t("Choose Excel template", "เลือกไฟล์แม่แบบ Excel")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void processFile(file);
          }}
        />
      </div>
      {failure && <Alert severity="error">{failure}</Alert>}
      <Dialog
        open={busy || !!preview}
        onClose={() => finish(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>
          {busy
            ? t("Preparing Excel", "กำลังดำเนินการ")
            : t("Review import", "ตรวจสอบการนำเข้า")}{" "}
          ·{" "}
          {group === "provinces"
            ? t("Provinces", "จังหวัด")
            : t("Pickup points", "จุดรับ")}
        </DialogTitle>
        <DialogContent dividers>
          {busy ? (
            <LinearProgress />
          ) : (
            preview &&
            (preview.errors.length ? (
              <Alert severity="error">
                <strong>
                  {t(
                    "Correct the file and import it again.",
                    "แก้ไขไฟล์แล้วนำเข้าอีกครั้ง",
                  )}
                </strong>
                {preview.errors.map((msg, i) => (
                  <div key={i}>{msg}</div>
                ))}
              </Alert>
            ) : !count ? (
              <Alert severity="info">
                {t("No changes found.", "ไม่พบรายการที่เปลี่ยนแปลง")}
              </Alert>
            ) : (
              <Stack spacing={2}>
                <strong>
                  {t("New", "เพิ่ม")} {added} · {t("Updated", "แก้ไข")}{" "}
                  {count - added}
                </strong>
                <Alert severity="info">
                  {t(
                    "Omitted entries stay unchanged. Review the editor and enter a reason before saving or publishing.",
                    "รายการที่ไม่ได้ระบุจะคงเดิม หลังนำเข้าให้ตรวจสอบและกรอกเหตุผลก่อนบันทึกร่างหรือเผยแพร่",
                  )}
                </Alert>
                {preview.changes.map(({ row, before, after }) => (
                  <div className={styles.change} key={row}>
                    <b>
                      {t("Row ", "แถว ")}
                      {row} · {before ? t("Update", "แก้ไข") : t("New", "เพิ่ม")}
                    </b>
                    {before && <del>{describe(before, t)}</del>}
                    <div>{describe(after, t)}</div>
                  </div>
                ))}
              </Stack>
            ))
          )}
        </DialogContent>
        {!busy && (
          <DialogActions>
            <Button onClick={() => finish(false)}>
              {t("Cancel", "ยกเลิก")}
            </Button>
            <Button
              variant="contained"
              disabled={!count}
              onClick={() => finish(true)}
            >
              {t("Apply to editor", "นำเข้าในแบบฟอร์ม")}
            </Button>
          </DialogActions>
        )}
      </Dialog>
    </>
  );
}

"use client";

import { useState } from "react";
import { Alert, Button, LinearProgress } from "@mui/material";
import { Database, Network, RefreshCw } from "lucide-react";
import { useAdmin, useResource } from "./client";
import DatabaseConnection from "./DatabaseConnection";
import { LogMaintenance } from "./LogMaintenance";
import { AdminTable } from "./AdminTable";
import styles from "./ConfigPreview.module.css";

type Storage = {
  database: string;
  dataBytes: number | null;
  indexBytes: number | null;
  limitBytes: number;
  imageBytes: number;
  reviewBytes: number;
  reviewLimitBytes: number;
  imageLimitBytes: number;
  maxPoolSize: number;
  minPoolSize: number;
  maxConnecting: number;
  waitQueueTimeoutMS: number;
  maxIdleTimeMS: number;
};

function size(bytes: number | null) {
  if (bytes === null) return "—";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KiB";
  return Number((bytes / 1024 ** 2).toFixed(2)) + " MiB";
}

function Meter({
  label,
  used,
  limit,
  threshold,
}: {
  label: string;
  used: number | null;
  limit: number;
  threshold: number;
}) {
  const percent = used === null ? null : (used / limit) * 100;
  return (
    <article className={styles.content}>
      <div className={styles.line}>
        <b>{label}</b>
        {percent !== null && (
          <b className={percent >= threshold ? styles.off : styles.on}>
            {Number(percent.toFixed(1))}%
          </b>
        )}
      </div>
      <strong>
        {size(used)} / {size(limit)}
      </strong>
      {percent !== null && (
        <LinearProgress
          aria-label={label}
          aria-valuetext={size(used) + " / " + size(limit)}
          color={percent >= threshold ? "warning" : "primary"}
          variant="determinate"
          value={Math.min(percent, 100)}
          sx={{ height: 8, borderRadius: 4 }}
        />
      )}
    </article>
  );
}

function Usage({ data }: { data: Storage }) {
  const { t } = useAdmin();
  const { dataBytes, indexBytes, limitBytes, imageBytes, imageLimitBytes } =
    data;
  const used =
    dataBytes === null || indexBytes === null ? null : dataBytes + indexBytes;
  const full =
    (used !== null && used >= limitBytes * 0.8) ||
    imageBytes >= imageLimitBytes ||
    data.reviewBytes >= data.reviewLimitBytes;
  return (
    <>
      <div className={styles.grid}>
        <Meter
          label={t("Database estimate", "พื้นที่ฐานข้อมูลโดยประมาณ")}
          used={used}
          limit={limitBytes}
          threshold={80}
        />
        <Meter
          label={t("Tour photos", "ภาพทัวร์")}
          used={imageBytes}
          limit={imageLimitBytes}
          threshold={100}
        />
        <Meter
          label={t("Review photos", "ภาพรีวิว")}
          used={data.reviewBytes}
          limit={data.reviewLimitBytes}
          threshold={100}
        />
      </div>
      <div className={styles.line}>
        <span>
          {t("Data", "ข้อมูล")} <b>{size(dataBytes)}</b>
        </span>
        <span>
          {t("Indexes", "ดัชนี")} <b>{size(indexBytes)}</b>
        </span>
      </div>
      <small>
        {t(
          "The estimate adds data and indexes in this database only. Tour photos are included. Check your MongoDB dashboard for total cluster usage.",
          "ยอดประมาณรวมข้อมูลและดัชนีของฐานนี้เท่านั้น โดยนับภาพทัวร์รวมไว้แล้ว ดูยอดทั้งคลัสเตอร์ได้จากแดชบอร์ด MongoDB",
        )}
      </small>
      {used === null ? (
        <Alert severity="warning">
          {t(
            "Database statistics are unavailable. Uploads are paused. Check the connection and dbStats permission, then refresh.",
            "อ่านสถิติฐานข้อมูลไม่ได้ ระบบจึงพักการอัปโหลด โปรดตรวจสอบการเชื่อมต่อและสิทธิ์ dbStats แล้วรีเฟรช",
          )}
        </Alert>
      ) : (
        full && (
          <Alert severity="warning">
            {t(
              "Uploads are paused for the category that reached its limit.",
              "ระบบพักการอัปโหลดเฉพาะประเภทที่ใช้พื้นที่ถึงเกณฑ์ที่กำหนดแล้ว",
            )}
          </Alert>
        )
      )}
      <p>
        {t(
          "New photo uploads pause when database usage reaches 80% of the budget or tour photos reach ",
          "ระบบพักการอัปโหลดภาพใหม่เมื่อใช้พื้นที่ฐานข้อมูลถึง 80% ของขนาดที่กำหนด หรือเมื่อภาพทัวร์ใช้พื้นที่ถึง ",
        )}
        {size(imageLimitBytes)}{" "}
        {t("or review photos reach ", "หรือภาพรีวิวใช้พื้นที่ถึง ")}{" "}
        {size(data.reviewLimitBytes)}
      </p>
    </>
  );
}

function Pool({ data }: { data: Storage }) {
  const { t } = useAdmin();
  const title = t("Connection pool", "การจัดสรรการเชื่อมต่อ");
  const columns = [
    t("Parameter", "พารามิเตอร์"),
    t("Description", "คำอธิบาย"),
    t("Configured value", "ค่าที่ตั้งไว้"),
  ];
  const rows = [
    [
      "minPoolSize",
      t("Minimum pool size", "จำนวนการเชื่อมต่อขั้นต่ำ"),
      data.minPoolSize,
    ],
    [
      "maxPoolSize",
      t("Maximum pool size", "จำนวนการเชื่อมต่อสูงสุด"),
      data.maxPoolSize,
    ],
    [
      "maxConnecting",
      t("Concurrent connection attempts", "จำนวนที่เปิดเชื่อมต่อใหม่พร้อมกันได้"),
      data.maxConnecting,
    ],
    [
      "waitQueueTimeoutMS",
      t("Wait for a connection", "เวลารอการเชื่อมต่อว่าง"),
      data.waitQueueTimeoutMS + " ms",
    ],
    [
      "maxIdleTimeMS",
      t("Idle connection timeout", "ระยะเวลาก่อนปิดการเชื่อมต่อที่ว่าง"),
      data.maxIdleTimeMS + " ms",
    ],
  ] as const;
  return (
    <section className="panel">
      <h3 className={styles.label}>
        <Network size={19} />
        {title}
      </h3>
      <small>
        {t(
          "Each running instance of the app has its own pool for each MongoDB server. These settings describe limits. Live connection counts are available in MongoDB.",
          "แอปแต่ละอินสแตนซ์มีพูลแยกตามเซิร์ฟเวอร์ MongoDB ตารางนี้แสดงค่าที่กำหนดไว้ ดูจำนวนการเชื่อมต่อที่ใช้งานจริงใน MongoDB",
        )}
      </small>
      <AdminTable title={title} columns={columns}>
        {rows.map(([key, label, value]) => (
          <tr key={key}>
            <th scope="row" data-label={columns[0]}>
              {key}
            </th>
            <td data-label={columns[1]}>{label}</td>
            <td data-label={columns[2]}>
              <b>{value}</b>
            </td>
          </tr>
        ))}
      </AdminTable>
    </section>
  );
}

export default function DatabaseStatus() {
  const { t } = useAdmin();
  const { data, refresh } = useResource<Storage>("storage");
  const [busy, setBusy] = useState(false);
  const reload = async () => {
    setBusy(true);
    try {
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <section className="panel" aria-busy={busy}>
        <div className={styles.line}>
          <h3 className={styles.label}>
            <Database size={19} />
            {data?.database || "MongoDB"}
          </h3>
          <div className="actions">
            <LogMaintenance onCleared={reload} />
            <DatabaseConnection />
            <Button
              variant="outlined"
              size="small"
              onClick={reload}
              disabled={busy}
              startIcon={<RefreshCw size={16} />}
            >
              {t("Refresh", "รีเฟรช")}
            </Button>
          </div>
        </div>
        {busy && <LinearProgress aria-label={t("Refreshing", "กำลังรีเฟรช")} />}
        {data ? (
          <Usage data={data} />
        ) : (
          <small>
            {t(
              "Waiting for storage data. If unavailable, check the connection and refresh.",
              "กำลังรอข้อมูลพื้นที่ หากข้อมูลไม่แสดง โปรดตรวจสอบการเชื่อมต่อแล้วรีเฟรช",
            )}
          </small>
        )}
      </section>
      {data && <Pool data={data} />}
    </>
  );
}

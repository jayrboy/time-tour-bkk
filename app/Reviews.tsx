"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  ListSubheader,
  MenuItem,
  Rating,
  TextField,
} from "@mui/material";
import { Camera, MessageSquareHeart, Star } from "lucide-react";
import { calendarDate, tr, type Booking, type Tour } from "./passenger/model";
import { photoBytes } from "./upload-limits";
import styles from "./reviews.module.css";

type Feed = {
  total: number;
  average: number;
  more: boolean;
  items: {
    id: string;
    trip: number;
    verified: boolean;
    stars: number;
    comment: string;
    createdAt: string;
    hasPhoto: boolean;
  }[];
};

async function loadFeed(page: number, signal?: AbortSignal): Promise<Feed> {
  const result = await fetch("/api/reviews?page=" + page, {
    cache: "no-store",
    signal,
  });
  if (!result.ok) throw Error("OFFLINE");
  return result.json();
}
const headers = { "X-TTB-Review": "1" };
async function available(refs: string[], signal: AbortSignal) {
  if (!refs.length) return [];
  const res = await fetch("/api/reviews", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(refs),
    signal,
  });
  if (!res.ok) throw Error("OFFLINE");
  const { eligible }: { eligible: number[] } = await res.json();
  return eligible.map((i) => refs[i]);
}

function Preview({ file, alt }: { file: File; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => setUrl(String(reader.result));
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);
  return url ? (
    <Image unoptimized src={url} alt={alt} width={88} height={72} />
  ) : null;
}

type ReviewProps = {
  lang: number;
  bookings: Booking[];
  tours: Tour[];
};

export default function Reviews(props: ReviewProps) {
  // A changed session or a revoked booking must discard the old photo,
  // comment and publishing consent before another trip becomes eligible.
  const refs = JSON.stringify(
    props.bookings
      .filter((b) => b.status === "CONFIRMED")
      .map((b) => b.ref)
      .slice(-500),
  );
  return <ReviewPanel key={refs} refs={refs} {...props} />;
}

function ReviewPanel({
  lang,
  bookings,
  tours,
  refs,
}: ReviewProps & { refs: string }) {
  const t = tr(lang);
  const [feed, setFeed] = useState<Feed>();
  const [eligible, setEligible] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [problem, setProblem] = useState(false);
  const [loading, setLoading] = useState(false);
  const [target, setTarget] = useState("");
  const [email, setEmail] = useState("");
  const [stars, setStars] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [file, setFile] = useState<File>();
  const [consent, setConsent] = useState(false);
  const [posting, setPosting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const failed = () => {
      if (!signal.aborted) setProblem(true);
    };
    loadFeed(0, signal)
      .then((data) => {
        if (signal.aborted) return;
        setFeed(data);
        setPage(0);
      })
      .catch(failed);
    available(JSON.parse(refs), signal)
      .then((items) => {
        if (!signal.aborted) setEligible(items);
      })
      .catch(failed);
    return () => controller.abort();
  }, [refs, revision]);

  const options = bookings.filter((b) => eligible.includes(b.ref));
  const activeTours = tours
    .filter((tour) => tour.active && !tour.archived)
    .sort((a, b) => a.order - b.order);
  const selected = target
    ? options.find((b) => b.ref === target)
    : !email
      ? options.at(-1)
      : undefined;
  const tour = activeTours.find((item) => String(item.id) === target);
  const ready =
    !!(selected || (tour && email.trim())) &&
    !!stars &&
    !!comment.trim() &&
    consent &&
    !posting;
  const errors: Record<string, string> = {
    INVALID: t(
      "Check your email, tour and review details.",
      "โปรดตรวจสอบอีเมล ทัวร์ และข้อมูลรีวิว",
    ),
    PHOTO: t(
      "Choose a single JPG, PNG or WebP photo up to 3 MB.",
      "ใช้ภาพ JPG, PNG หรือ WebP 1 รูป ขนาดไม่เกิน 3 MB",
    ),
    PRIVATE: t(
      "Remove personal information, links and booking references.",
      "โปรดลบข้อมูลส่วนตัว ลิงก์ และเลขจอง",
    ),
    INELIGIBLE: t(
      "This booking is unavailable. Choose a tour to review by email.",
      "ไม่พบการจองที่ใช้รีวิวได้ เลือกทัวร์เพื่อรีวิวด้วยอีเมล",
    ),
    UNAVAILABLE: t(
      "This tour is no longer available. Please choose another tour.",
      "ทัวร์นี้ปิดรับรีวิวแล้ว โปรดเลือกทัวร์อื่น",
    ),
    REVIEWED: t("This trip has already been reviewed.", "ทริปนี้ได้รับรีวิวแล้ว"),
    STORAGE: t(
      "Photo storage is unavailable. Remove the photo to post your review.",
      "ตอนนี้จัดเก็บรูปไม่ได้ ลบรูปเพื่อโพสต์เฉพาะข้อความได้",
    ),
    LIMIT: t("Please wait a minute before retrying.", "โปรดรอหนึ่งนาทีก่อนลองใหม่"),
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setPosting(true);
    setError("");
    setSent(false);
    try {
      const body = new FormData();
      if (selected) body.set("ref", selected.ref);
      else {
        body.set("email", email.trim());
        body.set("trip", target);
      }
      body.set("stars", String(stars));
      body.set("comment", comment.trim());
      body.set("consent", String(consent));
      if (file) body.set("photo", file);
      const result = await fetch("/api/reviews", {
        method: "POST",
        headers,
        body,
      });
      if (!result.ok) {
        const { error } = await result.json();
        setError(error ?? "OFFLINE");
        return;
      }
      if (selected)
        setEligible((items) => items.filter((id) => id !== selected.ref));
      setTarget("");
      setEmail("");
      setStars(null);
      setComment("");
      setConsent(false);
      setFile(undefined);
      setSent(true);
      setProblem(false);
      refresh((n) => n + 1);
    } catch {
      setError("OFFLINE");
    } finally {
      setPosting(false);
    }
  }
  async function loadMore() {
    if (!feed || loading) return;
    setLoading(true);
    try {
      const next = await loadFeed(page + 1);
      const ids = new Set(feed.items.map((item) => item.id));
      setFeed({
        ...next,
        items: [
          ...feed.items,
          ...next.items.filter((item) => !ids.has(item.id)),
        ],
      });
      setPage(page + 1);
    } catch {
      setProblem(true);
    } finally {
      setLoading(false);
    }
  }
  const ratingLabel = (v: number) =>
    t(v + (v === 1 ? " star" : " stars"), v + " ดาว");
  const tourName = (trip: number) =>
    tours[trip]?.name[lang] || t("Private trip", "ทริปรถเหมา");
  return (
    <section className={styles.root} aria-labelledby="tt-review-title">
      <div className={styles.heading}>
        <h2 id="tt-review-title">{t("Traveller reviews", "รีวิวจากผู้เดินทาง")}</h2>
        {!!feed?.total && (
          <div className={styles.score}>
            <Star size={21} fill="currentColor" />
            <strong>{feed.average.toFixed(1)}</strong> / 5
            <span>
              · {feed.total} {t(feed.total === 1 ? "review" : "reviews", "รีวิว")}
            </span>
          </div>
        )}
      </div>
      {problem && (
        <Alert
          severity="warning"
          action={
            <Button
              onClick={() => {
                setProblem(false);
                refresh((n) => n + 1);
              }}
            >
              {t("Retry", "ลองใหม่")}
            </Button>
          }
        >
          {t(
            "Some reviews or trips couldn’t load.",
            "โหลดข้อมูลรีวิวหรือทริปได้ไม่ครบ",
          )}
        </Alert>
      )}
      {sent && (
        <Alert severity="success" onClose={() => setSent(false)}>
          {t(
            "Thank you! Your review is now public.",
            "ขอบคุณที่แบ่งปัน เผยแพร่รีวิวแล้ว",
          )}
        </Alert>
      )}
      <div className={styles.layout}>
        <aside className={styles.panel}>
          <h3>{t("Share your experience", "เขียนรีวิว")}</h3>
          {options.length || activeTours.length ? (
            <form onSubmit={submit} className={styles.form}>
              <TextField
                label={t("Choose a tour", "เลือกทัวร์")}
                select
                required
                value={selected?.ref ?? tour?.id.toString() ?? ""}
                disabled={posting}
                onChange={(e) => {
                  setTarget(e.target.value);
                  if (options.some((b) => b.ref === e.target.value))
                    setEmail("");
                  setConsent(false);
                  setError("");
                }}
              >
                {!!options.length && (
                  <ListSubheader>
                    {t("My completed trips", "ทริปที่เดินทางแล้ว")}
                  </ListSubheader>
                )}
                {options.map((b) => (
                  <MenuItem key={b.ref} value={b.ref}>
                    {b.tourName?.[lang] || tourName(b.trip)} ·{" "}
                    {calendarDate(b.date, lang)}
                  </MenuItem>
                ))}
                {!!options.length && !!activeTours.length && (
                  <ListSubheader>
                    {t("Review by email", "รีวิวด้วยอีเมล")}
                  </ListSubheader>
                )}
                {activeTours.map((item) => (
                  <MenuItem key={item.id} value={String(item.id)}>
                    {tourName(item.id)}
                  </MenuItem>
                ))}
              </TextField>
              {!selected && (
                <TextField
                  label={t("Email", "อีเมล")}
                  type="email"
                  autoComplete="email"
                  required
                  disabled={posting}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  slotProps={{ htmlInput: { maxLength: 254 } }}
                  helperText={t(
                    "No booking needed. One review per email per tour. Your email stays private.",
                    "ไม่ต้องมีรายการจอง รีวิวได้ทัวร์ละ 1 ครั้งต่ออีเมล ระบบจะไม่แสดงอีเมลของคุณ",
                  )}
                />
              )}
              <div
                role="radiogroup"
                aria-required="true"
                aria-labelledby="guest-rating-label"
              >
                <strong id="guest-rating-label">
                  {t("Your rating", "ให้คะแนน")}
                  <span aria-hidden="true">&nbsp;*</span>
                </strong>
                <Rating
                  className={styles.stars}
                  name="guest-rating"
                  size="large"
                  value={stars}
                  getLabelText={ratingLabel}
                  onChange={(_, v) => setStars(v)}
                  disabled={posting}
                />
              </div>
              <TextField
                multiline
                minRows={3}
                required
                label={t("How was your trip?", "ทริปนี้เป็นอย่างไรบ้าง")}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                disabled={posting}
                slotProps={{ htmlInput: { maxLength: 800 } }}
                helperText={comment.length + " / 800"}
              />
              <div className={styles.upload}>
                {file && (
                  <Preview file={file} alt={t("Your photo", "รูปที่เลือก")} />
                )}
                <div>
                  {file ? (
                    <Button
                      disabled={posting}
                      onClick={() => {
                        setFile(undefined);
                        setError("");
                      }}
                    >
                      {t("Remove photo", "ลบรูป")}
                    </Button>
                  ) : (
                    <Button
                      variant="outlined"
                      component="label"
                      disabled={posting}
                      startIcon={<Camera size={17} />}
                    >
                      {t("Add a photo", "เพิ่มรูปภาพ")}
                      <input
                        type="file"
                        hidden
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          const image = e.target.files?.[0];
                          e.target.value = "";
                          if (!image) return;
                          if (
                            image.size > photoBytes ||
                            !["image/jpeg", "image/png", "image/webp"].includes(
                              image.type,
                            )
                          ) {
                            setError("PHOTO");
                            return;
                          }
                          setFile(image);
                          setError("");
                        }}
                      />
                    </Button>
                  )}
                  <small>
                    {t(
                      "Optional · JPG, PNG, WebP up to 3 MB",
                      "ไม่บังคับ · JPG, PNG, WebP ไม่เกิน 3 MB",
                    )}
                  </small>
                </div>
              </div>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={consent}
                    required
                    disabled={posting}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                }
                label={t(
                  "I agree to publish my rating, comment and any photo. I have permission to share them and have removed personal details.",
                  "ยินยอมให้เผยแพร่คะแนน ความคิดเห็น และรูปที่แนบต่อสาธารณะ โดยมีสิทธิ์เผยแพร่และตรวจแล้วว่าไม่มีข้อมูลส่วนตัว",
                )}
              />
              {error && (
                <Alert severity="warning" onClose={() => setError("")}>
                  {errors[error] ??
                    t(
                      "Couldn’t post. Please try again.",
                      "โพสต์ไม่ได้ โปรดลองอีกครั้ง",
                    )}
                </Alert>
              )}
              <Button type="submit" variant="contained" disabled={!ready}>
                {posting
                  ? t("Posting…", "กำลังโพสต์…")
                  : t("Publish review", "เผยแพร่รีวิว")}
              </Button>
            </form>
          ) : (
            <p>
              {t(
                "No tours are currently available for review.",
                "ยังไม่มีทัวร์ที่เปิดรับรีวิว",
              )}
            </p>
          )}
        </aside>
        <div className={styles.feed} aria-live="polite">
          {!feed && !problem && <p>{t("Loading reviews…", "กำลังโหลดรีวิว…")}</p>}
          {feed?.total === 0 && (
            <div className={styles.empty}>
              <MessageSquareHeart size={34} />
              <h3>{t("No reviews yet", "ยังไม่มีรีวิว")}</h3>
              <p>
                {t(
                  "Your story can help another traveller plan their trip.",
                  "ประสบการณ์ของคุณช่วยให้เพื่อนร่วมทางวางแผนทริปได้ง่ายขึ้น",
                )}
              </p>
            </div>
          )}
          {feed?.items.map((item) => (
            <article className={styles.panel} key={item.id}>
              <div className={styles.heading}>
                <strong>{tourName(item.trip)}</strong>
                <Rating
                  size="small"
                  readOnly
                  value={item.stars}
                  getLabelText={ratingLabel}
                />
              </div>
              <small>
                {item.verified
                  ? t("Verified trip", "ยืนยันการเดินทางแล้ว")
                  : t(
                      "Guest review · Booking not verified",
                      "รีวิวทั่วไป · ไม่ได้ยืนยันการจอง",
                    )}{" "}
                ·{" "}
                {new Date(item.createdAt).toLocaleDateString(
                  lang ? "th-TH" : "en-GB",
                  {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    timeZone: "Asia/Bangkok",
                  },
                )}
              </small>
              <p>{item.comment}</p>
              {item.hasPhoto && (
                <div className={styles.photo}>
                  <Image
                    fill
                    unoptimized
                    src={"/api/reviews/" + item.id}
                    alt={
                      t("Traveller photo from ", "ภาพจากผู้เดินทาง ") +
                      tourName(item.trip)
                    }
                  />
                </div>
              )}
            </article>
          ))}
          {feed?.more && (
            <Button disabled={loading} variant="outlined" onClick={loadMore}>
              {t("More reviews", "ดูรีวิวเพิ่มเติม")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

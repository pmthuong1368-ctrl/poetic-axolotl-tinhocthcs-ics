import type { Config } from "@netlify/server";
import { sql, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { counters, students, scores } from "../../db/schema.ts";

// Activities that may be submitted to the honor board.
const ACTIVITIES = new Set([
  "tin6-bai3",
  "tin6-bai4",
  "tin6-cuoi-ki-1-de1",
  "tin6-cuoi-ki-1-de2",
  "tin7-chuong4",
  "tin7-bang-tinh",
  "tin7-cuoi-ki-1",
  "tin7-cuoi-ki-1-de1",
  "tin7-cuoi-ki-1-de2",
  "tin7-cuoi-ki-1-de3",
  "tin7-minitest-de1",
  "tin7-minitest-de2",
  "tin7-minitest-de3",
  "tin7-minitest-de4",
  "tin8-cuoi-ki-1",
  "tin8-cuoi-ki-1-de1",
  "tin8-cuoi-ki-1-de2",
  "tin8-cuoi-ki-1-de3",
  "tin8-minitest-de1",
  "tin8-minitest-de2",
  "tin9-cuoi-ki-1",
  "tin9-cuoi-ki-1-de1",
  "tin9-cuoi-ki-1-de2",
  "tin9-cuoi-ki-1-de3",
]);

const COMPLETION_THRESHOLD = 6;

// Bảng vinh danh: chỉ đổi cách HIỂN THỊ, dữ liệu đã lưu giữ nguyên.
// Muốn quay lại cách cũ: đặt HONOR_DIVISOR = 1 và HONOR_TOP = 40.
const HONOR_DIVISOR = 2;
const HONOR_TOP = 10;
// Mỗi em chỉ được tính tối đa bấy nhiêu lượt cho mỗi đề trong một ngày (giờ Việt Nam).
// Bài làm thêm vẫn được lưu. Muốn bỏ giới hạn: đặt số thật lớn, ví dụ 100000.
const DAILY_LIMIT = 5;
// Các lớp trong bảng vinh danh lớp học.
const HONOR_CLASSES = ["6.1", "6.2", "7.1", "7.2", "8.1", "8.2", "9.1", "9.2"];

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

const clean = (v: unknown, max: number) =>
  String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const keyOf = (name: string, cls: string) =>
  `${name.toLocaleLowerCase("vi")}|${cls.toLocaleUpperCase("vi")}`;

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function stats() {
  const [visitRow] = await db.select().from(counters).where(eq(counters.key, "visits"));
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(students);
  return { visits: visitRow?.value ?? 0, participants: count };
}

const vnDay = (t: unknown) => sql`((${t} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

// Các lượt được tính: trên ngưỡng điểm và nằm trong giới hạn mỗi ngày (lấy các lượt sớm nhất).
const countedAttempts = () => sql`
  SELECT student_id, activity, duration_ms, grade
  FROM (
    SELECT student_id, activity, duration_ms, ROUND(score::numeric, 2) AS grade,
           ROW_NUMBER() OVER (
             PARTITION BY student_id, activity, ${vnDay(sql`created_at`)}
             ORDER BY created_at, id
           ) AS nth
    FROM ${scores}
    WHERE ROUND(score::numeric, 2) > ${COMPLETION_THRESHOLD}
  ) ordered
  WHERE nth <= ${DAILY_LIMIT}
`;

async function leaderboard() {
  const result = await db.execute(sql`
    WITH qualified AS (${countedAttempts()}), activity_totals AS (
      SELECT student_id, activity, COUNT(*) AS attempts, MIN(duration_ms) AS fastest_ms,
             SUM(10 + ROUND(3 * grade / 10, 2)) AS points
      FROM qualified
      GROUP BY student_id, activity
    ), ranked AS (
      SELECT s.id, s.full_name, s.class_name, s.created_at,
             SUM(result.attempts) AS attempts,
             MIN(result.fastest_ms) AS fastest_ms,
             SUM(result.points + COALESCE(ROUND(300000::numeric / (60000 + result.fastest_ms::numeric), 2), 0)) AS total
      FROM activity_totals result
      JOIN ${students} s ON s.id = result.student_id
      GROUP BY s.id, s.full_name, s.class_name, s.created_at
    )
    SELECT full_name AS "fullName", class_name AS "className",
           CEIL(attempts / ${HONOR_DIVISOR}::numeric) AS "attempts",
           fastest_ms AS "fastestMs",
           ROUND(total / ${HONOR_DIVISOR}::numeric, 2) AS "total"
    FROM ranked
    ORDER BY ranked.total DESC, ranked.attempts DESC, created_at ASC, id ASC
    LIMIT ${HONOR_TOP}
  `);
  return ((result as { rows?: unknown[] }).rows ?? (result as unknown[])) as unknown[];
}

// Tổng số lượt hoàn thành của từng lớp (cùng cách tính lượt với bảng cá nhân).
// Bỏ qua dấu khi so tên lớp, nên "7.2", "7-2" và "72" là một lớp.
async function classBoard() {
  const result = await db.execute(sql`
    SELECT regexp_replace(s.class_name, '[^0-9A-Za-z]', '', 'g') AS "key",
           CEIL(COUNT(*) / ${HONOR_DIVISOR}::numeric)::int AS "attempts"
    FROM (${countedAttempts()}) r
    JOIN ${students} s ON s.id = r.student_id
    GROUP BY 1
  `);
  const rows = ((result as { rows?: unknown[] }).rows ?? (result as unknown[])) as { key: string; attempts: number }[];
  const byKey = new Map(rows.map((r) => [r.key, Number(r.attempts)]));
  return HONOR_CLASSES.map((className) => ({ className, attempts: byKey.get(className.replace(".", "")) ?? 0 }))
    .sort((a, b) => b.attempts - a.attempts);
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  try {
    if (path === "/api/visit" && req.method === "POST") {
      await db
        .insert(counters)
        .values({ key: "visits", value: 1 })
        .onConflictDoUpdate({ target: counters.key, set: { value: sql`${counters.value} + 1` } });
      return json(await stats());
    }

    if (path === "/api/online" && req.method === "POST") {
      // Mỗi máy đang mở web gửi tín hiệu mỗi phút; quá 150 giây không gửi thì không tính nữa.
      const id = clean((await readJson(req)).id, 40);
      if (!/^[a-z0-9-]{8,40}$/i.test(id)) return json({ error: "Dữ liệu không hợp lệ." }, 400);
      const now = Math.floor(Date.now() / 1000);
      await db
        .insert(counters)
        .values({ key: `online:${id}`, value: now })
        .onConflictDoUpdate({ target: counters.key, set: { value: now } });
      await db.delete(counters).where(sql`${counters.key} like 'online:%' and ${counters.value} < ${now - 150}`);
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(counters)
        .where(sql`${counters.key} like 'online:%'`);
      return json({ online: count });
    }

    if (path === "/api/checkin" && req.method === "POST") {
      const body = await readJson(req);
      const fullName = clean(body.fullName, 80);
      const className = clean(body.className, 12).toLocaleUpperCase("vi");
      if (fullName.length < 2 || className.length < 1) {
        return json({ error: "Vui lòng nhập họ tên và lớp." }, 400);
      }
      const [student] = await db
        .insert(students)
        .values({ fullName, className, studentKey: keyOf(fullName, className) })
        .onConflictDoUpdate({ target: students.studentKey, set: { lastSeenAt: sql`now()` } })
        .returning({ id: students.id });
      return json({ studentId: student.id });
    }

    if (path === "/api/score" && req.method === "POST") {
      const body = await readJson(req);
      const studentId = Number(body.studentId);
      const activity = clean(body.activity, 40);
      const score = body.score;
      const durationMs = body.durationMs ?? null;
      if (!Number.isInteger(studentId) || studentId <= 0 || !ACTIVITIES.has(activity)) {
        return json({ error: "Dữ liệu không hợp lệ." }, 400);
      }
      if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 10) {
        return json({ error: "Điểm không hợp lệ." }, 400);
      }
      if (durationMs !== null && (typeof durationMs !== "number" || !Number.isInteger(durationMs) || durationMs < 1 || durationMs > 2147483647)) {
        return json({ error: "Thời gian làm bài không hợp lệ." }, 400);
      }
      const [exists] = await db.select({ id: students.id }).from(students).where(eq(students.id, studentId));
      if (!exists) return json({ error: "Không tìm thấy học sinh." }, 404);
      const grade = Math.round(score * 100) / 100;
      await db.insert(scores).values({ studentId, activity, score: grade, durationMs });
      if (grade <= COMPLETION_THRESHOLD) return json({ ok: true, completed: false });
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(scores)
        .where(sql`${scores.studentId} = ${studentId} AND ${scores.activity} = ${activity}
          AND ROUND(${scores.score}::numeric, 2) > ${COMPLETION_THRESHOLD}
          AND ${vnDay(scores.createdAt)} = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`);
      const limited = count > DAILY_LIMIT;
      return json({ ok: true, completed: !limited, limited, limit: DAILY_LIMIT });
    }

    if (path === "/api/honor" && req.method === "GET") {
      const [s, top, classes] = await Promise.all([stats(), leaderboard(), classBoard()]);
      return json({ ...s, top, classes });
    }

    return json({ error: "Not found" }, 404);
  } catch (err) {
    console.error(err);
    return json({ error: "Máy chủ đang bận, vui lòng thử lại." }, 500);
  }
};

export const config: Config = { path: "/api/*" };

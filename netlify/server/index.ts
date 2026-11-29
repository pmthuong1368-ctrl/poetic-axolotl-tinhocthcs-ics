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
]);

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

async function leaderboard() {
  const result = await db.execute(sql`
    WITH best AS (
      SELECT student_id, activity, MAX(score) AS best
      FROM ${scores}
      GROUP BY student_id, activity
    )
    SELECT s.full_name AS "fullName", s.class_name AS "className",
           COUNT(b.activity)::int AS "activities",
           ROUND(SUM(b.best)::numeric, 2)::float AS "total",
           ROUND(MAX(b.best)::numeric, 2)::float AS "best"
    FROM best b
    JOIN ${students} s ON s.id = b.student_id
    GROUP BY s.id, s.full_name, s.class_name
    ORDER BY "total" DESC, "best" DESC, MIN(s.created_at) ASC
    LIMIT 40
  `);
  return ((result as { rows?: unknown[] }).rows ?? (result as unknown[])) as unknown[];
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
      const score = Number(body.score);
      if (!Number.isInteger(studentId) || studentId <= 0 || !ACTIVITIES.has(activity)) {
        return json({ error: "Dữ liệu không hợp lệ." }, 400);
      }
      if (!Number.isFinite(score) || score < 0 || score > 10) {
        return json({ error: "Điểm không hợp lệ." }, 400);
      }
      const [exists] = await db.select({ id: students.id }).from(students).where(eq(students.id, studentId));
      if (!exists) return json({ error: "Không tìm thấy học sinh." }, 404);
      await db.insert(scores).values({ studentId, activity, score: Math.round(score * 100) / 100 });
      return json({ ok: true });
    }

    if (path === "/api/honor" && req.method === "GET") {
      const [s, top] = await Promise.all([stats(), leaderboard()]);
      return json({ ...s, top });
    }

    return json({ error: "Not found" }, 404);
  } catch (err) {
    console.error(err);
    return json({ error: "Máy chủ đang bận, vui lòng thử lại." }, 500);
  }
};

export const config: Config = { path: "/api/*" };

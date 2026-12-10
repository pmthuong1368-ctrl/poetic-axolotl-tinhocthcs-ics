import { pgTable, serial, text, timestamp, integer, real, uniqueIndex, index } from "drizzle-orm/pg-core";

// Simple named counters (e.g. total site visits).
export const counters = pgTable("counters", {
  key: text().primaryKey(),
  value: integer().notNull().default(0),
});

// One row per student (identified by normalised name + class).
export const students = pgTable(
  "students",
  {
    id: serial().primaryKey(),
    fullName: text("full_name").notNull(),
    className: text("class_name").notNull(),
    studentKey: text("student_key").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("students_key_idx").on(t.studentKey)],
);

// Every finished activity (quiz / exam / practice) with a score on a 10-point scale.
export const scores = pgTable(
  "scores",
  {
    id: serial().primaryKey(),
    studentId: integer("student_id").notNull().references(() => students.id),
    activity: text().notNull(),
    score: real().notNull(),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("scores_student_idx").on(t.studentId)],
);

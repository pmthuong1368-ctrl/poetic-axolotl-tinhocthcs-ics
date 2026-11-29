CREATE TABLE "counters" (
	"key" text PRIMARY KEY,
	"value" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scores" (
	"id" serial PRIMARY KEY,
	"student_id" integer NOT NULL,
	"activity" text NOT NULL,
	"score" real NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "students" (
	"id" serial PRIMARY KEY,
	"full_name" text NOT NULL,
	"class_name" text NOT NULL,
	"student_key" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "scores_student_idx" ON "scores" ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "students_key_idx" ON "students" ("student_key");--> statement-breakpoint
ALTER TABLE "scores" ADD CONSTRAINT "scores_student_id_students_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id");
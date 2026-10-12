-- AlterTable
ALTER TABLE "quizzes" ADD COLUMN     "academic_year_id" INTEGER;

-- AlterTable
ALTER TABLE "siswa" ADD COLUMN     "agama" VARCHAR(30);

-- CreateIndex
CREATE INDEX "quizzes_academic_year_id_idx" ON "quizzes"("academic_year_id");

-- AddForeignKey
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: quiz lama dikaitkan ke tahun ajaran aktif saat migrasi.
UPDATE "quizzes"
SET "academic_year_id" = (SELECT "id" FROM "academic_years" WHERE "is_active" LIMIT 1)
WHERE "academic_year_id" IS NULL;

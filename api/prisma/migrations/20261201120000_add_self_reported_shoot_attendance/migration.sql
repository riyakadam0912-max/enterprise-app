CREATE TYPE "ShootAttendanceDuration" AS ENUM ('FULL_DAY', 'HALF_DAY');

ALTER TYPE "AttendanceCreditSource" ADD VALUE IF NOT EXISTS 'SHOOT_SELF_REPORTED';

ALTER TABLE "Attendance"
ADD COLUMN "shootDuration" "ShootAttendanceDuration";

-- Separates general contact submissions from the inquiry workflow.
BEGIN;

ALTER TABLE inquiries DROP CONSTRAINT IF EXISTS inquiries_inquiry_type_check;
ALTER TABLE inquiries ADD CONSTRAINT inquiries_inquiry_type_check
  CHECK (inquiry_type IN ('donor', 'funder', 'university', 'business', 'volunteer', 'other', 'general'));

COMMIT;

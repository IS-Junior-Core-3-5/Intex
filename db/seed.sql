-- Sample data so every page has realistic content. Safe to re-run after schema.sql.
-- Demo staff password for every account: ChangeMe!2026  (change before going live).

INSERT INTO staff_users (email, full_name, role, password_hash) VALUES
 ('admin@srca.org',  'Mere Tafe',      'admin',  '$2a$10$A9/gbCnx0aHD8MLJSylSheLeBdhh74LOQ0Ik0o5Dpl.PTjhY/x2iS'),
 ('editor@srca.org', 'John Kiriau',    'editor', '$2a$10$A9/gbCnx0aHD8MLJSylSheLeBdhh74LOQ0Ik0o5Dpl.PTjhY/x2iS'),
 ('viewer@srca.org', 'Ruth Aleve',     'viewer', '$2a$10$A9/gbCnx0aHD8MLJSylSheLeBdhh74LOQ0Ik0o5Dpl.PTjhY/x2iS'),
 ('field@srca.org',  'Grace Tanaboe',  'editor', '$2a$10$A9/gbCnx0aHD8MLJSylSheLeBdhh74LOQ0Ik0o5Dpl.PTjhY/x2iS');

INSERT INTO pillars (slug, name, goal) VALUES
 ('education',   'Education',              'Keep children in school by paying school fees and supplies, so they finish school instead of leaving to work.'),
 ('basic-needs', 'Clean water and shelter', 'Build water stations, toilets, showers and safe shelter with villages, and train local crews to maintain them.'),
 ('jobs',        'Jobs and businesses',    'Start small businesses that hire community members, so people learn to hold a job and later run a business of their own.');

INSERT INTO provinces (name) VALUES ('Guadalcanal'),('Malaita'),('Western'),('Isabel'),('Makira-Ulawa'),('Central'),('Temotu'),('Choiseul');

INSERT INTO projects (name, pillar_id, province_id, latitude, longitude, summary, started_on) VALUES
 ('Auki water station',        2, 2, -8.76800, 160.70300, 'Rain-fed water station with toilets and showers serving families who used to walk to the river.', '2025-06-10'),
 ('Buala sanitation block',    2, 4, -8.14500, 159.59200, 'Toilets, sinks and showers beside the Buala market, maintained by a local crew.', '2025-09-01'),
 ('Kirakira water tanks',      2, 5, -10.45200, 161.92000, 'Rainwater tanks for three villages near Kirakira.', '2026-02-15'),
 ('White River school fees',   1, 1, -9.43000, 159.91500, 'School fees and supplies for children in White River and nearby settlements.', '2025-03-01'),
 ('Gizo primary support',      1, 3, -8.10300, 156.84200, 'Fees, uniforms and books for primary students in Gizo.', '2025-08-20'),
 ('Malu''u secondary fees',    1, 2, -8.35400, 160.63800, 'Secondary school fees so students can sit their Form 5 exams.', '2026-01-25'),
 ('Honiara shave ice cafe',    3, 1, -9.43300, 159.95500, 'A cafe and shave ice stand run by the SRCA women''s team near Point Cruz.', '2026-05-02'),
 ('Malu''u farm business',     3, 2, -8.36000, 160.64500, 'Chickens, pigs and garden crops sold at the Auki market.', '2026-03-10');

INSERT INTO businesses (project_id, what_it_does, monthly_cost_to_run) VALUES
 (7, 'Sells shave ice, coffee and snacks, and trains staff in customer service, cash handling and food safety.', 9800),
 (8, 'Raises chickens and pigs and grows cabbage and kumara for the Auki market; trains workers in farm planning.', 6200);

INSERT INTO university_problems (title, pillar_id, description, funding_usd) VALUES
 ('Low-cost water quality testing kit', 2, 'Design a test our crews can run in a village with no lab, and a simple way to record results in the field app.', 2500),
 ('Business plan for a poultry hatchery', 3, 'Every day-old chick in the country is imported. Model whether a small SRCA hatchery could break even.', 3000),
 ('Exam-prep lessons that work offline', 1, 'Create Form 3 and Form 5 revision lessons that run on a cheap Android phone without data.', 1500);

INSERT INTO support_types (name) VALUES ('funding'),('student projects'),('mentoring'),('expertise'),('in-kind');

INSERT INTO contacts (full_name, email, phone, organization, org_role, country, state_region, contact_type, status, owner_user_id, newsletter_opt_in, list_as_partner, created_at) VALUES
 ('Karen Whitfield', 'karen@harborlight.org', NULL, 'Harbor Light Family Foundation', 'Program Officer', 'United States', 'Utah', 'funder', 'In conversation', 1, TRUE, FALSE, NOW() - INTERVAL '4 days'),
 ('Ana Lopes', 'ana.lopes@byu.edu', NULL, 'BYU Marriott School', 'Assistant Professor', 'United States', 'Utah', 'university', 'New', NULL, FALSE, FALSE, NOW() - INTERVAL '9 days'),
 ('Tom Becker', 'tom@beckersolar.com', '+1 801 555 0144', 'Becker Solar Supply', 'Owner', 'United States', 'Idaho', 'business', 'New', 3, FALSE, FALSE, NOW() - INTERVAL '8 days'),
 ('Lucy Fa''arodo', 'lucy.faarodo@gmail.com', NULL, NULL, NULL, 'Australia', 'Queensland', 'donor', 'New', 1, TRUE, FALSE, NOW() - INTERVAL '2 hours'),
 ('Pacific Water Trust', 'hello@pacificwatertrust.org', NULL, 'Pacific Water Trust', 'Partnerships', 'New Zealand', NULL, 'funder', 'Partner/Donor', 2, TRUE, TRUE, NOW() - INTERVAL '60 days'),
 ('Orchard Charities', 'grants@orchardcharities.org', NULL, 'Orchard Charities', 'Grants team', 'United States', 'Utah', 'funder', 'Partner/Donor', 1, TRUE, TRUE, NOW() - INTERVAL '300 days'),
 ('Sam O''Neil', 'sam.oneil@outlook.com', NULL, NULL, NULL, 'United States', 'Arizona', 'volunteer', 'Contacted', 3, FALSE, FALSE, NOW() - INTERVAL '10 days'),
 ('USU Engineers Without Borders', 'ewb@usu.edu', NULL, 'Utah State University', 'Chapter lead', 'United States', 'Utah', 'university', 'Partner/Donor', 2, FALSE, TRUE, NOW() - INTERVAL '40 days');

INSERT INTO contact_people (contact_id, full_name, email, org_role) VALUES
 (1, 'Daniel Ortiz', 'daniel@harborlight.org', 'Grants manager');

INSERT INTO inquiries (contact_id, inquiry_type, message, giving_range, university_program, source_page, consent_to_contact, received_at, first_response_at, ai_value, ai_owner_user_id, ai_draft_reply) VALUES
 (1, 'funder', 'We fund school access programs in the Pacific and would like to review your governance documents and 2026 results before our March grant round. Who should I speak with?', '$25k to $50k', NULL, '/get-involved/donors', TRUE, NOW() - INTERVAL '4 days', NOW() - INTERVAL '3 days', 'high', 1,
  'Hi Karen, thank you for reaching out. Our annual report, board list and governance documents are on our Accountability page. I would be glad to walk you through our education results on a call next week.'),
 (2, 'university', 'Our capstone students would like to build a business plan for a farm business. Do you have a problem we could take on next semester?', NULL, 'BYU Marriott School, Entrepreneurship', '/get-involved/universities', TRUE, NOW() - INTERVAL '9 days', NULL, 'medium', 2,
  'Hi Ana, thank you for thinking of us. Our university project board lists open problems, including a business plan for a poultry hatchery. Could we set up a short call to talk about fit and timing?'),
 (3, 'business', 'Can we donate solar panels for your water stations?', NULL, NULL, '/get-involved/businesses', TRUE, NOW() - INTERVAL '8 days', NULL, 'medium', 2,
  'Hi Tom, thank you for the offer. Solar power would help our water stations. Could you share the panel model and quantity so our field team can check the sites?'),
 (4, 'donor', 'I''d like to give monthly toward school fees. How does that work?', 'Under $1k', NULL, '/get-involved/donors', TRUE, NOW() - INTERVAL '2 hours', NULL, 'low', 1,
  'Hi Lucy, thank you. Monthly gifts toward school fees go straight to our education pillar. I will send you the details for setting up a monthly gift.'),
 (7, 'volunteer', 'I run a small business and could mentor your business managers over video calls.', NULL, NULL, '/contact', TRUE, NOW() - INTERVAL '10 days', NOW() - INTERVAL '9 days', 'low', 3, NULL);

INSERT INTO inquiry_pillars VALUES (1,1),(2,3),(3,2),(4,1),(5,3);
INSERT INTO inquiry_support_types VALUES (1,1),(2,2),(3,5),(4,1),(5,3);

INSERT INTO contact_notes (contact_id, user_id, body, created_at) VALUES
 (1, 1, 'Call booked for Thursday. She wants 2026 education numbers by school.', NOW() - INTERVAL '3 days');

INSERT INTO consents (person_name, is_minor, guardian_name, given_on, recorded_by) VALUES
 ('Grace Tanaboe', FALSE, NULL, '2026-10-12', 4),
 ('Joseph Ramo', FALSE, NULL, '2026-10-12', 4),
 ('Mary Haununu', TRUE, 'Peter Haununu', '2026-09-03', 4);

-- Approved entries feed the public results. Numbers are sample data.
INSERT INTO field_entries (client_uuid, project_id, entry_type, entry_date, latitude, longitude, note, recorded_by, review_status, reviewed_by, reviewed_at) VALUES
 ('11111111-0000-4000-8000-000000000001', 1, 'people served', '2026-10-12', -8.768, 160.703, 'Opening day. 46 families now collect water here.', 4, 'approved', 1, '2026-10-14'),
 ('11111111-0000-4000-8000-000000000002', 2, 'people served', '2026-09-20', -8.145, 159.592, 'Market day count.', 4, 'approved', 1, '2026-09-22'),
 ('11111111-0000-4000-8000-000000000003', 3, 'people served', '2026-11-02', -10.452, 161.920, 'Tanks full after rain.', 4, 'approved', 1, '2026-11-05'),
 ('11111111-0000-4000-8000-000000000004', 4, 'people served', '2026-08-01', -9.430, 159.915, 'Term 3 fees paid.', 4, 'approved', 1, '2026-08-03'),
 ('11111111-0000-4000-8000-000000000005', 5, 'people served', '2026-08-15', -8.103, 156.842, 'Fees and uniforms.', 4, 'approved', 1, '2026-08-18'),
 ('11111111-0000-4000-8000-000000000006', 6, 'people served', '2026-09-01', -8.354, 160.638, 'Form 5 exam fees.', 4, 'approved', 1, '2026-09-02'),
 ('11111111-0000-4000-8000-000000000007', 7, 'business metrics', '2026-11-01', -9.433, 159.955, 'October numbers.', 4, 'approved', 1, '2026-11-28'),
 ('11111111-0000-4000-8000-000000000008', 8, 'business metrics', '2026-11-01', -8.360, 160.645, 'October numbers.', 4, 'approved', 1, '2026-11-20'),
 ('11111111-0000-4000-8000-000000000009', 1, 'visit', '2026-11-26', -8.768, 160.703, 'Tap 2 leaking; crew fixed it.', 4, 'pending', NULL, NULL),
 ('11111111-0000-4000-8000-000000000010', 8, 'business metrics', '2026-11-29', -8.360, 160.645, 'November numbers so far.', 4, 'pending', NULL, NULL),
 ('11111111-0000-4000-8000-000000000011', 5, 'story', '2026-11-27', -8.103, 156.842, 'Mary passed her Form 3 exam.', 4, 'pending', NULL, NULL);

INSERT INTO entry_metrics (entry_id, people_served, employees, hours_worked, monthly_revenue) VALUES
 (1, 46, NULL, NULL, NULL), (2, 31, NULL, NULL, NULL), (3, 120, NULL, NULL, NULL),
 (4, 212, NULL, NULL, NULL), (5, 88, NULL, NULL, NULL), (6, 64, NULL, NULL, NULL),
 (7, NULL, 6, 720, 11400), (8, NULL, 4, 560, 5900), (10, NULL, 5, 300, 3100);

-- One small sample photo (a 64x48 green placeholder PNG) on an approved entry, with consent recorded.
INSERT INTO photos (client_uuid, entry_id, mime_type, image_data, caption) VALUES
 ('22222222-0000-4000-8000-000000000001', 1, 'image/png', decode('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAARklEQVR42u3PAQkAMAgAMH0QYxjB/pHeQhC2BsuajsteHCcgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICCw5wOyaAD6+BqqIwAAAABJRU5ErkJggg==', 'base64'), 'Water station opening day');

-- The sample photo shows two people; both gave consent.
INSERT INTO photo_consents (photo_id, consent_id) VALUES (1, 1), (1, 2);

INSERT INTO stories (entry_id, project_id, consent_id, title, body, status, published_at) VALUES
 (1, 1, 1, 'When the water station opened, 46 families stopped walking to the river',
  'Before the station opened, families near Auki walked to the river twice a day for water. Grace Tanaboe, our field officer, recorded the first day: 46 families filled their containers in under an hour. The village water committee now keeps the station clean and reports problems to our crew.', 'published', '2026-10-20'),
 (NULL, 5, 3, 'Mary is back in school in Gizo',
  'Mary''s family could not pay her fees after her father lost work. With school fees and a uniform from SRCA, she returned for Term 3 and passed her Form 3 exam. Her father agreed to share her story.', 'published', '2026-11-28');

INSERT INTO page_versions (page_slug, title, body, status, created_by, published_by, published_at) VALUES
 ('home-intro', 'Home introduction', 'Solomon Rise & Care works with villages on clean water, school fees, and small businesses that hire local people. Every result we share comes from our field team''s reports.', 'published', 1, 1, NOW() - INTERVAL '5 days'),
 ('about', 'About SRCA', 'Solomon Rise & Care Association was founded in 2025 by a couple serving a mission in the Solomon Islands. It is a registered charitable association based in Honiara with about 115 local employees. Local church leaders and community members help us find the families most in need.', 'published', 1, 1, NOW() - INTERVAL '5 days');

INSERT INTO audit_log (user_id, action, entity, entity_id, detail, created_at) VALUES
 (1, 'approve', 'field_entry', '7', 'Approved October numbers for Honiara shave ice cafe', NOW() - INTERVAL '2 days'),
 (1, 'publish', 'story', '2', 'Published story: Mary is back in school in Gizo', NOW() - INTERVAL '2 days');

-- Staff changed one AI suggestion (logged to measure AI accuracy).
INSERT INTO ai_overrides (inquiry_id, field_name, ai_value, staff_value, user_id, created_at) VALUES
 (5, 'owner', '3', '2', 1, NOW() - INTERVAL '9 days');

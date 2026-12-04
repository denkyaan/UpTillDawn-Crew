-- Storage RLS regression coverage for private crew media.
-- Synthetic fixtures only; the transaction is rolled back.
BEGIN;

DO $chat_attachment_types$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM storage.buckets
   WHERE id='chat-attachments' AND NOT public AND file_size_limit=52428800
     AND allowed_mime_types @> ARRAY[
       'image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime',
       'application/pdf','text/plain','text/csv',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.openxmlformats-officedocument.presentationml.presentation',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
     ]::text[]
     AND NOT ('application/octet-stream'=ANY(allowed_mime_types))
 ) THEN RAISE EXCEPTION 'FAIL private chat attachments do not match supported media and documents'; END IF;
END $chat_attachment_types$;

CREATE TEMP TABLE upt_storage_ids(name text primary key, id uuid default gen_random_uuid());
INSERT INTO upt_storage_ids(name) VALUES
('admin'),('staff'),('other'),('lead'),('outsider'),('event'),('bar'),('message'),('checkin'),('incident');
GRANT SELECT ON upt_storage_ids TO authenticated;

-- Honor the single-Head constraint: use the existing isolated Main QA Head
-- as an identity fixture, without creating a second Admin or modifying it.
UPDATE upt_storage_ids SET id=(
 SELECT l.user_id FROM public.upt_organization_leadership l
 JOIN public.profiles p ON p.id=l.user_id
 WHERE l.slot='head' AND p.role='admin' AND p.approved
   AND NOT coalesce(p.account_blocked,false)
) WHERE name='admin';
DO $head_fixture$ BEGIN
 IF (SELECT id FROM upt_storage_ids WHERE name='admin') IS NULL THEN
  RAISE EXCEPTION 'Main QA requires an approved active designated Head';
 END IF;
END $head_fixture$;

INSERT INTO auth.users(id,email)
SELECT id,name||'@storage.test'
FROM upt_storage_ids
WHERE name IN ('staff','other','lead','outsider');

UPDATE public.profiles
SET approved = name <> 'outsider',
    role = CASE
      WHEN name='admin' THEN 'admin'
      WHEN name='lead' THEN 'responsible_lead'
      ELSE 'staff'
    END,
    full_name = initcap(name)||' Storage'
FROM upt_storage_ids i
WHERE profiles.id=i.id
  AND i.name IN ('staff','other','lead','outsider');

INSERT INTO public.events(id,name,start_date,end_date,start_at,end_at,created_by)
SELECT id,'Storage rollback',now()-interval '1 hour',now()+interval '1 day',now()-interval '1 hour',now()+interval '1 day',(SELECT id FROM upt_storage_ids WHERE name='admin')
FROM upt_storage_ids WHERE name='event';

INSERT INTO public.workplaces(id,event_id,name)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='bar'),
 (SELECT id FROM upt_storage_ids WHERE name='event'),
 'bar'
);

INSERT INTO public.event_members(event_id,user_id)
SELECT (SELECT id FROM upt_storage_ids WHERE name='event'),id
FROM upt_storage_ids
WHERE name IN ('staff','other','lead');

INSERT INTO public.responsible_assignments(event_id,workplace_id,user_id)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='event'),
 (SELECT id FROM upt_storage_ids WHERE name='bar'),
 (SELECT id FROM upt_storage_ids WHERE name='lead')
);

INSERT INTO public.shifts(
 event_id,workplace_id,user_id,role_name,
 start_time,end_time,scheduled_start,scheduled_end,status
)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='event'),
 (SELECT id FROM upt_storage_ids WHERE name='bar'),
 (SELECT id FROM upt_storage_ids WHERE name='lead'),
 'Verantwoordelijke',
 now()-interval '30 minutes',now()+interval '2 hours',
 now()-interval '30 minutes',now()+interval '2 hours',
 'scheduled'
);

UPDATE public.profiles
SET profile_photo_url=(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/profile.jpg'
WHERE id=(SELECT id FROM upt_storage_ids WHERE name='staff');

INSERT INTO public.check_ins(
 id,user_id,event_id,workplace_id,type,status,remote,selfie_path
)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='checkin'),
 (SELECT id FROM upt_storage_ids WHERE name='staff'),
 (SELECT id FROM upt_storage_ids WHERE name='event'),
 (SELECT id FROM upt_storage_ids WHERE name='bar'),
 'remote','pending',true,
 (SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/selfie.jpg'
);

INSERT INTO public.incidents(
 id,user_id,reporter_id,event_id,workplace_id,description,message,photo_path
)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='incident'),
 (SELECT id FROM upt_storage_ids WHERE name='staff'),
 (SELECT id FROM upt_storage_ids WHERE name='staff'),
 (SELECT id FROM upt_storage_ids WHERE name='event'),
 (SELECT id FROM upt_storage_ids WHERE name='bar'),
 'Storage rollback incident','Storage rollback incident',
 (SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/incident.jpg'
);

INSERT INTO public.messages(id,user_id,sender_id,channel_id,body,content)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='message'),
 (SELECT id FROM upt_storage_ids WHERE name='staff'),
 (SELECT id FROM upt_storage_ids WHERE name='staff'),
 (
  SELECT id
  FROM public.chat_channels
  WHERE kind='workplace'
    AND workplace_id=(SELECT id FROM upt_storage_ids WHERE name='bar')
  LIMIT 1
 ),
 'rollback','rollback'
);
INSERT INTO public.message_attachments(message_id,file_url,storage_path,mime_type)
VALUES(
 (SELECT id FROM upt_storage_ids WHERE name='message'),
 (SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/chat.jpg',
 (SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/chat.jpg',
 'image/jpeg'
);

INSERT INTO storage.objects(bucket_id,name,owner,owner_id,metadata)
VALUES
('profile-photos',(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/profile.jpg',(SELECT id FROM upt_storage_ids WHERE name='staff'),(SELECT id::text FROM upt_storage_ids WHERE name='staff'),'{"mimetype":"image/jpeg"}'),
('checkin-selfies',(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/selfie.jpg',(SELECT id FROM upt_storage_ids WHERE name='staff'),(SELECT id::text FROM upt_storage_ids WHERE name='staff'),'{"mimetype":"image/jpeg"}'),
('incident-photos',(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/incident.jpg',(SELECT id FROM upt_storage_ids WHERE name='staff'),(SELECT id::text FROM upt_storage_ids WHERE name='staff'),'{"mimetype":"image/jpeg"}'),
('chat-attachments',(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/chat.jpg',(SELECT id FROM upt_storage_ids WHERE name='staff'),(SELECT id::text FROM upt_storage_ids WHERE name='staff'),'{"mimetype":"image/jpeg"}');

-- The existing upload hook queues originals as pending. The newer RESTRICTIVE
-- Storage SELECT policy must block pending incident/chat originals even for
-- their owner and assigned Responsible. Checking before clean verdict matters.
DO $$
BEGIN
 IF (SELECT count(*) FROM public.upload_security_scans
     WHERE bucket_id IN ('incident-photos','chat-attachments')
       AND storage_path LIKE (SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/%'
       AND status='pending') <> 2
 THEN RAISE EXCEPTION 'FAIL uploaded incident/chat media not queued as pending'; END IF;
END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='staff'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF current_user <> 'authenticated' OR NOT row_security_active('storage.objects'::regclass) THEN
  RAISE EXCEPTION 'FAIL owner RLS impersonation not active: current_user=%, session_user=%, active=%',
   current_user,session_user,row_security_active('storage.objects'::regclass);
 END IF;
 IF EXISTS(
  SELECT 1 FROM storage.objects
  WHERE bucket_id IN ('incident-photos','chat-attachments')
    AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')
 ) THEN
  RAISE EXCEPTION 'FAIL pending originals exposed to owner: current_user=%, jwt=%, RLS-active=%, restrictive-gate=%, incident-scan=%, chat-scan=%',
   current_user,auth.uid(),row_security_active('storage.objects'::regclass),
   (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='upt_all_operational_media_scans_required' AND permissive='RESTRICTIVE'),
   upt_private.storage_media_scan_is_clean('incident-photos',(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/incident.jpg'),
   upt_private.storage_media_scan_is_clean('chat-attachments',(SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/chat.jpg');
 END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='lead'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF EXISTS(
  SELECT 1 FROM storage.objects
  WHERE bucket_id IN ('incident-photos','chat-attachments')
    AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')
 ) THEN RAISE EXCEPTION 'FAIL pending originals exposed to Responsible'; END IF;
END $$;
RESET ROLE;

-- This synthetic clean verdict exists only inside the rolled-back test
-- transaction. No external scanner is claimed to have verified a real file.
UPDATE public.upload_security_scans
 SET status='clean',scanned_at=now()
 WHERE bucket_id IN ('incident-photos','chat-attachments')
   AND storage_path LIKE (SELECT id::text FROM upt_storage_ids WHERE name='staff')||'/%';

-- Approved ordinary crew: another approved permanent profile photo is intentionally directory-visible,
-- but operational private media, including workplace-chat attachments, requires linked authorization.
SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='other'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='profile-photos' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 1
 THEN RAISE EXCEPTION 'FAIL approved crew profile-photo read'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='checkin-selfies' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 0
 THEN RAISE EXCEPTION 'FAIL unrelated check-in selfie isolation'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='incident-photos' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 0
 THEN RAISE EXCEPTION 'FAIL unrelated incident photo isolation'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='chat-attachments' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 0
 THEN RAISE EXCEPTION 'FAIL unrelated workplace-chat attachment isolation'; END IF;
END $$;
RESET ROLE;

-- Responsible lead assigned to the workplace may read linked check-in/incident evidence
-- and the same workplace's chat attachment.
SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='lead'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='checkin-selfies' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 1
 THEN RAISE EXCEPTION 'FAIL responsible selfie access'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='incident-photos' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 1
 THEN RAISE EXCEPTION 'FAIL responsible incident-photo access'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='chat-attachments' AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 1
 THEN RAISE EXCEPTION 'FAIL responsible workplace-chat attachment access'; END IF;
END $$;
RESET ROLE;

-- Unapproved accounts must not gain reads through storage policies.
SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='outsider'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('profile-photos','checkin-selfies','incident-photos','chat-attachments') AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 0
 THEN RAISE EXCEPTION 'FAIL unapproved storage read'; END IF;
END $$;
RESET ROLE;

-- Unapproved accounts must also be unable to write into user-owned private buckets.
DO $storage_gate$
BEGIN
 IF (
   SELECT count(*)
   FROM pg_policies
   WHERE schemaname='storage'
     AND tablename='objects'
     AND policyname IN (
       'upt_chat_attachments_insert',
       'upt_checkin_selfies_insert',
       'upt_incident_photos_insert',
       'upt_profile_photos_insert',
       'upt_profile_photos_update',
       'upt_profile_photos_delete'
     )
     AND (coalesce(qual,'')||' '||coalesce(with_check,'')) ILIKE '%upt_is_approved%'
 ) <> 6 THEN
   RAISE EXCEPTION 'FAIL unapproved storage write gate';
 END IF;
END $storage_gate$;

-- Operational evidence must have no authenticated DELETE policy.
DO $$
BEGIN
 IF EXISTS (
   SELECT 1
   FROM pg_policies
   WHERE schemaname='storage'
     AND tablename='objects'
     AND cmd='DELETE'
     AND policyname IN (
       'upt_checkin_selfies_delete',
       'upt_incident_photos_delete',
       'upt_chat_attachments_delete'
     )
 ) THEN RAISE EXCEPTION 'FAIL operational media delete policy still present'; END IF;
END $$;

-- Owner can read own operational evidence and admin can read all four fixtures.
SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='staff'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('profile-photos','checkin-selfies','incident-photos','chat-attachments') AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 4
 THEN RAISE EXCEPTION 'FAIL owner storage read'; END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub',(SELECT id::text FROM upt_storage_ids WHERE name='admin'),true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id IN ('profile-photos','checkin-selfies','incident-photos','chat-attachments') AND split_part(name,'/',1)=(SELECT id::text FROM upt_storage_ids WHERE name='staff')) <> 4
 THEN RAISE EXCEPTION 'FAIL admin storage read'; END IF;
END $$;
RESET ROLE;

SELECT 'PASS: pending media fail-closed, synthetic clean media access, owner/admin isolation, unapproved denial and workplace-scoped evidence/chat attachments' AS result;
ROLLBACK;

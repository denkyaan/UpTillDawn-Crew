-- The signed chat composer and its persistence RPC already accept these
-- document types, but the private Storage bucket still rejects them.
-- Keep bucket privacy, size, approved-uploader RLS and scan quarantine intact.
DO $migration$
BEGIN
  UPDATE storage.buckets
  SET allowed_mime_types = ARRAY(
    SELECT DISTINCT mime
    FROM unnest(allowed_mime_types || ARRAY[
      'application/pdf', 'text/plain', 'text/csv',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]::text[]) AS mime
    ORDER BY mime
  )
  WHERE id='chat-attachments' AND public=false
    AND allowed_mime_types @> ARRAY[
      'image/jpeg', 'image/png', 'image/webp',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]::text[];
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected private chat-attachments media bucket is missing or misconfigured';
  END IF;
END;
$migration$;

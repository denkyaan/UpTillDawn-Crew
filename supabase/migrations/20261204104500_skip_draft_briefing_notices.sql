-- Leave existing trigger, grants and non-draft recipient selection unchanged.
CREATE OR REPLACE FUNCTION public.upt_notify_briefing_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Draft briefings are private preparation, not a notification to publish.
  IF NOT EXISTS (SELECT 1 FROM public.events e WHERE e.id=NEW.event_id AND e.status<>'draft') THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.crew_notifications(user_id,title,body,kind,link)
  SELECT DISTINCT
    p.id,
    CASE WHEN TG_OP = 'INSERT' THEN 'Nieuwe briefing' ELSE 'Briefing gewijzigd' END,
    NEW.title,
    'briefing',
    '/briefings'
  FROM public.profiles p
  WHERE p.approved = true
    AND (
      public.upt_is_admin(p.id)
      OR (
        NEW.workplace_id IS NULL
        AND EXISTS (
          SELECT 1 FROM public.event_members em
          WHERE em.event_id = NEW.event_id AND em.user_id = p.id
        )
      )
      OR (
        NEW.workplace_id IS NOT NULL
        AND (
          EXISTS (
            SELECT 1 FROM public.shifts s
            WHERE s.event_id = NEW.event_id
              AND s.workplace_id = NEW.workplace_id
              AND s.user_id = p.id
              AND s.status <> 'cancelled'
          )
          OR EXISTS (
            SELECT 1 FROM public.responsible_assignments r
            WHERE r.event_id = NEW.event_id
              AND r.workplace_id = NEW.workplace_id
              AND r.user_id = p.id
          )
        )
      )
    );

  RETURN NEW;
END;
$$;

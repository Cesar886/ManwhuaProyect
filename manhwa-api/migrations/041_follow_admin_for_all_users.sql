-- Asegura que todas las cuentas existentes sigan a @admin.
-- ON CONFLICT permite ejecutar esta migración de forma segura más de una vez.
INSERT INTO public.user_follows (follower_id, following_id)
SELECT follower.id, admin.id
FROM public.users AS follower
CROSS JOIN LATERAL (
    SELECT id
    FROM public.users
    WHERE LOWER(username) = 'admin'
      AND deleted_at IS NULL
    ORDER BY created_at ASC
    LIMIT 1
) AS admin
WHERE follower.deleted_at IS NULL
  AND follower.id <> admin.id
ON CONFLICT (follower_id, following_id) DO NOTHING;

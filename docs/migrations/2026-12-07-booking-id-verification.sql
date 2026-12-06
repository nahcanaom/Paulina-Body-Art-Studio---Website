-- Adds the ID verification attachment produced by the booking form's
-- "ID Verification" upload. Run once in the Supabase SQL editor.
-- Existing bookings keep an empty value; the booking flow itself does not
-- depend on these columns (the server links the image after the row is saved
-- and ignores a missing column), so this migration can be applied at any time.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS id_url text NOT NULL DEFAULT '';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS id_file_name text NOT NULL DEFAULT '';

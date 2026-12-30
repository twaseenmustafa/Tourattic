-- The fingerprint (MD5) of the file as it lay on the phone, before it was made smaller. The same file can be in a trip only once.
-- Photos from before have none.
alter table public.media add column hash text check (hash ~ '^[0-9a-f]{32}$');
alter table public.media add constraint media_trip_id_hash_key unique (trip_id, hash);

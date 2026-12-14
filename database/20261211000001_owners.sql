-- Trip owners. The new Google refresh token is stored encrypted.
create table public.owners (
  id                uuid primary key default gen_random_uuid(),
  google_sub        text not null unique,
  email             text not null,
  name              text,
  avatar_url        text,
  refresh_token_enc text not null, -- AES-256-GCM, base64url(iv | tag | ciphertext); key lives only in the server env
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Server-only table: RLS on with no policies, and no grants to the public API roles.
alter table public.owners enable row level security;
revoke all on public.owners from anon, authenticated;

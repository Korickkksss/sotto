create table if not exists notes (
  id              text primary key,
  thought         text not null,
  song            text not null,
  song_meta       text,
  unlock_at       integer,
  delete_key_hash text not null,
  created_at      integer not null
);
create index if not exists notes_unlock_idx on notes (unlock_at);

create table if not exists chef_handoffs (
  id uuid primary key, created_at timestamptz not null, status text not null,
  sends boolean not null default false, source text not null, enquiry text not null,
  contact jsonb, quote_result jsonb, draft_text text, allergies text
);

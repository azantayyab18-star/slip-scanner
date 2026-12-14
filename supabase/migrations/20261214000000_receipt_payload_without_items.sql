-- Line items are no longer collected by the app. Keep accepting older payloads
-- that still contain an items array, but allow new payloads without it.
-- This only relaxes the validation; existing rows and columns are untouched.
alter table public.receipt_records
  drop constraint if exists receipt_records_payload_check;

alter table public.receipt_records
  add constraint receipt_records_payload_check check (
    jsonb_typeof(payload) = 'object'
    and payload ? 'total'
    and payload ? 'vatLines'
    and jsonb_typeof(payload -> 'total') = 'number'
    and (not (payload ? 'items') or jsonb_typeof(payload -> 'items') = 'array')
    and jsonb_typeof(payload -> 'vatLines') = 'array'
    and not (payload ? 'imageUri' or payload ? 'rawText' or payload ? 'image_uri' or payload ? 'raw_text')
  );

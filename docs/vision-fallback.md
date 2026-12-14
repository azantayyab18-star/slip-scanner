# Vision fallback for unreadable receipts

**Status:** plan only. Nothing in this document is implemented yet.

## Problem

On-device ML Kit text recognition is reliable for printed receipts but can lose a
total, merge columns, or drop a VAT table on creased, faded or angled photos. The
parser now cross-checks the numbers it read:

- net + VAT equals gross on every printed VAT line,
- the sum of VAT gross values covers the total, subtotal, or total before discount,
- payments minus change equals the printed total.

When one of those checks fails the user sees a warning on the review screen and can
correct the values by hand. That is the right default: it never invents a number.

Some receipts, however, leave too little usable text for the user to correct quickly.
For those, a second pass that sends the **photo** to a vision model could recover the
missing fields. This document describes how that fallback would work, what it costs,
and what the user must be told before their photo leaves the device.

## When it would run

Only after all of the following:

1. The on-device OCR produced at least one of `total`, `subtotal`, `vat` or a VAT line.
2. A parser or validation cross-check failed: `subtotal_mismatch`,
   `vat_gross_mismatch`, `vat_line_sum`, `payment_mismatch`, or a VAT line that
   cannot be reconciled with the total.
3. The user explicitly taps **Try reading the photo again with AI** on the review
   screen. There is no automatic upload and no background retry.

If on-device OCR found nothing at all, the vision call is still allowed, because that
is exactly the case where a photo is the only useful input.

The result is merged through the existing `mergeAiResult` path: only fields that are
empty or below the confidence threshold are filled, every value must be visible in a
printed amount, and the merged receipt still goes through the same cross-checks. A
vision result that fails the cross-checks is shown as a suggestion in the review UI,
never saved silently.

## Request shape

The app already has a development-only **Export last raw OCR lines** action in
Settings. That export is the fixture source for geometry work and should be captured
before any vision payload is designed, so the two inputs can be compared on the same
receipts.

A vision request would extend the existing `POST /v1/parse-receipt` contract:

```jsonc
{
  "text": "…existing on-device OCR text…",   // still sent: cheap and useful context
  "image": {
    "mimeType": "image/jpeg",
    "data": "<base64>"                        // downscaled before upload
  },
  "currency": "EUR",
  "region": "IE"
}
```

The server maps `image.data` to a Gemini `inline_data` part next to the text part.
The existing response schema and merge rules stay unchanged.

### Image sizing

Downscale before encoding so the payload stays predictable:

| Long edge | JPEG quality | Typical base64 size |
| --------- | ------------ | ------------------- |
| 1600 px   | 80           | 0.6–1.4 MB          |
| 1280 px   | 75           | 0.4–0.9 MB          |
| 1024 px   | 70           | 0.25–0.55 MB        |

Start at 1280 px / q75: receipt text is large relative to the frame, and tests on
fixture photos should confirm that the model still reads the total and VAT table.

The phone already stores the full-resolution image locally for the detail screen. The
upload copy is temporary and must not be written to the gallery or to the app cache
beyond the life of the request.

## Server changes that would be needed

| Area | Today | Change |
| ---- | ----- | ------ |
| Body limit | `MAX_BODY = 64 * 1024` | Per-route limit, e.g. 4 MB for the vision request only |
| Timeout | `AbortSignal.timeout(10_000)` | 30 s for the vision call; keep 10 s for text-only |
| Auth | `x-receiptly-token` + Supabase session for account routes | Same token plus a signed-in Supabase session, so a leaked token alone cannot spend the vision budget |
| Rate limit | none on `/v1/parse-receipt` | Per-user cap, e.g. 10 vision calls per day and 100 per month |
| Logging | request errors only | Never log the image or its base64; log request id, user id, byte size, model and latency |
| Retention | n/a | Do not persist the image. If a provider requires storage for abuse review, document it and link it in the consent text |
| Response | JSON only | Same; include `usedVision: true` so the client can label the result |

A 413 response must reach the review screen as a normal warning ("This photo is too
large to send; try a closer photo") rather than a crash.

## Cost

Cost depends on the current Gemini image-token price, which changes. Use this formula
and fill in the price at implementation time:

```
cost per request ≈ input tokens × input price + output tokens × output price
input tokens     ≈ image tokens (roughly 250–1100 for a downscaled receipt)
                 + prompt and OCR text (roughly 500–1500)
output tokens    ≈ 200–400
```

Worked example with an **assumed** flash-lite image price of $0.10 per 1M input
tokens and $0.40 per 1M output tokens — verify against the live price sheet before
quoting this to anyone:

```
input  ≈ 2,000 tokens × $0.10 / 1M = $0.0002
output ≈ 400 tokens   × $0.40 / 1M = $0.00016
total  ≈ $0.0004 per fallback, i.e. about 40 US cents per 1,000 receipts
```

That is small per receipt but not free at scale. With a 10% fallback rate on 100,000
scans per month the bill is roughly $4; with a 30% fallback rate and a larger image
budget it can reach $15–$25 per month. The per-user cap above is the real protection
against a bug that retries on every scan.

Cost levers, in order of preference:

1. Fix the parser first. Every receipt that on-device OCR reads correctly is free.
2. Shrink the image until accuracy drops on the fixture set.
3. Cache a successful vision result on the receipt so editing a field later does not
   re-upload the photo.
4. Only offer the fallback when a cross-check actually failed.

## Privacy and consent

The receipt photo can contain a card last-4, a loyalty number, a name, a signature or a
staff name. Sending it to a third party is a material change in how the app behaves and
must be consented to separately from the general privacy policy.

Consent is opt-in, per user, stored as a setting and revocable at any time. Declining
must leave the app fully usable with manual review.

Proposed first-use dialog:

> **Read this receipt with AI?**
>
> Your photo will be sent to our AI provider, Google, to read the totals and VAT that
> on-device text recognition could not find. The photo is used only for this request
> and is not saved on our servers. Google may process it under its API terms.
>
> Your receipt stays on this device unless you tap **Send photo**. You can also enter
> the missing values yourself, or change this later in Settings.
>
> [Send photo] [Enter values myself]

Proposed Settings row:

> **AI photo reading** — Off. When on, the app can send a receipt photo to Google to
> read fields that on-device text recognition missed. Photos are not stored on our
> servers. [Learn more]

Consent text must name the provider, the purpose, the fact that data leaves the device,
that the app does not retain the image, the retention position of the provider, and how
to withdraw consent. It must be translated with the rest of the app before launch.

The existing privacy copy says OCR text stays on the device. That sentence needs an
explicit exception once this ships; do not ship the fallback while the copy still
claims nothing leaves the phone.

## Failure handling

- Provider error, timeout, rate limit or oversized photo: show a neutral warning and
  keep the on-device values. Never retry automatically.
- Vision result fails the same cross-checks: show the values as a suggestion with the
  failing check, and keep the manual fields authoritative.
- Offline or no consent: hide the action; do not queue a background upload.
- The feature must be switchable off server-side without an app update, e.g. by
  returning 503 from the vision branch and hiding the action when `/health` reports
  vision disabled.

## Verification before implementation

1. Collect raw ML Kit exports (Settings → Export last raw OCR lines) for the real
   fixture receipts, including Centra North Circular Road, Centra Stoneybatter, Aldi,
   Day Today and Aramark.
2. Record, per receipt, whether on-device OCR plus cross-checks already produce the
   expected values. Only the failing ones justify the fallback.
3. Run the vision model on those images at 1024/1280/1600 px and compare field accuracy
   and payload size. Keep the smallest size that passes.
4. Re-run the full Jest, typecheck and server suites.

## Out of scope

- Automatic upload without a tap.
- Sending photos for receipts that already pass every cross-check.
- Storing images or model responses on the server.
- Multi-page or video receipts.

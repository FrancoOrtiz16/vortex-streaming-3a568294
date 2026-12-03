Reseller price notifications must use the shared effective-price comparison for streaming and gaming, including base catalog changes, so fixed overrides are not falsely reported.
Keep public search exclusions in routes.config.js and share them between useSEO and the sitemap generator so accessible noindex pages never return to the sitemap. Keep those pages crawlable so Google can read noindex; Lovable hosting does not process _headers files.
Deletions in key tables are archived by AFTER DELETE triggers into public.deleted_records (admin-read only); add the trigger to any new important table. Restores go only through admin_restore_deleted_record, which supports just tables whose insert triggers are safe to re-run.
Credential messages must resolve current product and combo terms through fetchCredentialTerms at send time; failed reads must stop sending rather than silently substitute defaults.
..
- Binance transfer payments are reconciled on demand by binance-pay-verify while the buyer waits; no cron schedule (keeps the DB idle, matches Acceso Go).
- Binance Pay ID transfers are accepted up to 10 minutes after the 5-minute window, in check_read_only_binance_payment, binance-pay-verify and the checkout's auto-check, so a last-second or late-listed transfer still confirms; keep the three in sync.

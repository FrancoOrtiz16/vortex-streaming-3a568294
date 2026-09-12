DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subscriptions','orders','payment_history','profiles','service_reviews',
    'provider_costs','providers','cart_snapshots','categories','service_durations',
    'promo_codes','promo_code_redemptions','payment_methods','reseller_prices',
    'reseller_price_defaults','reseller_catalog_prices','gaming_provider_costs',
    'gaming_reseller_prices','gaming_reseller_price_defaults','gaming_reseller_catalog_prices',
    'combo_subscription_items','user_roles','page_events','binance_payments','credential_changes'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
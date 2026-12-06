SELECT set_config('request.jwt.claim.sub', '', false);
ALTER TABLE orders ADD COLUMN product_name text NOT NULL DEFAULT 'Pedido',
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE payment_history ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE subscriptions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE gaming_topup_orders ADD COLUMN product_name text NOT NULL DEFAULT 'Recarga',
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE SCHEMA realtime;
GRANT USAGE ON SCHEMA realtime TO authenticated;
CREATE TABLE realtime.messages (extension text, payload jsonb, event text, topic text, private boolean);
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY generic_realtime_read ON realtime.messages FOR SELECT TO authenticated USING (true);
GRANT SELECT ON realtime.messages TO authenticated;
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT current_setting('fixture.realtime_topic', true)
$$;
CREATE FUNCTION realtime.send(jsonb, text, text, boolean) RETURNS void LANGUAGE sql AS $$
  INSERT INTO realtime.messages VALUES ('broadcast', $1, $2, $3, $4);
$$;

-- Historical merchant IDs are pre-seeded before installing the reconciliation migration.
INSERT INTO public.binance_payments (id,user_id,merchant_trade_no,amount,currency,status,raw)
VALUES (uuid_n(70),uuid_n(2),'old-merchant',10,'USDT','paid','{"orderId":"100000000000000070","transactionId":"old-transfer"}');

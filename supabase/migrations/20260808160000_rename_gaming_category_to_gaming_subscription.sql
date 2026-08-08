-- La categoría 'gaming' en services se usaba para suscripciones tipo
-- Xbox Game Pass / PlayStation Plus (cuentas con credenciales y vigencia).
-- Se renombra a 'gaming_subscription' para no confundirla con el nuevo
-- catálogo de recargas gaming (gaming_products), que es un producto
-- distinto: se compra una sola vez, se entrega a un Player ID externo,
-- y no tiene credenciales ni vigencia.
UPDATE public.services
SET category = 'gaming_subscription'
WHERE category = 'gaming';

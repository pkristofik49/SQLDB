-- Spusťte jednotlivé dotazy klávesou F8 nebo vše od kurzoru pomocí F9.
SELECT current_database(), current_user, current_schema(), version();

-- Výsledek má 25 000 řádků. Lze na něm ověřit export nad limit editoru.
SELECT * FROM public.order_summary ORDER BY id;

SELECT * FROM reporting.sales_by_city ORDER BY revenue_czk DESC;
SELECT * FROM reporting.monthly_sales ORDER BY month DESC;

SELECT id, name, public.customer_total(id) AS total_czk
FROM public.customers
WHERE id <= 5
ORDER BY id;

SELECT * FROM audit.order_changes ORDER BY id DESC LIMIT 20;

-- Následující příkazy mění data. Spouštějte je pouze pod účtem sqldb.
-- CALL public.change_order_status(1, 'paid');
-- SELECT * FROM audit.order_changes WHERE order_id = 1 ORDER BY id DESC;
-- REFRESH MATERIALIZED VIEW reporting.monthly_sales;

\set ON_ERROR_STOP on
\set writer_password `cat /run/secrets/writer`
\set reader_password `cat /run/secrets/reader`

BEGIN;

CREATE ROLE sqldb LOGIN PASSWORD :'writer_password';
CREATE ROLE sqldb_reader LOGIN PASSWORD :'reader_password';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CREATE ON DATABASE testdb TO sqldb;
ALTER SCHEMA public OWNER TO sqldb;
SET ROLE sqldb;
CREATE SCHEMA reporting;
CREATE SCHEMA audit;

CREATE TABLE public.customers (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(100) NOT NULL,
  email varchar(160) NOT NULL UNIQUE,
  city varchar(60) NOT NULL,
  registered_on date NOT NULL DEFAULT current_date
);

CREATE TABLE public.products (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku varchar(16) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  category varchar(40) NOT NULL,
  price numeric(10, 2) NOT NULL CHECK (price > 0)
);

CREATE TABLE public.orders (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES public.customers(id),
  ordered_at timestamptz NOT NULL DEFAULT now(),
  status varchar(12) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'paid', 'shipped', 'cancelled')),
  note text
);

CREATE TABLE public.order_items (
  order_id integer REFERENCES public.orders(id) ON DELETE CASCADE,
  line_no smallint CHECK (line_no > 0),
  product_id integer NOT NULL REFERENCES public.products(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(10, 2) NOT NULL CHECK (unit_price > 0),
  PRIMARY KEY (order_id, line_no)
);

CREATE TABLE audit.order_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id integer NOT NULL,
  old_status varchar(12) NOT NULL,
  new_status varchar(12) NOT NULL,
  changed_by text NOT NULL DEFAULT current_user,
  changed_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.customers IS 'Fiktivní zákazníci testovacího obchodu';
COMMENT ON COLUMN public.customers.email IS 'Testovací adresa na example.test';
COMMENT ON TABLE public.orders IS 'Objednávky včetně stornovaných';
COMMENT ON COLUMN public.orders.status IS 'Stav objednávky';
COMMENT ON COLUMN public.orders.note IS 'Volitelná poznámka zákazníka';
COMMENT ON TABLE public.order_items IS 'Položky objednávek';
COMMENT ON COLUMN public.order_items.unit_price IS 'Cena za kus v Kč';
COMMENT ON TABLE public.products IS 'Katalog zboží';
COMMENT ON TABLE audit.order_changes IS 'Změny stavů objednávek';

INSERT INTO public.customers (name, email, city, registered_on)
SELECT 'Zákazník ' || n, 'user' || n || '@example.test',
       (ARRAY['Praha', 'Brno', 'Ostrava', 'Plzeň', 'Olomouc', 'Zlín'])
         [1 + n % 6],
       date '2022-01-01' + n % 700
FROM generate_series(1, 2000) AS s(n);

INSERT INTO public.products (sku, name, category, price)
SELECT 'SKU-' || lpad(n::text, 4, '0'), 'Produkt ' || n,
       (ARRAY['Domácnost', 'Sport', 'Zahrada', 'Hračky', 'Knihy'])[1 + n % 5],
       29.90 + (n * 137) % 3200
FROM generate_series(1, 250) AS s(n);

INSERT INTO public.orders (customer_id, ordered_at, status, note)
SELECT 1 + (n * 37) % 2000,
       timestamptz '2024-01-01 00:00:00+01' + n * interval '1 hour',
       CASE WHEN n % 17 = 0 THEN 'cancelled'
            WHEN n % 7 = 0 THEN 'paid'
            WHEN n % 13 = 0 THEN 'new'
            ELSE 'shipped' END,
       CASE WHEN n % 11 = 0 THEN 'Osobní odběr' END
FROM generate_series(1, 25000) AS s(n);

INSERT INTO public.order_items
  (order_id, line_no, product_id, quantity, unit_price)
SELECT o.id, s.line, p.id, 1 + (o.id + s.line) % 4, p.price
FROM public.orders o
CROSS JOIN LATERAL generate_series(1, 1 + o.id % 5) AS s(line)
JOIN public.products p ON p.id = 1 + (o.id * 31 + s.line * 7) % 250;

CREATE INDEX orders_customer_date_idx
  ON public.orders (customer_id, ordered_at DESC);
CREATE INDEX orders_pending_idx
  ON public.orders (ordered_at) WHERE status = 'new';
CREATE INDEX order_items_product_idx ON public.order_items (product_id);

CREATE VIEW public.order_summary AS
SELECT o.id, o.ordered_at, o.status, o.customer_id, c.name AS customer,
       c.city, sum(i.quantity) AS units,
       sum(i.quantity * i.unit_price) AS total_czk
FROM public.orders o
JOIN public.customers c ON c.id = o.customer_id
JOIN public.order_items i ON i.order_id = o.id
GROUP BY o.id, c.id;

COMMENT ON VIEW public.order_summary IS
  'Objednávky s cenou včetně všech položek';
COMMENT ON COLUMN public.order_summary.total_czk IS 'Celková cena v Kč';

CREATE VIEW public.open_orders AS
SELECT * FROM public.order_summary WHERE status IN ('new', 'paid');

CREATE FUNCTION public.log_order_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit.order_changes (order_id, old_status, new_status)
  VALUES (NEW.id, OLD.status, NEW.status);
  RETURN NEW;
END;
$$;

CREATE TRIGGER order_status_changed
AFTER UPDATE OF status ON public.orders
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.log_order_status();

CREATE PROCEDURE public.change_order_status(p_id integer, p_status text)
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.orders SET status = p_status WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown order %', p_id;
  END IF;
END;
$$;

UPDATE public.orders SET status = 'paid'
WHERE status = 'new' AND id <= 500;

CREATE FUNCTION public.customer_total(p_id integer) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(total_czk), 0)
  FROM public.order_summary
  WHERE customer_id = p_id AND status IN ('paid', 'shipped');
$$;

CREATE MATERIALIZED VIEW reporting.monthly_sales AS
SELECT date_trunc('month', ordered_at AT TIME ZONE 'Europe/Prague')::date
         AS month,
       count(*) AS orders, sum(total_czk) AS revenue_czk
FROM public.order_summary
WHERE status IN ('paid', 'shipped')
GROUP BY 1;

CREATE UNIQUE INDEX monthly_sales_month_idx
  ON reporting.monthly_sales (month);

CREATE VIEW reporting.sales_by_city AS
SELECT city, count(*) AS orders, sum(total_czk) AS revenue_czk
FROM public.order_summary
WHERE status IN ('paid', 'shipped')
GROUP BY city;

GRANT USAGE ON SCHEMA public, reporting, audit TO sqldb_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public, reporting, audit TO sqldb_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public, audit TO sqldb_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public, reporting, audit
  GRANT SELECT ON TABLES TO sqldb_reader;
REVOKE EXECUTE ON PROCEDURE public.change_order_status(integer, text)
  FROM PUBLIC;

RESET ROLE;
COMMIT;
ANALYZE;

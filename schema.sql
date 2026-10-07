--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6 (Postgres.app)
-- Dumped by pg_dump version 18.6 (Postgres.app)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: app_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_migrations (
    migration_key character varying(120) NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    log_id bigint NOT NULL,
    user_id integer,
    action character varying(80) NOT NULL,
    entity_type character varying(80),
    entity_id character varying(80),
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_logs_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_logs_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_logs_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_logs_log_id_seq OWNED BY public.audit_logs.log_id;


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    category_id integer NOT NULL,
    category_name character varying(100) NOT NULL
);


--
-- Name: categories_category_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.categories_category_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: categories_category_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.categories_category_id_seq OWNED BY public.categories.category_id;


--
-- Name: inventory_lots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_lots (
    lot_id bigint NOT NULL,
    product_id integer NOT NULL,
    purchase_order_id integer,
    quantity_received integer NOT NULL,
    quantity_remaining integer NOT NULL,
    unit_cost numeric(12,2) NOT NULL,
    stock_condition character varying(20) DEFAULT 'normal'::character varying NOT NULL,
    sell_price numeric(12,2),
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT inventory_lots_quantity_received_check CHECK ((quantity_received > 0)),
    CONSTRAINT inventory_lots_quantity_remaining_check CHECK ((quantity_remaining >= 0)),
    CONSTRAINT inventory_lots_unit_cost_check CHECK ((unit_cost >= (0)::numeric)),
    CONSTRAINT inventory_lots_stock_condition_check CHECK (((stock_condition)::text = ANY ((ARRAY['normal'::character varying, 'damaged'::character varying])::text[]))),
    CONSTRAINT inventory_lots_sell_price_check CHECK ((sell_price IS NULL OR sell_price >= (0)::numeric))
);


--
-- Name: inventory_lots_lot_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inventory_lots_lot_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inventory_lots_lot_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inventory_lots_lot_id_seq OWNED BY public.inventory_lots.lot_id;


--
-- Name: product_delete_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_delete_requests (
    request_id bigint NOT NULL,
    product_id integer NOT NULL,
    requested_by integer NOT NULL,
    decided_by integer,
    product_snapshot jsonb NOT NULL,
    reason character varying(200) NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    decision_note character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    requester_seen_at timestamp with time zone,
    CONSTRAINT product_delete_requests_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[])))
);


--
-- Name: product_delete_requests_request_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.product_delete_requests_request_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: product_delete_requests_request_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.product_delete_requests_request_id_seq OWNED BY public.product_delete_requests.request_id;


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    product_id integer NOT NULL,
    sku character varying(50) NOT NULL,
    product_name character varying(150) NOT NULL,
    category_id integer,
    unit character varying(20) DEFAULT 'ชิ้น'::character varying,
    cost_price numeric(12,2) DEFAULT 0,
    sell_price numeric(12,2) DEFAULT 0,
    reorder_point integer DEFAULT 5,
    current_stock integer DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT now(),
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: product_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_images (
    product_id integer NOT NULL,
    image bytea NOT NULL,
    mime_type character varying(40) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: products_product_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.products_product_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: products_product_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.products_product_id_seq OWNED BY public.products.product_id;


--
-- Name: purchase_order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_order_items (
    po_item_id integer NOT NULL,
    po_id integer,
    product_id integer,
    quantity integer NOT NULL,
    unit_cost numeric(12,2) NOT NULL,
    quantity_received integer DEFAULT 0 NOT NULL,
    CONSTRAINT purchase_order_items_quantity_check CHECK ((quantity > 0))
);


--
-- Name: purchase_order_items_po_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.purchase_order_items_po_item_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: purchase_order_items_po_item_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.purchase_order_items_po_item_id_seq OWNED BY public.purchase_order_items.po_item_id;


--
-- Name: purchase_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_orders (
    po_id integer NOT NULL,
    supplier_id integer,
    order_date timestamp with time zone DEFAULT now(),
    status character varying(20) DEFAULT 'pending'::character varying,
    created_by integer,
    supplier_name character varying(160),
    supplier_contact character varying(160),
    document_no character varying(80),
    notes text,
    shipping_cost numeric(12,2) DEFAULT 0 NOT NULL,
    received_at timestamp with time zone,
    received_by integer,
    CONSTRAINT purchase_orders_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'partially_received'::character varying, 'received'::character varying, 'cancelled'::character varying])::text[]))),
    CONSTRAINT purchase_orders_shipping_cost_check CHECK (shipping_cost >= (0)::numeric)
);


--
-- Name: purchase_orders_po_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.purchase_orders_po_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: purchase_orders_po_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.purchase_orders_po_id_seq OWNED BY public.purchase_orders.po_id;


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    role_name character varying(20) NOT NULL,
    can_manage_inventory boolean DEFAULT false NOT NULL,
    can_manage_users boolean DEFAULT false NOT NULL,
    can_use_pos boolean DEFAULT true NOT NULL,
    can_view_sales boolean DEFAULT false NOT NULL,
    can_manage_purchasing boolean DEFAULT false NOT NULL,
    can_submit_stocktake boolean DEFAULT false NOT NULL
);


--
-- Name: sale_item_lots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sale_item_lots (
    sale_item_lot_id bigint NOT NULL,
    sale_item_id bigint NOT NULL,
    lot_id bigint NOT NULL,
    quantity integer NOT NULL,
    unit_cost numeric(12,2) NOT NULL,
    returned_quantity integer DEFAULT 0 NOT NULL,
    CONSTRAINT sale_item_lots_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT sale_item_lots_unit_cost_check CHECK ((unit_cost >= (0)::numeric))
);


--
-- Name: sale_item_lots_sale_item_lot_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sale_item_lots_sale_item_lot_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sale_item_lots_sale_item_lot_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sale_item_lots_sale_item_lot_id_seq OWNED BY public.sale_item_lots.sale_item_lot_id;


--
-- Name: sale_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sale_items (
    item_id integer NOT NULL,
    sale_id integer,
    product_id integer,
    quantity integer NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    subtotal numeric(12,2) NOT NULL,
    cost_price numeric(12,2) DEFAULT 0 NOT NULL,
    returned_quantity integer DEFAULT 0 NOT NULL,
    stock_condition character varying(20) DEFAULT 'normal'::character varying NOT NULL,
    CONSTRAINT sale_items_stock_condition_check CHECK (((stock_condition)::text = ANY ((ARRAY['normal'::character varying, 'damaged'::character varying])::text[])))
);


--
-- Name: sale_items_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sale_items_item_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sale_items_item_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sale_items_item_id_seq OWNED BY public.sale_items.item_id;


--
-- Name: sale_return_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sale_return_requests (
    request_id bigint NOT NULL,
    sale_id integer NOT NULL,
    requested_by integer NOT NULL,
    decided_by integer,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    items jsonb NOT NULL,
    reason character varying(200) NOT NULL,
    decision_note character varying(200),
    decision_details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    requester_seen_at timestamp with time zone,
    CONSTRAINT sale_return_requests_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[])))
);


--
-- Name: sale_return_requests_request_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sale_return_requests_request_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sale_return_requests_request_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sale_return_requests_request_id_seq OWNED BY public.sale_return_requests.request_id;


--
-- Name: sales; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales (
    sale_id integer NOT NULL,
    total_amount numeric(12,2) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    user_id integer,
    status character varying(20) DEFAULT 'completed'::character varying NOT NULL,
    cancelled_at timestamp with time zone,
    cancelled_by integer,
    returned_amount numeric(12,2) DEFAULT 0 NOT NULL
);


--
-- Name: sales_sale_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sales_sale_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sales_sale_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sales_sale_id_seq OWNED BY public.sales.sale_id;


--
-- Name: shop_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shop_settings (
    id integer NOT NULL,
    shop_name character varying(160) DEFAULT 'Stationery Depot'::character varying NOT NULL,
    tax_id character varying(40) DEFAULT ''::character varying NOT NULL,
    address text DEFAULT ''::text NOT NULL,
    phone character varying(40) DEFAULT ''::character varying NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: shop_settings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shop_settings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shop_settings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shop_settings_id_seq OWNED BY public.shop_settings.id;


--
-- Name: stock_movements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_movements (
    movement_id integer NOT NULL,
    product_id integer,
    movement_type character varying(10) NOT NULL,
    quantity integer NOT NULL,
    reference_no character varying(50),
    note text,
    user_id integer,
    created_at timestamp without time zone DEFAULT now(),
    CONSTRAINT stock_movements_movement_type_check CHECK (((movement_type)::text = ANY ((ARRAY['IN'::character varying, 'OUT'::character varying, 'ADJUST'::character varying])::text[])))
);


--
-- Name: stock_movements_movement_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.stock_movements_movement_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: stock_movements_movement_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.stock_movements_movement_id_seq OWNED BY public.stock_movements.movement_id;


--
-- Name: stocktake_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stocktake_requests (
    request_id bigint NOT NULL,
    product_id integer NOT NULL,
    requested_by integer NOT NULL,
    decided_by integer,
    product_name character varying(200) NOT NULL,
    sku character varying(50) NOT NULL,
    previous_stock integer NOT NULL,
    lot_stock integer NOT NULL,
    counted_stock integer NOT NULL,
    note character varying(200) NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    decision_note character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    requester_seen_at timestamp with time zone,
    CONSTRAINT stocktake_requests_counted_stock_check CHECK ((counted_stock >= 0)),
    CONSTRAINT stocktake_requests_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[])))
);


--
-- Name: stocktake_requests_request_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.stocktake_requests_request_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: stocktake_requests_request_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.stocktake_requests_request_id_seq OWNED BY public.stocktake_requests.request_id;


--
-- Name: stocktake_session_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stocktake_session_items (
    item_id bigint NOT NULL,
    session_id bigint NOT NULL,
    product_id integer NOT NULL,
    sku character varying(50) NOT NULL,
    product_name character varying(200) NOT NULL,
    previous_stock integer NOT NULL,
    lot_stock integer NOT NULL,
    counted_stock integer,
    note character varying(200) DEFAULT ''::character varying NOT NULL,
    updated_by integer,
    counted_at timestamp with time zone,
    recount_reason character varying(200),
    is_required boolean DEFAULT true NOT NULL,
    CONSTRAINT stocktake_session_items_counted_stock_check CHECK (((counted_stock IS NULL) OR (counted_stock >= 0)))
);


--
-- Name: stocktake_session_items_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.stocktake_session_items_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: stocktake_session_items_item_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.stocktake_session_items_item_id_seq OWNED BY public.stocktake_session_items.item_id;


--
-- Name: stocktake_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stocktake_sessions (
    session_id bigint NOT NULL,
    title character varying(120) NOT NULL,
    status character varying(24) DEFAULT 'draft'::character varying NOT NULL,
    created_by integer NOT NULL,
    submitted_by integer,
    decided_by integer,
    decision_note character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    submitted_at timestamp with time zone,
    decided_at timestamp with time zone,
    requester_seen_at timestamp with time zone,
    CONSTRAINT stocktake_sessions_status_check CHECK (((status)::text = ANY ((ARRAY['draft'::character varying, 'needs_recount'::character varying, 'submitted'::character varying, 'approved'::character varying, 'rejected'::character varying, 'cancelled'::character varying])::text[])))
);


--
-- Name: stocktake_sessions_session_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.stocktake_sessions_session_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: stocktake_sessions_session_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.stocktake_sessions_session_id_seq OWNED BY public.stocktake_sessions.session_id;


--
-- Name: suppliers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppliers (
    supplier_id integer NOT NULL,
    supplier_name character varying(150) NOT NULL,
    contact_name character varying(100),
    phone character varying(20),
    email character varying(100),
    address text
);


--
-- Name: suppliers_supplier_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.suppliers_supplier_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: suppliers_supplier_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.suppliers_supplier_id_seq OWNED BY public.suppliers.supplier_id;


--
-- Name: supplier_product_prices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_product_prices (
    supplier_id integer NOT NULL,
    product_id integer NOT NULL,
    supplier_sku character varying(80),
    unit_cost numeric(12,2) NOT NULL,
    min_order_quantity integer DEFAULT 1 NOT NULL,
    lead_time_days integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT supplier_product_prices_unit_cost_check CHECK ((unit_cost >= (0)::numeric)),
    CONSTRAINT supplier_product_prices_min_order_quantity_check CHECK ((min_order_quantity > 0)),
    CONSTRAINT supplier_product_prices_lead_time_days_check CHECK (((lead_time_days IS NULL) OR (lead_time_days >= 0)))
);


--
-- Name: supplier_product_prices; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_product_prices
    ADD CONSTRAINT supplier_product_prices_pkey PRIMARY KEY (supplier_id, product_id);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    user_id integer NOT NULL,
    username character varying(50) NOT NULL,
    password_hash character varying(255) NOT NULL,
    role character varying(20) DEFAULT 'staff'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    first_name character varying(100) DEFAULT ''::character varying NOT NULL,
    last_name character varying(100) DEFAULT ''::character varying NOT NULL,
    avatar_emoji character varying(16),
    avatar_image bytea,
    avatar_mime_type character varying(40),
    avatar_color character varying(20) DEFAULT 'sage'::character varying NOT NULL,
    work_status character varying(16) DEFAULT 'working'::character varying NOT NULL,
    is_protected boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    disabled_at timestamp with time zone,
    disabled_reason character varying(500)
);


--
-- Name: users_user_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_user_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_user_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_user_id_seq OWNED BY public.users.user_id;


--
-- Name: audit_logs log_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs ALTER COLUMN log_id SET DEFAULT nextval('public.audit_logs_log_id_seq'::regclass);


--
-- Name: categories category_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories ALTER COLUMN category_id SET DEFAULT nextval('public.categories_category_id_seq'::regclass);


--
-- Name: inventory_lots lot_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots ALTER COLUMN lot_id SET DEFAULT nextval('public.inventory_lots_lot_id_seq'::regclass);


--
-- Name: product_delete_requests request_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_delete_requests ALTER COLUMN request_id SET DEFAULT nextval('public.product_delete_requests_request_id_seq'::regclass);


--
-- Name: products product_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products ALTER COLUMN product_id SET DEFAULT nextval('public.products_product_id_seq'::regclass);


--
-- Name: purchase_order_items po_item_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items ALTER COLUMN po_item_id SET DEFAULT nextval('public.purchase_order_items_po_item_id_seq'::regclass);


--
-- Name: purchase_orders po_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders ALTER COLUMN po_id SET DEFAULT nextval('public.purchase_orders_po_id_seq'::regclass);


--
-- Name: sale_item_lots sale_item_lot_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_item_lots ALTER COLUMN sale_item_lot_id SET DEFAULT nextval('public.sale_item_lots_sale_item_lot_id_seq'::regclass);


--
-- Name: sale_items item_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items ALTER COLUMN item_id SET DEFAULT nextval('public.sale_items_item_id_seq'::regclass);


--
-- Name: sale_return_requests request_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_return_requests ALTER COLUMN request_id SET DEFAULT nextval('public.sale_return_requests_request_id_seq'::regclass);


--
-- Name: sales sale_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales ALTER COLUMN sale_id SET DEFAULT nextval('public.sales_sale_id_seq'::regclass);


--
-- Name: shop_settings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settings ALTER COLUMN id SET DEFAULT nextval('public.shop_settings_id_seq'::regclass);


--
-- Name: stock_movements movement_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements ALTER COLUMN movement_id SET DEFAULT nextval('public.stock_movements_movement_id_seq'::regclass);


--
-- Name: stocktake_requests request_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_requests ALTER COLUMN request_id SET DEFAULT nextval('public.stocktake_requests_request_id_seq'::regclass);


--
-- Name: stocktake_session_items item_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_session_items ALTER COLUMN item_id SET DEFAULT nextval('public.stocktake_session_items_item_id_seq'::regclass);


--
-- Name: stocktake_sessions session_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_sessions ALTER COLUMN session_id SET DEFAULT nextval('public.stocktake_sessions_session_id_seq'::regclass);


--
-- Name: suppliers supplier_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers ALTER COLUMN supplier_id SET DEFAULT nextval('public.suppliers_supplier_id_seq'::regclass);


--
-- Name: users user_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN user_id SET DEFAULT nextval('public.users_user_id_seq'::regclass);


--
-- Name: app_migrations app_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_migrations
    ADD CONSTRAINT app_migrations_pkey PRIMARY KEY (migration_key);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (log_id);


--
-- Name: categories categories_category_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_category_name_key UNIQUE (category_name);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (category_id);


--
-- Name: inventory_lots inventory_lots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_pkey PRIMARY KEY (lot_id);


--
-- Name: product_delete_requests product_delete_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_delete_requests
    ADD CONSTRAINT product_delete_requests_pkey PRIMARY KEY (request_id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (product_id);


--
-- Name: product_images product_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (product_id);


--
-- Name: products products_sku_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_sku_key UNIQUE (sku);


--
-- Name: purchase_order_items purchase_order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items
    ADD CONSTRAINT purchase_order_items_pkey PRIMARY KEY (po_item_id);


--
-- Name: purchase_orders purchase_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (po_id);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (role_name);


--
-- Name: sale_item_lots sale_item_lots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_item_lots
    ADD CONSTRAINT sale_item_lots_pkey PRIMARY KEY (sale_item_lot_id);


--
-- Name: sale_items sale_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_pkey PRIMARY KEY (item_id);


--
-- Name: sale_return_requests sale_return_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_return_requests
    ADD CONSTRAINT sale_return_requests_pkey PRIMARY KEY (request_id);


--
-- Name: sales sales_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_pkey PRIMARY KEY (sale_id);


--
-- Name: shop_settings shop_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shop_settings
    ADD CONSTRAINT shop_settings_pkey PRIMARY KEY (id);


--
-- Name: stock_movements stock_movements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_pkey PRIMARY KEY (movement_id);


--
-- Name: stocktake_requests stocktake_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_requests
    ADD CONSTRAINT stocktake_requests_pkey PRIMARY KEY (request_id);


--
-- Name: stocktake_session_items stocktake_session_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_session_items
    ADD CONSTRAINT stocktake_session_items_pkey PRIMARY KEY (item_id);


--
-- Name: stocktake_session_items stocktake_session_items_session_id_product_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_session_items
    ADD CONSTRAINT stocktake_session_items_session_id_product_id_key UNIQUE (session_id, product_id);


--
-- Name: stocktake_sessions stocktake_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_sessions
    ADD CONSTRAINT stocktake_sessions_pkey PRIMARY KEY (session_id);


--
-- Name: suppliers suppliers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT suppliers_pkey PRIMARY KEY (supplier_id);


--
-- Name: supplier_product_prices supplier_product_prices_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_product_prices
    ADD CONSTRAINT supplier_product_prices_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers(supplier_id) ON DELETE CASCADE;


--
-- Name: supplier_product_prices supplier_product_prices_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_product_prices
    ADD CONSTRAINT supplier_product_prices_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(product_id) ON DELETE CASCADE;


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- Name: user_presence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_presence (
    user_id integer NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    session_id character varying(128) NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_presence_pkey PRIMARY KEY (user_id, session_id)
);

CREATE INDEX user_presence_last_seen_idx ON public.user_presence (last_seen_at);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: idx_po_items_po; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_po_items_po ON public.purchase_order_items USING btree (po_id);


--
-- Name: idx_stock_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_stock_product ON public.stock_movements USING btree (product_id);


--
-- Name: product_delete_requests_one_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_delete_requests_one_pending ON public.product_delete_requests USING btree (product_id) WHERE ((status)::text = 'pending'::text);


--
-- Name: stocktake_requests_one_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX stocktake_requests_one_pending ON public.stocktake_requests USING btree (product_id) WHERE ((status)::text = 'pending'::text);


--
-- Name: stocktake_session_items_session_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stocktake_session_items_session_idx ON public.stocktake_session_items USING btree (session_id, product_name, product_id);


--
-- Name: stocktake_sessions_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX stocktake_sessions_one_active ON public.stocktake_sessions USING btree ((true)) WHERE ((status)::text = ANY ((ARRAY['draft'::character varying, 'needs_recount'::character varying, 'submitted'::character varying])::text[]));


--
-- Name: audit_logs audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: inventory_lots inventory_lots_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(product_id) ON DELETE CASCADE;


--
-- Name: inventory_lots inventory_lots_purchase_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders(po_id) ON DELETE SET NULL;


--
-- Name: product_delete_requests product_delete_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_delete_requests
    ADD CONSTRAINT product_delete_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: product_delete_requests product_delete_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_delete_requests
    ADD CONSTRAINT product_delete_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(user_id) ON DELETE RESTRICT;


--
-- Name: products products_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(category_id);


--
-- Name: product_images product_images_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(product_id) ON DELETE CASCADE;


--
-- Name: purchase_order_items purchase_order_items_po_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items
    ADD CONSTRAINT purchase_order_items_po_id_fkey FOREIGN KEY (po_id) REFERENCES public.purchase_orders(po_id) ON DELETE CASCADE;


--
-- Name: purchase_order_items purchase_order_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items
    ADD CONSTRAINT purchase_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(product_id);


--
-- Name: purchase_orders purchase_orders_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(user_id);


--
-- Name: purchase_orders purchase_orders_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: purchase_orders purchase_orders_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers(supplier_id);


--
-- Name: sale_item_lots sale_item_lots_lot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_item_lots
    ADD CONSTRAINT sale_item_lots_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.inventory_lots(lot_id) ON DELETE RESTRICT;


--
-- Name: sale_item_lots sale_item_lots_sale_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_item_lots
    ADD CONSTRAINT sale_item_lots_sale_item_id_fkey FOREIGN KEY (sale_item_id) REFERENCES public.sale_items(item_id) ON DELETE CASCADE;


--
-- Name: sale_items sale_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(product_id);


--
-- Name: sale_items sale_items_sale_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales(sale_id) ON DELETE CASCADE;


--
-- Name: sale_return_requests sale_return_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_return_requests
    ADD CONSTRAINT sale_return_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: sale_return_requests sale_return_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_return_requests
    ADD CONSTRAINT sale_return_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(user_id) ON DELETE RESTRICT;


--
-- Name: sale_return_requests sale_return_requests_sale_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_return_requests
    ADD CONSTRAINT sale_return_requests_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales(sale_id) ON DELETE RESTRICT;


--
-- Name: sales sales_cancelled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: sales sales_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: stock_movements stock_movements_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(product_id);


--
-- Name: stock_movements stock_movements_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id);


--
-- Name: stocktake_requests stocktake_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_requests
    ADD CONSTRAINT stocktake_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: stocktake_requests stocktake_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_requests
    ADD CONSTRAINT stocktake_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(user_id) ON DELETE RESTRICT;


--
-- Name: stocktake_session_items stocktake_session_items_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_session_items
    ADD CONSTRAINT stocktake_session_items_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.stocktake_sessions(session_id) ON DELETE CASCADE;


--
-- Name: stocktake_session_items stocktake_session_items_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_session_items
    ADD CONSTRAINT stocktake_session_items_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: stocktake_sessions stocktake_sessions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_sessions
    ADD CONSTRAINT stocktake_sessions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(user_id) ON DELETE RESTRICT;


--
-- Name: stocktake_sessions stocktake_sessions_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_sessions
    ADD CONSTRAINT stocktake_sessions_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: stocktake_sessions stocktake_sessions_submitted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stocktake_sessions
    ADD CONSTRAINT stocktake_sessions_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.users(user_id) ON DELETE SET NULL;


--
-- Name: users users_role_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_fkey FOREIGN KEY (role) REFERENCES public.roles(role_name) ON UPDATE CASCADE;


--
-- PostgreSQL database dump complete
--

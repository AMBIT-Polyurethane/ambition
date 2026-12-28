export type Role = "customer" | "employee" | "admin";
export type Status = "pending" | "active" | "disabled";
export type Audience = "all" | "customer" | "employee";
export type OrderStatus = "new" | "processing" | "completed" | "cancelled";

export type Company = {
  id: string;
  name: string;
  account_no: string | null;
  default_branch_id: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  notes?: string | null;
  active?: boolean;
  contact_name?: string | null;
  bill_address?: string | null;
  ship_address?: string | null;
  qb_id?: string | null;
  source?: "admin" | "quickbooks" | "app";
  needs_qb_setup?: boolean;
  sales_rep_id?: string | null; // 0028: the customer's sales rep (credited with their orders)
  house_account?: boolean; // 0060: a House Account (their orders credit no sales rep)
  distributor?: boolean; // 0062: a 3rd-party Distributor Partner (expense receipts list the customers of theirs that were seen)
  created_by?: string | null;
};

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  /** Ticked "Text me order updates" (database update 0103). */
  sms_opt_in?: boolean | null;
  title: string | null;
  role: Role;
  status: Status;
  company_id: string | null;
  branch_id: string | null;
  requested_company: string | null;
  requested_account_no: string | null;
  created_at: string;
  approved_at: string | null;
  company?: (Pick<Company, "id" | "name" | "account_no" | "default_branch_id"> & { ops_enabled?: boolean }) | null;
  // Staff roles (migration 0011; missing until it's run)
  job_role?: string | null;
  /** 0151: the location this person is warehouse manager of, when they aren't on the Warehouse role (Admin › Branches). */
  manages_branch?: string | null;
  perms?: string[] | null;
  /** The person's own home-screen app layout (migration 0014). */
  home_apps?: unknown;
  monthly_goal?: number | null;
  home_layout?: unknown; // 0029: {"order": [...], "hidden": [...]} for the Home board // Sales widget goal, set by an admin (0027)
  // AMBIT-OPS (0031): their role in their company's workspace; AMBIT admins: the workspace they're helping in
  ops_role?: string | null;
  ops_location_id?: string | null;
  ops_workspace?: string | null;
  /** Gets the "Credit check needed" emails (0043, Admin > Email alerts). */
  notify_credit?: boolean;
  /** A distributor's store (0096): their owner or one of their customers. Walled off from AMBIT. */
  partner_id?: string | null;
  partner_role?: "owner" | "customer" | null;
  /** An ADC store account (0097): anyone can make one; it never gets into AMBIT Intelligence. */
  web_only?: boolean;
  /** Approves expense reports and sees the expense dashboard (0050, Admin > Expense reports). */
  expense_approver?: boolean;
  /** The language they picked for Academy lessons (0056); null means English. */
  academy_lang?: "en" | "es" | null;
};

export type Branch = {
  id: string;
  name: string;
  state: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  sort: number;
  active: boolean;
};

export type Category = { id: string; name: string; customer_priced: boolean; sort: number; goal_group?: string | null; /** Private label group: admins only. */ admin_only?: boolean };

export type Product = {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  category_id: string | null;
  unit: string;
  list_price: number | null;
  customer_priced: boolean | null;
  image_url: string | null;
  /** Fiberglass batts: square feet one bag covers (lets people order by square feet). */
  sqft_per_unit?: number | null;
  /** On sale: charged this instead of the list price, through sale_ends (blank = until it's removed). */
  sale_price?: number | null;
  sale_ends?: string | null;
  /** The maker's MSRP (0105): what ADC shows for guns & parts (Graco and Binks require it). */
  msrp?: number | null;
  /** Spray foam: pounds in one drum or tote (0106), so a $/lb price becomes a drum price. */
  drum_lbs?: number | null;
  /** Sold one at a time (unit each) and also by the pack (0174): pieces in one pack, and what a pack is called. */
  pack_qty?: number | null;
  pack_unit?: string | null;
  /** Private label (Alpha): only admins ever see it. */
  admin_only?: boolean;
  /** Receiving asks for the Lot / Batch # and expiration (0041). */
  track_lots?: boolean | null;
  /** Months from the Mfg date to expiration, so receiving fills it in. */
  shelf_life_months?: number | null;
  ship_weight?: number | null;
  vendor_name?: string | null;
  vendor_zip?: string | null;
  vendor_lead_days?: number | null;
  active: boolean;
  sort: number;
};

export type Order = {
  /** 0118: the customer mobile that gets this order's texts (they agreed to texts). */
  sms_phone?: string | null;
  id: string;
  tax_note?: string | null;
  /** Accounting, at the credit release: collect payment at pickup / delivery; no checks taken. */
  pay_cod?: boolean;
  pay_no_checks?: boolean;
  /** Accounting, at the credit release: the customer already paid in full, nothing to collect (0042). */
  pay_prepaid?: boolean;
  /** Accounting: waiting on the customer's payment before releasing (0064). */
  pay_waiting_at?: string | null;
  pay_waiting_by_name?: string | null;
  order_no: number;
  placed_by: string | null;
  company_id: string | null;
  company_name: string;
  account_no: string | null;
  placed_by_name: string | null;
  placed_by_email: string | null;
  placed_by_phone: string | null;
  placed_by_role: Role;
  delivery_method: "pickup" | "jobsite" | "dropship";
  branch_id: string | null;
  ship_address: string | null;
  po_number: string | null;
  needed_by: string | null;
  notes: string | null;
  est_subtotal: number;
  has_customer_pricing: boolean;
  status: OrderStatus;
  email_status: string;
  email_error: string | null;
  created_at: string;
  // Customer approval (added in migration 0010; missing on databases that haven't run it yet)
  approval_status?: ApprovalStatus;
  approval_method?: "email_link" | "in_app" | "staff_recorded" | null;
  approval_email?: string | null;
  approval_sent_at?: string | null;
  approval_expires_at?: string | null;
  approval_email_status?: string | null;
  approval_email_error?: string | null;
  approved_at?: string | null;
  approved_by_name?: string | null;
  approval_note?: string | null;
  approval_ref?: string | null;
  // Order desk (migration 0011)
  stage?: OrderStage;
  ambit_po?: string | null;
  cancel_reason?: string | null;
  cancelled_by_name?: string | null;
  cancelled_at?: string | null;
  po_by_name?: string | null;
  po_at?: string | null;
  credit_status?: "pending" | "approved" | "hold" | null;
  credit_by_name?: string | null;
  credit_at?: string | null;
  credit_note?: string | null;
  scheduled_for?: string | null;
  schedule_note?: string | null;
  scheduled_by_name?: string | null;
  scheduled_at?: string | null;
  notify_status?: string | null;
  notify_error?: string | null;
  completed_at?: string | null;
  // Invoice # and the scheduled-email override (migration 0025)
  invoice_no?: string | null;
  sales_rep_id?: string | null; // 0028: the customer's rep when it was placed
  house_account?: boolean; // 0060: a House Account order (no sales rep gets credit)
  priced_at?: string | null; // 0028: invoice prices entered by the order desk
  priced_by_name?: string | null;
  notify_override_by?: string | null;
  notify_override_at?: string | null;
  // Edits (0041): each edit adds one; edited after the Invoice # was in = waiting for the CRM's invoice update.
  revision?: number;
  invoice_update_at?: string | null;
  invoice_update_by_name?: string | null;
  invoiced_total?: number | null;
};

export type OrderStage = "customer" | "needs_po" | "invoice_update" | "credit" | "hold" | "schedule" | "scheduled" | "completed" | "cancelled";

export type ApprovalStatus = "not_required" | "pending" | "approved" | "changes_requested";

export type OrderItem = {
  id: number;
  order_id: string;
  product_id: string | null;
  sku: string;
  name: string;
  unit: string;
  qty: number;
  unit_price: number | null;
  customer_priced: boolean;
  line_total: number | null;
  /** ISO priced per foam set (0030): [{ with: resin order item id or null, qty, price }]. */
  price_parts?: { with: number | null; qty: number; price: number }[] | null;
  // Item variance (0025): what the customer ordered, when a different type is loaded
  ordered_product_id?: string | null;
  ordered_sku?: string | null;
  ordered_name?: string | null;
};

export type LinkRow = {
  id: string;
  title: string;
  subtitle: string | null;
  url: string | null;
  icon: string;
  section: "forms" | "resources";
  audience: Audience;
  open_in_app: boolean;
  sort: number;
  active: boolean;
  perm?: string | null; // staff need this permission to see it (0011)
  folder?: string | null; // staff home screen folder: main | sales | forms | learn | admin (0026); empty = by kind
};

export type DocumentRow = {
  id: string;
  title: string;
  doc_type: string;
  product: string | null; // older single-product field; "products" replaces it
  products?: string[];
  category?: string | null; // SPFA library shelf
  code: string | null;
  description: string | null;
  revision?: string | null;
  renewal_on?: string | null;
  url: string | null; // where the file came from / lives on the web
  storage_path: string | null; // copy kept in the app (preferred when opening)
  audience: Audience;
  published_on: string | null;
  sort: number;
  active: boolean;
};

export type Course = {
  id: string;
  title: string;
  subtitle: string | null;
  minutes: number | null;
  lessons: number | null;
  audience: Audience;
  status: "coming_soon" | "live";
  url: string | null;
  sort: number;
};

/** A lesson inside a course (migration 0054). */
export type AcademyLesson = {
  id: string;
  course_id: string;
  number: number;
  title: string;
  summary: string | null;
  minutes: number | null;
  video_path: string | null;
  status: "draft" | "live";
  pass_pct: number;
  discussion: string | null;
  created_at: string;
  updated_at: string;
  /** 0056: "es" for a Spanish version, which points at its English lesson through translation_of. */
  lang?: "en" | "es";
  translation_of?: string | null;
  /** 0058: optional light-mode copy of the video, shown to people using the app in Light mode. */
  video_path_light?: string | null;
};

/** What a student may read about a quiz question: no answer, no explanation. */
export type AcademyQuestion = { id: string; lesson_id: string; sort: number; prompt: string; choices: string[] };

export type AcademyAttempt = {
  id: string;
  lesson_id: string;
  user_id: string;
  answers: Record<string, number>;
  score: number;
  total: number;
  passed: boolean;
  created_at: string;
};

/** What academy_submit() sends back once a quiz is graded. */
export type QuizResult = {
  score: number;
  total: number;
  passed: boolean;
  pass_pct: number;
  results: { id: string; picked: number | null; answer: number; correct: boolean; explain: string | null }[];
};

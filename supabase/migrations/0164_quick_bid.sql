-- 0164: Quick-Bid, a metal building takeoff from a handful of dimensions (no plans).
--
-- takeoffs.quick: the Quick-Bid's answers (shape, width, length, heights, pitch, panels, doors and windows, and the
--   foam layers at the walls, roof or ceiling, and floor). Empty on every plan takeoff.
-- takeoff_items.fixed_sqft: square feet worked out by the Quick-Bid, used instead of shapes drawn on a plan sheet.
--   Empty on every item drawn on plans, so nothing that exists today changes.
--
-- Both are new, empty columns on tables that already have their read and write rules, which cover them too.

alter table public.takeoffs add column if not exists quick jsonb;
alter table public.takeoff_items add column if not exists fixed_sqft numeric;

comment on column public.takeoffs.quick is 'Quick-Bid answers (lib/takeoff/quick.ts). Null on plan takeoffs.';
comment on column public.takeoff_items.fixed_sqft is 'Square feet set by a Quick-Bid instead of drawn shapes. Null on drawn items.';

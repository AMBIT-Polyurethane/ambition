-- 0135  Takeoffs: live estimate, floor overlay and the painted elevations.
--   * takeoffs.pricing: the estimate on the takeoff screen (yield, material and labor per set for open and
--     closed cell, and a rate per sq ft for everything else). Starts from the contractor's own products and
--     labor rates when the takeoff is in their AMBIT-OPS workspace.
--   * takeoffs.overlay: the 2nd floor's outline (with its stairwell) and where it sits on the 1st floor, to
--     find floors over garages, porches and other unconditioned space.
--   * takeoff_sheets.paint: on an exterior elevation, the envelope painted in the takeoff's colors (windows
--     and doors cut out) for the bid packet. It's a picture only: nothing is measured from it.
-- Safe to run more than once. ASCII only.

alter table public.takeoffs add column if not exists pricing jsonb;
alter table public.takeoffs add column if not exists overlay jsonb;
alter table public.takeoff_sheets add column if not exists paint jsonb;

select 'Takeoff overlay, live estimate and painted elevations ready' as status;

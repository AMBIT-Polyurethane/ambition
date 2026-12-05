-- 0140: Outlaw Polymer Supply's store, finished.
--  * Its look: Outlaw's charcoal across the top and orange for buttons and links (partners.accent, new: the bright
--    color a store's buttons use; empty keeps one color for everything, as Contractors Foam Supply has).
--  * Its items: the AMBIT spray foam sets Outlaw carries (AMBI-SEAL 5.0 and AMBI-TITE 204 HFO, summer and winter,
--    AMBI-ROOF 2.8 and AMBI-JACK 4.0, drums only), every gun part on ADC, and the JM and Knauf batts. The other AMBIT
--    foam items 0139 put on his sheet come off (nobody had priced or ordered them).
--  * Its photos: AMBIT's ADC product photos with Outlaw's logo where the ADC logo was (in the app at
--    /partners/outlaw/p/). Photos Brian uploads himself are never replaced.
--  * Purchase prices fill from Outlaw's AMBIT account where it has one; Brian sets his sell prices (Graco and Binks
--    parts show MSRP until he does).
-- Run AFTER the update with the store's new look is live (push first, then this). Safe to run again.

-- ---------------------------------------------------------------- the store's colors
alter table public.partners add column if not exists accent text;
alter table public.partners drop constraint if exists partners_accent_check;
alter table public.partners add constraint partners_accent_check check (accent is null or accent ~* '^#[0-9a-f]{6}$');
grant update (accent) on public.partners to authenticated;

update public.partners
   set color = '#212020', color2 = '#3a3636', accent = '#f7941d', updated_at = now()
 where id = 'outlaw';

-- ---------------------------------------------------------------- spray foam: the six sets, drums only
delete from public.partner_items i
 using public.products p
 where i.partner_id = 'outlaw' and p.id = i.product_id and p.category_id = 'ambit-foam'
   and upper(i.sku) not in ('AMB-SEAL-50', 'AMB-SEAL-50-W', 'AMB-TITE-20', 'AMB-TITE-20-W', 'AMB-ROOF-28', 'AMB-JACK')
   and not exists (select 1 from public.partner_customer_prices cp where cp.item_id = i.id);
update public.partner_items i
   set active = false, updated_at = now()
  from public.products p
 where i.partner_id = 'outlaw' and p.id = i.product_id and p.category_id = 'ambit-foam'
   and upper(i.sku) not in ('AMB-SEAL-50', 'AMB-SEAL-50-W', 'AMB-TITE-20', 'AMB-TITE-20-W', 'AMB-ROOF-28', 'AMB-JACK')
   and i.active;

insert into public.partner_items (partner_id, product_id, sku, name, description, category, unit, per_customer, basis, sort)
select 'outlaw', pr.id, pr.sku, pr.name, pr.description, c.name, pr.unit, true, 'lb', coalesce(c.sort, 999) * 1000 + coalesce(pr.sort, 0)
  from public.products pr
  left join public.categories c on c.id = pr.category_id
 where pr.active and pr.category_id = 'ambit-foam'
   and upper(pr.sku) in ('AMB-SEAL-50', 'AMB-SEAL-50-W', 'AMB-TITE-20', 'AMB-TITE-20-W', 'AMB-ROOF-28', 'AMB-JACK')
on conflict (partner_id, sku) do nothing;

-- ---------------------------------------------------------------- gun parts (every one on ADC) and JM and Knauf batts
insert into public.partner_items (partner_id, product_id, sku, name, description, category, unit, per_customer, basis, sort)
select 'outlaw', pr.id, pr.sku, pr.name, pr.description, c.name, pr.unit, false, 'unit', coalesce(c.sort, 999) * 1000 + coalesce(pr.sort, 0)
  from public.products pr
  left join public.categories c on c.id = pr.category_id
 where pr.active and pr.category_id in ('guns-and-parts', 'guns-parts') and not coalesce(pr.adc_hide, false)
on conflict (partner_id, sku) do nothing;

insert into public.partner_items (partner_id, product_id, sku, name, description, category, unit, per_customer, basis, sort)
select 'outlaw', pr.id, pr.sku, pr.name, pr.description, 'Fiberglass Batts', pr.unit, false, 'unit', coalesce(c.sort, 999) * 1000 + coalesce(pr.sort, 0)
  from public.products pr
  left join public.categories c on c.id = pr.category_id
 where pr.active and pr.category_id in ('fiberglass', 'batts') and pr.name ~ '^R\d\d'
   and (pr.name ilike '%knauf%' or pr.name ~* '-\s*JM\M')
on conflict (partner_id, sku) do nothing;

-- ---------------------------------------------------------------- photos
-- AMBIT's ADC photos with Outlaw's logo.
update public.partner_items i
   set image_url = '/partners/outlaw/p/' || x.slug || '.jpg', updated_at = now()
  from (select id, trim(both '-' from regexp_replace(lower(sku), '[^a-z0-9]+', '-', 'g')) as slug
          from public.partner_items where partner_id = 'outlaw') x
 where i.id = x.id
   and (i.image_url is null or i.image_url not like '%/product-images/partners/outlaw/%')
   and x.slug in (
    '117509', '117510', '119626', '15c852', '17x756', '19y308', '2000788', '2000810', '2000812', '2000975',
    '2000979', '2001025', '2001026', '2001033', '2001150', '2001152', '2001166', '2005267', '2005366', '2005697',
    '2006546', '2006548', '2006550', '2006552', '2006553', '2006560', '2007352', '2010991', '206996', '246352',
    '246354', '246355', '246356', '246357', '246359', '246626', '246627', '246628', '246629', '246731',
    '246814', '246962', '246964', '247824', '248129', '248130', '248133', '248137', '248279', '248893',
    '24r894', '24z834', '256385', '25p588', '25p771', '336379', '336381', '336412', '336413', '336414',
    '336415', '336417', '336418', '336419', '336420', '336422', '336437', '336441', '336442', '336443',
    '336508', 'amb-jack', 'amb-roof-28', 'amb-seal-50', 'amb-seal-50-w', 'amb-tite-20', 'amb-tite-20-w', 'au396', 'b02vak', 'b04ak',
    'b06vak', 'b07ak', 'b09e', 'b11e', 'b16e', 'b17e', 'b18e', 'b19e', 'b61vak', 'b65vak',
    'b66ak', 'b68e', 'b70e', 'b75e', 'b76e', 'b77e', 'b78e', 'e50001', 'fx37rd', 'fx42rd',
    'fx47rd', 'fx9001', 'k1241', 'k1242', 'k1243', 'k1245', 'k1250', 'k1254', 'k1292', 'k1296',
    'k1297', 'pc47rd', 'pc52rd', 'u1330', 'u1339', 'u1343', 'u1344', 'u1368', 'u1369', 'x02vak',
    'x06vak', 'x17vak', 'x20e', 'x66vak');
-- Parts with only a parts-diagram picture on ADC (no logo on those) use it too.
update public.partner_items i
   set image_url = coalesce(p.adc_image_url, p.image_url), updated_at = now()
  from public.products p
 where i.partner_id = 'outlaw' and p.id = i.product_id and i.image_url is null
   and coalesce(p.adc_image_url, p.image_url) like '/diagrams/%';

-- ---------------------------------------------------------------- purchase prices from Outlaw's AMBIT account
update public.partner_items i
   set cost = a.ambit_price, updated_at = now()
  from (select x.item_id, x.ambit_price from public.partners p
          cross join lateral (
            select i2.id as item_id,
                   case when i2.basis = 'lb' then case when pf.basis = 'lb' then round(pf.price, 4) end
                        else public.price_per_unit(pf.price, pf.basis, i2.product_id) end as ambit_price
              from public.partner_items i2
              join public.products pr on pr.id = i2.product_id
              cross join lateral public.price_for(p.company_id, i2.product_id) pf
             where i2.partner_id = p.id and pf.source = 'customer' and pr.drop_ship_partner is distinct from p.id) x
         where p.id = 'outlaw' and p.company_id is not null) a
 where i.id = a.item_id and a.ambit_price is not null and i.cost is null;

notify pgrst, 'reload schema';

select (select accent from public.partners where id = 'outlaw') as "Outlaw orange (#f7941d)",
       (select count(*) from public.partner_items i join public.products p on p.id = i.product_id
         where i.partner_id = 'outlaw' and p.category_id = 'ambit-foam' and i.active) as "foam sets (6)",
       (select count(*) from public.partner_items where partner_id = 'outlaw' and category = 'Guns & Parts') as "gun parts",
       (select count(*) from public.partner_items where partner_id = 'outlaw' and category = 'Fiberglass Batts') as "JM and Knauf batts",
       (select count(*) from public.partner_items where partner_id = 'outlaw' and image_url like '/partners/outlaw/p/%') as "with Outlaw photos",
       (select count(*) from public.partner_items where partner_id = 'outlaw') as "all Outlaw items";

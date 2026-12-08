-- 0153: Contractors Foam Supply's 2026 Graco price lists (Fusion AP list, Graco list, and Nick's text of Dec 2026).
--  * 136 parts that weren't in A.I. are added to Guns & Parts, drop shipped by CFS: 35 from the Fusion AP list and
--    101 from the Graco list. Each gets CFS's price to AMBIT (purchase price) and a sell price of CFS price + 18%,
--    rounded up to .99. 35 of them also get their MSRP (the Graco list price authorized dealers show online). The
--    others show "Request a quote" on ADC until an MSRP is filled in.
--  * Purchase prices: every part on the three lists now has CFS's 2026 price. 15C480 is left alone until Nick
--    confirms his price (27.75 is above the 22.30 MSRP).
--  * Sell prices on 10 parts already in A.I.:
--      - CFS's price changed, so cost + 18%: 100846 5.99, 15B210 89.99, 248013 100.99, 246626 44.99,
--        248131 42.99 (it had no sell price).
--      - Cost + 18% would be above the MSRP, so they sell at the MSRP: 116550 11.10, 15B565 20.80,
--        192272 27.70, 203953 5.00, 336430 140.00.
--    246355 and 25P771 keep today's sell prices until Nick confirms (they only get their purchase price).
--  * CFS's store: the new parts are added to Nick's price sheet switched off, for him to turn on.
-- Safe to run again. Run once in Supabase > SQL Editor.

begin;

-- ---------------------------------------------------------------- the 136 new parts
drop table if exists pg_temp.cfs26_new;
create temp table cfs26_new (sku text primary key, name text, description text, cost numeric(12,2),
                             sell numeric(12,2), msrp numeric(12,2), n int);
insert into cfs26_new (sku, name, description, cost, sell, msrp, n) values
  ('246347', 'Graco Fusion AP cartridge O-ring repair kit', 'KIT, REPAIR, CART.,O-RINGS. Graco part 246347.', 34.42, 40.99, null, 1),
  ('15B215', 'Graco Fusion AP cartridge lock ring', 'RING, lock. Graco part 15B215.', 102.85, 121.99, 145.50, 2),
  ('15B211', 'Graco Fusion AP cartridge retaining ring', 'RING, retaining. Graco part 15B211.', 157.28, 185.99, 222.50, 3),
  ('246491', 'Graco Fusion AP fluid housing assembly', 'HOUSING, fluid. Graco part 246491.', 499.04, 588.99, 706.00, 4),
  ('248860', 'Graco Fusion AP thread insert kit', 'KIT, thread insert, fusion. Graco part 248860.', 21.70, 25.99, null, 5),
  ('249523', 'Graco Fusion AP 4-hose fluid manifold', 'MANIFOLD, fluid, 4-hose. Graco part 249523.', 334.34, 394.99, null, 6),
  ('100139', 'Graco Fusion AP 1/8 in NPT pipe plug', 'PLUG, pipe; 1/8-27 npt. Graco part 100139.', 7.01, 8.99, null, 7),
  ('15B221', 'Graco Fusion AP 5/16-24 bolt', 'BOLT, 5/16-24. Graco part 15B221.', 19.72, 23.99, 27.90, 8),
  ('246349', 'Graco Fusion AP A-side stainless seal cartridge', 'CARTRIDGE, seal, A side, SST. Graco part 246349.', 107.44, 126.99, 152.00, 9),
  ('246350', 'Graco Fusion AP B-side stainless seal cartridge', 'CARTRIDGE, seal, B side, SST. Graco part 246350.', 107.44, 126.99, 152.00, 10),
  ('117491', 'Graco Fusion AP side seal spring', 'SPRING. Graco part 117491.', 4.84, 5.99, 6.85, 11),
  ('248128', 'Graco Fusion AP side seal O-rings, 6-pack', 'O-RING, side seal, package of 6. Graco part 248128.', 37.28, 43.99, 52.75, 12),
  ('100721', 'Graco Fusion AP 1/4 in NPT pipe plug (round and flat pattern)', 'PLUG, pipe, 1/4-18 npt; round and flat pattern guns only. Graco part 100721.', 12.30, 14.99, 17.40, 13),
  ('117792', 'Graco Fusion grease gun', 'GREASE GUN, not shown. Graco part 117792.', 51.78, 61.99, null, 14),
  ('112307', 'Graco Fusion AP 1/8 in NPT street elbow (round and flat pattern)', 'ELBOW, street; 1/8 npt (m x f), round and flat pattern guns only. Graco part 112307.', 24.32, 28.99, null, 15),
  ('AR2020', 'Graco Fusion AP AR2020 round mix chamber (000)', '20 Mix Chamber: KIT, RPR,AIR PURGE RD 000. Graco part AR2020.', 167.88, 198.99, 237.50, 16),
  ('246631', 'Graco Fusion AP #76 impingement port drill bits for AR2020, 6-pack', '20 Impingement port Bit: KIT, REPAIR, CLEANOUT TOOL #76 (6 pack of drill bits). Graco part 246631.', 38.17, 45.99, 54.00, 17),
  ('AR2929', 'Graco Fusion AP AR2929 round mix chamber (00)', '29 Mix chamber: KIT, RPR,AIR PURGE, ROUND 00. Graco part AR2929.', 167.88, 198.99, null, 18),
  ('246630', 'Graco Fusion AP #69 impingement port drill bits for AR2929, 6-pack', '29 Impingement port Bit: KIT, REPAIR, CLEANOUT TOOL #69 (6 pack of drill bits). Graco part 246630.', 38.17, 45.99, null, 19),
  ('AR3737', 'Graco Fusion AP AR3737 round mix chamber (037)', '37 Mix Chamber: KIT,ROUND,AIR PURGE,037/037. Graco part AR3737.', 172.12, 203.99, 243.50, 20),
  ('248618', 'Graco Fusion AP #63 impingement port drill bits for AR3737, 6-pack', '37 Impingement port Bit: KIT, REPAIR,CLEANOUT TOOL #63 (6 pack of drill bits). Graco part 248618.', 38.17, 45.99, null, 21),
  ('AR4242', 'Graco Fusion AP AR4242 round mix chamber (01)', '42 Mix Chamber: KIT, RPR,AIR PURGE ROUND 01.. Graco part AR4242.', 167.88, 198.99, 237.50, 22),
  ('AR4747', 'Graco Fusion AP AR4747 round mix chamber (047)', '47 Mix Chamber: KIT,ROUND,AIR PURGE,047/047. Graco part AR4747.', 167.88, 198.99, null, 23),
  ('AR5252', 'Graco Fusion AP AR5252 round mix chamber (02)', '52 Mix Chamber: KIT, RPR,AIR PURGE ROUND 02. Graco part AR5252.', 167.88, 198.99, 237.50, 24),
  ('AR6060', 'Graco Fusion AP AR6060 round mix chamber (03)', '60 Mix Chamber: KIT, RPR,AIR PURGE ROUND 03. Graco part AR6060.', 167.88, 198.99, null, 25),
  ('249114', 'Graco Fusion AP #45 nozzle drill bits for AR6060, 6-pack', '60 Nozzle Drill Bit: KIT, REPAIR,CLEANOUT TOOL,#45 (6 pack of drill bits). Graco part 249114.', 27.43, 32.99, null, 26),
  ('AR7070', 'Graco Fusion AP AR7070 round mix chamber (04)', '70 Mix Chamber: KIT, RPR,AIR PURGE ROUND 04. Graco part AR7070.', 167.88, 198.99, 237.50, 27),
  ('246624', 'Graco Fusion AP 3/32 in nozzle drill bits for AR7070, 3-pack', '70 Nozzle Drill Bit: KIT, REPAIR,CLEANOUT TOOL 3/32 (3 pack of drill bits). Graco part 246624.', 26.30, 31.99, null, 28),
  ('248010', 'Graco Fusion AP extension tip kit, 0.5 in, for AR2020', 'KIT, ACCY,EXTENSION TIP, .50 (AR2020/AF2929). Graco part 248010.', 84.82, 100.99, null, 29),
  ('248011', 'Graco Fusion AP extension tip kit, 0.5 in, for AR2929', 'KIT, ACCY,EXTENSION TIP, .50 (AR2929/AF2929). Graco part 248011.', 84.82, 100.99, null, 30),
  ('248012', 'Graco Fusion AP extension tip kit, 0.5 in, for AR4242', 'KIT, ACCY,EXTENSION TIP, .50 (AR4242/AF4242). Graco part 248012.', 84.82, 100.99, null, 31),
  ('248014', 'Graco Fusion AP extension tip kit, 1 in, for AR2020', 'KIT, ACCY,EXTENSION TIP, 1.0 (AR2020/AF2929). Graco part 248014.', 84.82, 100.99, null, 32),
  ('248015', 'Graco Fusion AP extension tip kit, 1 in, for AR2929', 'KIT, ACCY,EXTENSION TIP, 1.0 (AAR2929/AF2929). Graco part 248015.', 84.82, 100.99, null, 33),
  ('248016', 'Graco Fusion AP extension tip kit, 1 in, for AR4242', 'KIT, ACCY,EXTENSION TIP, 1.0 (AR4242/AF4242). Graco part 248016.', 84.82, 100.99, null, 34),
  ('248020', 'Graco Fusion AP extension tip air cap kit', 'KIT, ACCY,EXTENSION, air cap for use with extension tip kits. Graco part 248020.', 77.75, 91.99, null, 35),
  ('100737', 'Graco pipe plug', 'PLUG, PIPE. Graco part 100737.', 8.28, 9.99, null, 36),
  ('100840', 'Graco street elbow fitting', 'GRACO FITTING, ELBOW, STREET. Graco part 100840.', 21.32, 25.99, null, 37),
  ('111457', 'Graco O-ring packing', 'PACKING,O-RING. Graco part 111457.', 16.45, 19.99, null, 38),
  ('112309', 'Graco hex jam nut', 'NUT, HEX, JAM. Graco part 112309.', 6.26, 7.99, null, 39),
  ('116618', 'Graco magnet', 'MAGNET. Graco part 116618.', 8.40, 9.99, null, 40),
  ('117556', 'Graco elbow fitting, #8 JIC x 1/2 in NPT', 'FITTING, ELBOW, #8 JIC X 1/2NPT. Graco part 117556.', 16.89, 19.99, null, 41),
  ('117557', 'Graco elbow fitting, #10 JIC x 1/2 in NPT', 'FITTING, ELBOW, #10 JIC X 1/2NPT. Graco part 117557.', 18.95, 22.99, null, 42),
  ('117770', 'Graco reed switch with cable (2007117)', 'SWITCH, REED W/CABLE. Graco part 117770. Also numbered 2007117.', 64.68, 76.99, null, 43),
  ('2007099', 'Graco inlet check valve kit (replaces 118432)', 'VALVE, CHECK, INLET, 118432. Graco part 2007099.', 41.18, 48.99, null, 44),
  ('118433', 'Graco check valve', 'VALVE, CHECK. Graco part 118433.', 41.18, 48.99, null, 45),
  ('121312', 'Graco elbow fitting, 3/4 SAE x 1/2 JIC', 'FITTING, ELBOW, MA, 3/4 SAE X 1/2 JIC. Graco part 121312.', 9.12, 10.99, null, 46),
  ('150829', 'Graco compression spring', 'SPRING, COMPRESSION. Graco part 150829.', 10.83, 12.99, null, 47),
  ('15J915', 'Graco handle, red', 'HANDLE, RED. Graco part 15J915.', 37.00, 43.99, null, 48),
  ('15J916', 'Graco handle, blue', 'HANDLE, BLUE. Graco part 15J916.', 30.61, 36.99, null, 49),
  ('162453', 'Graco nipple fitting, 1/4 NPSM x 1/4 NPT', 'FITTING, NIPPLE, 1/4NPSM X 1/4NPT. Graco part 162453.', 20.90, 24.99, null, 50),
  ('176817', 'Graco retaining spring (176817)', 'SPRING, RETAINING. Graco part 176817.', 5.11, 6.99, null, 51),
  ('176818', 'Graco headless straight pin (176818)', 'PIN, STR, HDLS. Graco part 176818.', 11.19, 13.99, null, 52),
  ('180199', 'Graco replacement filter', 'FILTER, REPLACEMENT. Graco part 180199.', 39.40, 46.99, null, 53),
  ('183169', 'Graco retaining spring (183169)', 'SPRING, RETAINING. Graco part 183169.', 5.11, 6.99, null, 54),
  ('183210', 'Graco headless straight pin (183210)', 'PIN, STR, HDLS. Graco part 183210.', 25.34, 29.99, null, 55),
  ('224807', 'Graco base valve', 'BASE VALVE. Graco part 224807.', 5.63, 6.99, null, 56),
  ('239914', 'Graco drain valve replacement kit', 'Graco Replacement Drain Valve Kit. Graco part 239914.', 101.22, 119.99, null, 57),
  ('241008', 'Graco connecting rod replacement kit (241008)', 'KIT, REPL,CONNECTING ROD. Graco part 241008.', 216.01, 254.99, null, 58),
  ('245927', 'Graco repair kit (245927)', 'KIT, REPAIR. Graco part 245927.', 165.40, 195.99, null, 59),
  ('245971', 'Graco displacement pump, .552 (2007124)', 'PUMP, DISPLACEMENT (.552/356.26). Graco part 245971. Also numbered 2007124.', 1661.10, 1960.99, null, 60),
  ('246287', 'Graco E-stop wire harness', 'HARNESS, WIRE, E-STOP. Graco part 246287.', 162.93, 192.99, null, 61),
  ('246420', 'Graco Reactor E-20 / E-XP1 pump repair kit', 'KIT, REPAIR, PUMP, E20/XP1. Graco part 246420.', 255.88, 301.99, 362.00, 62),
  ('247827', 'Graco heater control module kit', 'KIT, MODULE, HEATER CONTROL. Graco part 247827.', 823.48, 971.99, null, 63),
  ('247828', 'Graco heater module kit', 'KIT, MODULE, HEATER. Graco part 247828.', 823.48, 971.99, null, 64),
  ('24G878', 'Graco Reactor E-20 pump board assembly kit', 'KIT,BOARD,ASSEMBLY,PUMP E20. Graco part 24G878.', 676.46, 798.99, null, 65),
  ('24G883', 'Graco Reactor 3-zone heat display kit (replaces 245977)', 'KIT,DISPLAY, HEAT THREE ZONE. Graco part 24G883.', 571.13, 673.99, null, 66),
  ('24G884', 'Graco Reactor pump display kit (replaces 245978)', 'KIT,DISPLAY,PUMP. Graco part 24G884.', 571.13, 673.99, null, 67),
  ('24K999', 'Graco transducer kit', 'KIT,TRANSDUCER. Graco part 24K999.', 230.43, 271.99, null, 68),
  ('24R736', 'Graco door-mounted disconnect switch', 'SWITCH,DISCONNECT, DOOR MOUNTED. Graco part 24R736.', 347.77, 410.99, null, 69),
  ('24U852', 'Graco dial thermometer kit', 'KIT, THERMOMETER, DIAL. Graco part 24U852.', 113.80, 134.99, null, 70),
  ('24U853', 'Graco fluid pressure gauge kit', 'KIT, GAUGE, PRESS, FLUID. Graco part 24U853.', 90.48, 106.99, null, 71),
  ('24U855', 'Graco Reactor 2 GCA MZHP module kit', 'KIT,MODULE,GCA,MZHP,REACTOR2. Graco part 24U855.', 667.27, 787.99, null, 72),
  ('255082', 'Graco 80 mesh filter kit, 2-pack', 'KIT, FILTER, 80 MESH, 2 PACK. Graco part 255082.', 37.99, 44.99, null, 73),
  ('510490', 'Graco 4 in sanitary clamp (2007115)', 'CLAMP, 4 INCH SANITARY. Graco part 510490. Also numbered 2007115.', 91.89, 108.99, null, 74),
  ('C20203', 'Graco Viton O-ring packing, 1.17 in', 'PACKING, O-RING, 1.17, VITON. Graco part C20203.', 9.07, 10.99, null, 75),
  ('16V879', 'Graco filter cap', 'CAP, FILTER. Graco part 16V879.', 77.76, 91.99, null, 76),
  ('555808', 'Graco 1/4 in MP plug with hex head', 'PLUG, 1/4MP W/ HEX HD. Graco part 555808.', 4.14, 4.99, null, 77),
  ('25B395', 'Graco 2 in bung adapter kit', 'KIT,ADAPTER, BUNG. Graco part 25B395.', 167.88, 198.99, 237.50, 78),
  ('17X499', 'Graco drain valve handle, red', 'HANDLE, VALVE, DRAIN, RED. Graco part 17X499.', 5.94, 7.99, null, 79),
  ('17X521', 'Graco drain valve handle, blue', 'HANDLE, VALVE, DRAIN, BLUE. Graco part 17X521.', 5.94, 7.99, null, 80),
  ('26D005', 'Graco Core E1 transfer pumps, 2-pack, with TPC and CAN cable', 'Graco Core E1 Transfer Pumps (2 Pack), TPC, CAN Cable. Graco part 26D005.', 5774.96, 6814.99, null, 81),
  ('26D004', 'Graco Core E1 transfer pump', 'Graco Core E1 Transfer Pump. Graco part 26D004.', 2304.33, 2719.99, 3260.00, 82),
  ('19B841', 'Graco transfer pump control box', 'GRACO CONTROL BOX,TRANSFER PUMP. Graco part 19B841.', 1162.77, 1372.99, null, 83),
  ('255228', 'Graco etched fluid inlet manifold (247837)', 'MANIFOLD,FLUID,INLET,ETCHED. Graco part 255228. Also numbered 247837.', 498.33, 588.99, null, 84),
  ('26D006', 'Graco Core E1 transfer pumps, 2-pack, with TPC, CAN cable and fluid hoses (2010539)', 'Graco Core E1 Transfer Pumps (2 Pack), TPC, CAN Cable, Fluid Hoses. Graco part 26D006. Also numbered 2010539.', 6163.73, 7273.99, null, 85),
  ('132675', 'Graco 30 mesh fluid filter', 'GRACO FILTER,FLUID, 30 MESH. Graco part 132675.', 9.40, 11.99, null, 86),
  ('18E274', 'Graco Reactor 3 TSL tubing kit, 7.5 ft', 'Kit, R3, TSL Tubing 7.5 ft. Graco part 18E274.', 39.40, 46.99, null, 87),
  ('25T322', 'Graco E1 motor kit with power cable', 'KIT, MOTOR, E1, W/ PWR CABLE. Graco part 25T322.', 1654.03, 1951.99, null, 88),
  ('132444', 'Graco O-ring, 125, FX75', 'O-RING, 125, FX75. Graco part 132444.', 15.55, 18.99, null, 89),
  ('133416', 'Graco 1/4 in NPT suction strainer', 'GRACO STRAINER,SUCTION, 1/4 NPT. Graco part 133416.', 13.36, 15.99, null, 90),
  ('18D179', 'Graco strainer housing, bare', 'GRACO HOUSING,STRAINER, BARE. Graco part 18D179.', 379.58, 447.99, null, 91),
  ('18E137', 'Graco peristaltic pump kit', 'GRACO KIT,PUMP,PERISTALTIC. Graco part 18E137.', 133.95, 158.99, null, 92),
  ('241015', 'Graco bearing housing repair kit', 'KIT, REPAIR, BEARING HSNG. Graco part 241015.', 190.09, 224.99, null, 93),
  ('241279', 'Graco connecting rod replacement kit (241279)', 'KIT,REPL,CONN ROD. Graco part 241279.', 304.47, 359.99, null, 94),
  ('2007125', 'Graco displacement pump, .743', 'PUMP, DISPL., .743/479.22. Graco part 2007125.', 2134.69, 2518.99, null, 95),
  ('2007108', 'Graco displacement pump with lube, .552', 'PUMP, DISPL., W/LUBE, .552. Graco part 2007108.', 1682.30, 1985.99, null, 96),
  ('2007119', 'Graco displacement pump with lube, .743', 'PUMP, DISPL., W/LUBE, .743. Graco part 2007119.', 2134.69, 2518.99, null, 97),
  ('2007096', 'Graco fluid pressure gauge', 'GAUGE, PRESS, FLUID. Graco part 2007096.', 76.70, 90.99, null, 98),
  ('2007101', 'Graco operator disconnect knob', 'KNOB,OPERATOR DISCONNECT. Graco part 2007101.', 63.80, 75.99, null, 99),
  ('247503', 'Graco wye strainer manifold kit', 'KIT, MANIFOLD, STRAINER, WYE. Graco part 247503.', 368.98, 435.99, null, 100),
  ('2007123', 'Graco displacement pump, .396', 'PUMP, DISPL., .396/255.79. Graco part 2007123.', 1063.81, 1255.99, null, 101),
  ('2007110', 'Graco displacement pump with lube, .396', 'Graco PUMP, DISPL. W/LUBE, .396. Graco part 2007110.', 1092.08, 1288.99, null, 102),
  ('2007105', 'Graco sensor (replaces 117484)', 'SENSOR, 117484. Graco part 2007105.', 228.31, 269.99, null, 103),
  ('18E271', 'Graco inlet strainer cap kit', 'GRACO KIT, CAP, INLET STRAINER. Graco part 18E271.', 172.12, 203.99, null, 104),
  ('15E288', 'Graco manifold insert', 'INSERT, MANIFOLD. Graco part 15E288.', 13.34, 15.99, null, 105),
  ('18E272', 'Graco Reactor 3 inlet pressure gauge kit', 'GRACO KIT,GAUGE,R3,INLET,PRESSURE. Graco part 18E272.', 142.08, 167.99, null, 106),
  ('246678', 'Graco heated hose, 50 ft x 3/8 in, 2000 psi, thermocouple, mesh scuff (Reactor 1)', 'Graco 50 ft x 3/8 in Heated Hose, 2000 psi, Thermocouple, Mesh Scuff, Reactor 1. Graco part 246678.', 1466.71, 1730.99, 2080.00, 107),
  ('246679', 'Graco heated hose, 50 ft x 3/8 in, 3500 psi, thermocouple, mesh scuff (Reactor 1)', 'Graco 50 ft x 3/8 in Heated Hose, 3500 psi, Thermocouple, Mesh Scuff, Reactor 1. Graco part 246679.', 1926.17, 2272.99, 2730.00, 108),
  ('249588', 'Graco heated hose, 50 ft x 3/8 in, 3500 psi, no cable, no scuff (Reactor 1 and 2)', 'Graco 50 ft x 3/8 in Heated Hose, 3500 psi, Without Cable, No Scuff, Reactor 1 & 2. Graco part 249588.', 1784.80, 2106.99, 2530.00, 109),
  ('24K240', 'Graco heated hose, 50 ft x 3/8 in, 2000 psi, RTD, mesh scuff (Reactor 2)', 'Graco 50 ft x 3/8 in Heated Hose, 2000 psi, RTD, Mesh Scuff, Reactor 2. Graco part 24K240.', 1466.71, 1730.99, 2080.00, 110),
  ('24K241', 'Graco heated hose, 50 ft x 3/8 in, 3500 psi, RTD, mesh scuff (Reactor 2)', 'Graco 50 ft x 3/8 in Heated Hose, 3500 psi, RTD, Mesh Scuff, Reactor 2. Graco part 24K241.', 1926.17, 2272.99, 2730.00, 111),
  ('24Y240', 'Graco heated hose, 50 ft x 3/8 in, 2000 psi, RTD, Xtreme-Wrap (Reactor 2)', 'Graco 50 ft x 3/8 in Heated Hose, 2000 psi, RTD, Xtreme-Wrap, Reactor 2. Graco part 24Y240.', 1572.74, 1855.99, 2230.00, 112),
  ('24Y241', 'Graco heated hose, 50 ft x 3/8 in, 3500 psi, RTD, Xtreme-Wrap (Reactor 2)', 'Graco 50 ft x 3/8 in Heated Hose, 3500 psi, RTD, Xtreme-Wrap, Reactor 2. Graco part 24Y241.', 2032.19, 2397.99, 2880.00, 113),
  ('24Y678', 'Graco heated hose, 50 ft x 3/8 in, 2000 psi, thermocouple, Xtreme-Wrap (Reactor 1)', 'Graco 50 ft x 3/8 in Heated Hose, 2000 psi, Thermocouple, Xtreme-Wrap, Reactor 1. Graco part 24Y678.', 1572.74, 1855.99, 2230.00, 114),
  ('24Y679', 'Graco heated hose, 50 ft x 3/8 in, 3500 psi, thermocouple, Xtreme-Wrap (Reactor 1)', 'Graco 50 ft x 3/8 in Heated Hose, 3500 psi, Thermocouple, Xtreme-Wrap, Reactor 1. Graco part 24Y679.', 2032.19, 2397.99, 2880.00, 115),
  ('256549', 'Graco heated hose, 50 ft x 3/8 in, 2000 psi, no cable, mesh scuff (Reactor 1 and 2)', 'Graco 50 ft x 3/8 in Heated Hose, 2000 psi, Without Cable, Mesh Scuff, Reactor 1 & 2. Graco part 256549.', 1325.34, 1563.99, 1875.00, 116),
  ('25P770', 'Graco high-flex whip hose, 10 ft x 1/4 in, 2000 psi (Reactor 1 and 2)', 'Graco 10 ft x 1/4 in High Flex Whip Hose, 2000 psi, Without Cable, Xtreme-Wrap, Reactor 1 & 2. Graco part 25P770.', 703.32, 829.99, 995.00, 117),
  ('25P772', 'Graco whip hose, 10 ft x 1/4 in, 3500 psi', 'HOSE,WHIP,1/4ID,3500PSI,10FT. Graco part 25P772.', 947.18, 1117.99, 1340.00, 118),
  ('25P773', 'Graco whip hose, 20 ft x 1/4 in, 3500 psi', 'HOSE,WHIP,1/4ID,3500PSI,20FT. Graco part 25P773.', 1278.69, 1508.99, 1810.00, 119),
  ('25P434', 'Graco Reactor 3 heated hose, 50 ft, 2000 psi, Xtreme-Wrap', 'GRACO 50 ft HOSE, 2000 PSI, R3, XWRAP. Graco part 25P434.', 2657.76, 3136.99, null, 120),
  ('25P776', 'Graco Reactor 3 whip hose, 20 ft, 2000 psi', 'GRACO 20 ft WHIP, R3, 2000 PSI. Graco part 25P776.', 1304.14, 1538.99, null, 121),
  ('25P435', 'Graco Reactor 3 heated hose, 100 ft, 2000 psi, Xtreme-Wrap', 'GRACO 100 ft HOSE, 2000 PSI, R3, XWRAP. Graco part 25P435.', 4792.44, 5655.99, null, 122),
  ('96B101', 'Graco Xcelerator heated hose, 50 ft x 3/8 in, 2000 psi, no cable (Reactor 3)', 'Graco Xcelerator 50 ft x 3/8 in External Heated Hose, 2000 psi, Without Cable, Mesh Scuff, Reactor 3. Graco part 96B101.', 2056.93, 2427.99, 2910.00, 123),
  ('25P437', 'Graco Reactor 3 internally heated hose, 50 ft x 3/8 in, 2000 psi, RTD', 'GRACO REACTOR HEATED HOSE,R3,IHH,3/8 in,2000,50 ft,RTD. Graco part 25P437.', 2813.26, 3319.99, null, 124),
  ('25P777', 'Graco Reactor 3 heated whip hose, 10 ft, 3500 psi', 'GRACO REACTOR HEATED HOSE,WHIP,R3,3500PSI,10FT. Graco part 25P777.', 1127.43, 1330.99, null, 125),
  ('25P778', 'Graco Reactor 3 heated whip hose, 20 ft, 3500 psi', 'GRACO REACTOR HEATED HOSE,WHIP,R3,3500PSI,20FT. Graco part 25P778.', 1491.45, 1759.99, null, 126),
  ('25P438', 'Graco Reactor 3 internally heated hose, 100 ft x 3/8 in, 2000 psi, RTD', 'GRACO REACTOR HEATED HOSE,R3,IHH,3/8 in,2000,100 ft,RTD. Graco part 25P438.', 5046.91, 5955.99, null, 127),
  ('25P534', 'Graco Reactor 3 internally heated hose, 50 ft x 3/8 in, 3500 psi', 'GRACO REACTOR HEATED HOSE,R3,IHH,3/8 in,3500,50 ft. Graco part 25P534.', 3612.00, 4262.99, null, 128),
  ('25P535', 'Graco Reactor 3 internally heated hose, 100 ft x 3/8 in, 3500 psi', 'GRACO REACTOR HEATED HOSE,R3,IHH,3/8 in,3500,100 ft. Graco part 25P535.', 6488.88, 7656.99, null, 129),
  ('25P537', 'Graco Reactor 3 internally heated hose, 50 ft x 3/8 in, 3500 psi, RTD', 'GRACO REACTOR HEATED HOSE,R3,IHH,3/8 in,3500,50 ft,RTD. Graco part 25P537.', 3746.31, 4420.99, null, 130),
  ('25P538', 'Graco Reactor 3 internally heated hose, 100 ft x 3/8 in, 3500 psi, RTD', 'GRACO REACTOR HEATED HOSE,R3,IHH,3/8 in,3500,100 ft,RTD. Graco part 25P538.', 6757.49, 7973.99, null, 131),
  ('96B125', 'Graco Xcelerator heated hose, 50 ft x 3/8 in, 2000 psi, RTD (Reactor 3)', 'Graco Xcelerator 50 ft x 3/8 in External Heated Hose, 2000 psi, RTD, Mesh Scuff, Reactor 3. Graco part 96B125.', 2212.44, 2610.99, null, 132),
  ('96B111', 'Graco Xcelerator heated hose, 50 ft x 3/8 in, 3500 psi, no cable (Reactor 3)', 'Graco Xcelerator 50 ft x 3/8 in External Heated Hose, 3500 psi, Without Cable, Mesh Scuff, Reactor 3. Graco part 96B111.', 2841.54, 3353.99, 4020.00, 133),
  ('96B145', 'Graco Xcelerator heated hose, 50 ft x 3/8 in, 3500 psi, RTD (Reactor 3)', 'Graco Xcelerator 50 ft x 3/8 in External Heated Hose, 3500 psi, RTD, Mesh Scuff, Reactor 3. Graco part 96B145.', 2989.98, 3528.99, null, 134),
  ('25P775', 'Graco Reactor 3 whip hose, 10 ft, 2000 psi', 'GRACO WHIP, LP, 10 ft, 2000PSI. Graco part 25P775.', 897.70, 1059.99, 1270.00, 135),
  ('26D095', 'Graco internally heated hose, 50 ft x 3/8 in, 2000 psi, Xtreme-Wrap (Reactor 2)', 'Graco 50 ft x 3/8 in Internal Heated Hose, 2000 psi, Without Cable, Xtreme-Wrap, Reactor 2. Graco part 26D095.', 2544.66, 3002.99, 3600.00, 136)
;

insert into public.products (sku, name, description, category_id, unit, list_price, msrp, vendor_name, drop_ship_partner, sort)
select c.sku, c.name, c.description,
       (select id from public.categories where id = 'guns-and-parts' or name ilike 'guns%parts' order by (id = 'guns-and-parts') desc limit 1),
       'each', c.sell, c.msrp, 'Contractors Foam Supply', 'cfs',
       (select coalesce(max(sort), 1300) from public.products where drop_ship_partner = 'cfs') + c.n
  from cfs26_new c
 where not exists (select 1 from public.products p where upper(p.sku) = upper(c.sku));

-- ---------------------------------------------------------------- purchase prices (CFS's price to AMBIT)
drop table if exists pg_temp.cfs26_cost;
create temp table cfs26_cost (sku text primary key, cost numeric(12,2));
insert into cfs26_cost (sku, cost) values
  ('15B202', 21.70),
  ('15B209', 44.71),
  ('15B993', 35.70),
  ('2001346', 34.99),
  ('2002347', 388.77),
  ('25E647', 27.71),
  ('336336', 4.74),
  ('336352', 815.70),
  ('336373', 102.49),
  ('336411', 1070.88),
  ('336428', 52.31),
  ('336430', 120.87),
  ('336433', 55.84),
  ('336446', 153.37),
  ('336806', 127.94),
  ('340564', 93.30),
  ('2006566', 703.32),
  ('246355', 76.70),
  ('15K365', 844.69),
  ('15B208', 27.57),
  ('248137', 30.96),
  ('15B206', 37.82),
  ('15B204', 109.92),
  ('192272', 25.90),
  ('15B223', 21.70),
  ('15B210', 75.99),
  ('246012', 389.47),
  ('246356', 57.78),
  ('117634', 11.88),
  ('117635', 11.88),
  ('248136', 77.41),
  ('15B203', 125.82),
  ('248135', 79.87),
  ('248134', 33.43),
  ('248130', 47.89),
  ('248132', 71.75),
  ('119626', 14.63),
  ('248131', 36.05),
  ('246354', 17.81),
  ('100846', 5.06),
  ('246731', 88.71),
  ('246352', 88.71),
  ('15B214', 13.93),
  ('257420', 29.69),
  ('117490', 3.04),
  ('248133', 56.02),
  ('248129', 29.05),
  ('116550', 9.55),
  ('15B205', 17.41),
  ('203953', 4.33),
  ('114070', 14.56),
  ('117485', 4.95),
  ('117509', 11.88),
  ('15B689', 19.01),
  ('117510', 38.17),
  ('15B772', 29.19),
  ('15B565', 17.11),
  ('246629', 38.17),
  ('246628', 38.17),
  ('246627', 38.17),
  ('248893', 38.17),
  ('246814', 38.17),
  ('246626', 37.46),
  ('248013', 84.82),
  ('25P771', 950.71)
;
insert into cfs26_cost (sku, cost) select sku, cost from cfs26_new on conflict (sku) do nothing;

insert into public.vendor_costs (product_id, partner_id, cost)
select p.id, 'cfs', c.cost
  from cfs26_cost c
  join public.products p on upper(p.sku) = upper(c.sku)
on conflict (product_id) do update
   set cost = excluded.cost, partner_id = 'cfs', updated_at = now()
 where public.vendor_costs.cost is distinct from excluded.cost
    or public.vendor_costs.partner_id is distinct from 'cfs';

-- ---------------------------------------------------------------- sell prices on parts already in A.I.
drop table if exists pg_temp.cfs26_sell;
create temp table cfs26_sell (sku text primary key, price numeric(12,2));
insert into cfs26_sell (sku, price) values
  ('100846', 5.99), ('15B210', 89.99), ('248013', 100.99), ('246626', 44.99), ('248131', 42.99),
  ('116550', 11.10), ('15B565', 20.80), ('192272', 27.70), ('203953', 5.00), ('336430', 140.00);

update public.products p
   set list_price = s.price
  from cfs26_sell s
 where upper(p.sku) = upper(s.sku)
   and p.list_price is distinct from s.price;

-- ---------------------------------------------------------------- CFS's store: new parts, switched off
insert into public.partner_items (partner_id, product_id, sku, name, category, unit, image_url, price, active, sort)
select 'cfs', p.id, p.sku, p.name, 'Guns & Parts', p.unit, coalesce(p.adc_image_url, p.image_url), p.msrp, false, p.sort
  from public.products p
  join cfs26_new c on upper(c.sku) = upper(p.sku)
 where exists (select 1 from public.partners x where x.id = 'cfs')
   and not exists (select 1 from public.partner_items i where i.partner_id = 'cfs' and upper(i.sku) = upper(p.sku));

commit;

-- Check: New parts (136), with MSRP (35), purchase prices from the lists (201), sell prices set (10), on CFS's sheet (136).
select (select count(*) from public.products p join cfs26_new c on upper(c.sku) = upper(p.sku)) as "New parts in A.I. (136)",
       (select count(*) from public.products p join cfs26_new c on upper(c.sku) = upper(p.sku) where p.msrp is not null) as "New parts with MSRP (35)",
       (select count(*) from public.vendor_costs v join public.products p on p.id = v.product_id
          join cfs26_cost c on upper(c.sku) = upper(p.sku) where v.cost = c.cost) as "Purchase prices match the lists (201)",
       (select count(*) from public.products p join cfs26_sell s on upper(s.sku) = upper(p.sku) where p.list_price = s.price) as "Sell prices updated (10)",
       (select count(*) from public.partner_items i join cfs26_new c on upper(c.sku) = upper(i.sku) where i.partner_id = 'cfs') as "On CFS's price sheet (136)";

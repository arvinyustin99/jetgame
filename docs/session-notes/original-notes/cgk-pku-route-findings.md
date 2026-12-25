# CGK ↔ PKU route findings (2026-12-20)

In game (dist build, g.routes):
- CGK-PKU  RW25L DOLTA DOMIL PLB JMB KUALA ROKAN_1B — 639 NM vs GC 504 (+27%)
- PKU-CGK r01 ISROR_1A ISROR JMB PLB BORAS BIDAK BUNIK RW25R — 532 NM (+6%, fine)
- PKU-CGK r02 ISROR_1A JATAM JMB PLB AMBOY RWY06 — 688 NM (+37%)

Causes:
- Name clash: FPDB W12 plans (4263579, 9893722; 508 NM) have KUALA at S01°08.6' E103°08.6' (between JMB and AD NDB).
  WIBB.csv names that row KUALS (ENR, AIP ENR 3.1). The game resolves KUALA to the WIBB STAR fix
  N01°05.8' E101°09.4' (north of PKU), so it overshoots ~40 NM and flies ROKAN 1B back south (88 NM).
- AMBOY: the enroute file says E105°56', but airnav (preferred) has the real AMBOY at E108°10' (W38), so route 02 swings east.
- MASBO is not on either direction (it is a WSSS SID fix).

Proposed fix: W12 DOLTA DOMIL PLB JMB KUALS AVKUR (= AD NDB position), then the IDMUX 1A arrival to RWY36
(AVKUR→IDMUX 301°, then 011° onto final: 70° turn). DOLTA→threshold ≈ 441 NM, so ≈ 520–530 NM total.
WIBB.csv also holds the AMDT 144 arrival fixes ATSAK IGPAL DADEV DOXOD on the same track (not transcribed as a STAR in the airchart).

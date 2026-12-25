# CGK-YIA route and three new aircraft (nothing committed)
Full record: CHANGELOG.md, "v1.14 (thirteenth round)".
Supplied-data points for the owner:
- WAHI_airchart CLP_1B: KATON -> DEHEN changed to KATON -> HK402 (HK402 was unused; RWY 11 arrivals went to the RWY 29 side).
- WAHI_airchart "DEPT OF_2B": resolved, the owner supplied the corrected path via MATUR SUWUN WAHYU AUDIA AGUSA JOG.
- AGUSA, RINCH, BERTHA and the HK fixes are not in the AirNav export; derived, see notes in data/procedures/airnav/WAHI.csv. AGUSA = VASRI is an inference.
- Many chart names are superseded (AMDT 108) with the same coordinates; PUSPA is now ONIKA.
- YIA-CGK tops near FL253, below the filed FL280.
- WIII -> WAHI still lacks coordinates for BANDO, BILIS, LEFTA, LIMAU, SPADA (as before; unused by these routes).
Not looked up: 777-300ER figures and A350-1000 VMO/VFE/VLE are from general knowledge, not a source.
Traffic: busy-route pool in src/routes.js now has the three types, so some scheduled flights changed type. Parked fleet unchanged.

Later: YIA added to the Airport scenario (CHANGELOG fourteenth round).

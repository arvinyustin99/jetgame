// v1.14 (twenty-fourth round): the real approach-light system per runway end ("ICAO RWY"). type: cat2 | cat1 | simple
// | none; lengthM where a source gives it. An end not listed (no usable source) keeps the generic pattern.
// The Indonesian AIP AD 2.14 is not public, so the WI/WA entries come from secondary sources (old AIP copies,
// operator OJT reports, KNKT reports, Jeppesen excerpts, papers); ends only flightplandatabase lists are left out
// (it gives ALSF-II on every CGK end, which the 2023 operator report contradicts).
// (An aerodrome's own "approachLights" in its v2 structures file, e.g. WMKP, wins over this table.)
export const APPROACH_LIGHTS = {
  // Jakarta Soekarno-Hatta: PALS CAT I 900 m on the CAT I ILS runways 07L/25R and 07R/25L; the third runway 06/24
  // has a localizer / RNP approach only (no CAT I ILS), so a simple system
  'WIII 07L': { type: 'cat1', lengthM: 900 }, 'WIII 25R': { type: 'cat1', lengthM: 900 },
  'WIII 07R': { type: 'cat1', lengthM: 900 }, 'WIII 25L': { type: 'cat1', lengthM: 900 },
  'WIII 06': { type: 'simple' }, 'WIII 24': { type: 'simple' },
  // Kualanamu (AIP WIMM AD 2.14)
  'WIMM 05': { type: 'cat1', lengthM: 900 }, 'WIMM 23': { type: 'cat1', lengthM: 900 },
  // Batam Hang Nadim: MALS 420 m on 04 (aerodrome chart)
  'WIDD 04': { type: 'simple', lengthM: 420 },
  // Padang Minangkabau: SALS on 15 (Jeppesen 2010)
  'WIEE 15': { type: 'simple' },
  // Jambi: none on 13 (Jeppesen: edge lights and REIL only)
  'WIJJ 13': { type: 'none' },
  // Pangkalpinang: MALS on 34 (2022 paper, seven bars)
  'WIKK 34': { type: 'simple' },
  // Banda Aceh: REIL only on 35 (Jeppesen 2008)
  'WITT 35': { type: 'none' },
  // Bengkulu: CAT I on 13 (AIP Vol III AMDT 49, 2016)
  'WIGG 13': { type: 'cat1' },
  // Tanjung Pandan: REIL only on 18, precision ALS on 36 (Jeppesen-derived)
  'WIKT 18': { type: 'none' }, 'WIKT 36': { type: 'cat1' },
  // Jakarta Halim: PALS CAT I on 24 (KNKT 2016 report), end lights only on 06 (Jeppesen 1999)
  'WIHH 24': { type: 'cat1', lengthM: 900 }, 'WIHH 06': { type: 'none' },
  // Singapore Changi (AIP WSSS AD 2.14): CAT II with red side barrettes, 20R CAT I; all 900 m
  'WSSS 02L': { type: 'cat2', lengthM: 900 }, 'WSSS 20R': { type: 'cat1', lengthM: 900 },
  'WSSS 02C': { type: 'cat2', lengthM: 900 }, 'WSSS 20C': { type: 'cat2', lengthM: 900 },
  'WSSS 02R': { type: 'cat2', lengthM: 900 }, 'WSSS 20L': { type: 'cat2', lengthM: 900 },
  // Bandung: MALS (five bars) on 29 (AP II)
  'WICC 29': { type: 'simple' },
  // Semarang: PALS CAT I 900 m on 13, MALS on 31 (OJT report, aerodrome manual)
  'WAHS 13': { type: 'cat1', lengthM: 900 }, 'WAHS 31': { type: 'simple' },
  // Kertajati: a short system on 14 and 900 m on 32 (owner's aerodrome chart, v2.0; the poles of 32 show on the imagery)
  'WICA 14': { type: 'simple', lengthM: 420 }, 'WICA 32': { type: 'cat1', lengthM: 900 },
  // v2.0: Solo 26 has the ILS (precision system), short systems or none elsewhere (partly ESTIMATED)
  'WAHQ 08': { type: 'simple', lengthM: 420 }, 'WAHQ 26': { type: 'cat1', lengthM: 900 },
  'WIMN 09': { type: 'simple', lengthM: 420 }, 'WIMN 27': { type: 'none' },
  // Yogyakarta Adisutjipto: PALS on 09, MALS on 27 (RESA study)
  'WAHH 09': { type: 'cat1' }, 'WAHH 27': { type: 'simple' },
  // Makassar: CAT I 900 m on 03 and 21; none on 31 (Jeppesen 2020)
  'WAAA 03': { type: 'cat1', lengthM: 900 }, 'WAAA 21': { type: 'cat1', lengthM: 900 }, 'WAAA 31': { type: 'none' },
};

// v1.14 (twenty-fourth round): runway ends without an ILS glide slope ("ICAO RWY" → 'LOC': a localizer / RNP
// approach). The game keeps the same 3° vertical path there (an RNP / baro-VNAV path), but the HUD names it VPATH,
// the approach call says LOC, and there is no GLIDESLOPE warning. Every other end is an ILS.
export const NON_ILS = {
  'WIII 06': 'LOC', 'WIII 24': 'LOC',
  // v1.14 (twenty-seventh round): Manado has its ILS on 18 only; the island fields (Melonguane, Naha, Siau, Miangas)
  // have a simple localizer / RNP approach (no ILS), PAPI and runway edge lights only: no approach lights (twenty-ninth round)
  'WAMM 36': 'LOC', 'WAMN 18': 'LOC', 'WAMN 36': 'LOC', 'WAMH 15': 'LOC', 'WAMH 33': 'LOC',
  'WICA 32': 'LOC', 'WADD 09': 'LOC', 'WADL 31': 'LOC', // v2.0: ILS on 14, 27 and 13 only (owner)
  'WAHQ 08': 'LOC', 'WITT 35': 'LOC', 'WIMN 09': 'LOC', 'WIMN 27': 'LOC', 'WIMB 09': 'LOC', 'WIMB 27': 'LOC', 'WIMS 12': 'LOC', 'WIMS 30': 'LOC', 'WITN 10': 'LOC', 'WITN 28': 'LOC', // v2.0
  'WIHH 06': 'LOC', // v2.0: ILS on 24 only
  'WAMO 02': 'LOC', 'WAMO 20': 'LOC', 'WAMS 03': 'LOC', 'WAMS 21': 'LOC',
};
export const approachNav = (icao, ident) => NON_ILS[`${icao} ${ident}`] || 'ILS';

// v1.14 (twenty-fourth round): arrival runways added after the city-pair routes were set (CGK 24's charted arrival,
// "APCH RWY24" through the fictional KEBUN fix): flown in Airport scenarios and by a route that asks for that runway,
// but left out when a route's wanted runway has no procedure and one is picked at random, so no existing route moves.
export const NOT_RANDOM_ARR = { 'WIII 24': true };

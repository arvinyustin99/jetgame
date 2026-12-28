// Real geography used to approximate the terrain of the region. No elevation model is shipped
// (keeps the game small): the land/sea mask comes from the Natural Earth coastline in data/coast.json
// and the relief is rebuilt from the main ranges, volcanoes, plateaus and lakes listed here
// (positions and summit heights from public sources such as Wikipedia / Global Volcanism Program).
// Coordinates are [lat, lon]; heights in metres; widths and radii in kilometres.

// Mountain spines: [lat, lon, crest height, half-width]. The terrain follows a smooth ridge along
// each polyline, with foothills on both sides and noise for valleys and spurs.
export const SPINES = [
  // Bukit Barisan, Sumatra (north-west to south-east, close to the west coast). Crest = typical height of
  // the range; the volcanoes below rise above it.
  [
    [5.40, 95.75, 1000, 22], [4.90, 96.30, 1450, 38], [4.40, 96.90, 1600, 48], [3.80, 97.30, 1750, 48],
    [3.25, 97.95, 1300, 40], [2.70, 98.55, 1200, 42], [1.95, 99.15, 1100, 34], [1.10, 99.55, 1250, 34],
    [0.20, 100.00, 1300, 34], [-0.45, 100.45, 1050, 34], [-1.10, 100.85, 1150, 34], [-1.75, 101.30, 1450, 34],
    [-2.60, 101.90, 1150, 34], [-3.50, 102.60, 1150, 34], [-4.10, 103.20, 1350, 34], [-4.90, 104.10, 1150, 32],
    [-5.40, 104.65, 950, 24], [-5.80, 105.55, 450, 14],
  ],
  // south-west Java: Banten hills, Halimun-Salak, Priangan highlands
  [[-6.55, 105.95, 400, 18], [-6.80, 106.50, 800, 30], [-7.00, 107.25, 800, 40], [-7.15, 108.30, 800, 36]],
  // Central Java: North Serayu range (Slamet to Dieng), South Serayu and the Menoreh hills west of
  // Yogyakarta, the Southern Mountains (Gunung Kidul karst to Pacitan) and the low Kendeng hills
  [[-7.25, 108.95, 900, 18], [-7.22, 109.40, 1300, 16], [-7.20, 109.85, 1700, 14]],
  [[-7.50, 109.30, 450, 12], [-7.55, 109.70, 500, 12], [-7.65, 110.10, 700, 10]],
  [[-7.95, 110.45, 350, 14], [-8.00, 110.75, 500, 16], [-7.95, 111.10, 500, 16], [-8.05, 111.50, 450, 14]],
  [[-7.15, 110.90, 250, 8], [-7.20, 111.30, 300, 8], [-7.25, 111.70, 280, 8]],
  // southern West Java hills (Tasikmalaya to Pangandaran)
  [[-7.45, 107.60, 650, 18], [-7.55, 108.10, 600, 16], [-7.60, 108.55, 350, 12]],
  // Titiwangsa (Main Range), Malay Peninsula
  [
    [6.10, 101.05, 900, 22],
    [4.70, 101.35, 1400, 28],
    [3.70, 101.72, 1100, 24],
    [2.95, 102.05, 750, 20],
    [2.45, 102.45, 450, 14]
  ],
  // Tahan range (Taman Negara)
  [[5.10, 102.10, 900, 26], [4.40, 102.40, 1200, 28], [3.90, 102.60, 700, 22]],
];

// Volcanoes and high summits: [lat, lon, height, base radius, name]
export const PEAKS = [
  [5.448, 95.658, 1810, 9, 'Seulawah Agam'],
  [4.914, 96.329, 2801, 12, 'Peuet Sague'],
  [4.813, 96.820, 2885, 12, 'Geureudong'],
  [3.750, 97.170, 3404, 14, 'Leuser'],
  [3.170, 98.392, 2460, 7, 'Sinabung'],
  [3.238, 98.520, 2212, 6, 'Sibayak'],
  [2.643, 98.600, 1972, 6, 'Pusuk Buhit'],
  [1.478, 99.209, 1862, 7, 'Lubukraya'],
  [0.686, 99.539, 2145, 8, 'Sorik Marapi'],
  [0.079, 99.980, 2912, 10, 'Talakmau'],
  [-0.381, 100.473, 2891, 9, 'Marapi'],
  [-0.386, 100.330, 2877, 8, 'Singgalang'],
  [-0.433, 100.317, 2438, 6, 'Tandikat'],
  [-0.978, 100.679, 2597, 9, 'Talang'],
  [-1.697, 101.264, 3805, 15, 'Kerinci'],
  [-2.414, 101.728, 2507, 7, 'Sumbing'],
  [-3.520, 102.620, 1952, 7, 'Kaba'],
  [-4.016, 103.121, 3173, 12, 'Dempo'],
  [-5.070, 104.120, 2262, 9, 'Pesagi'],
  [-5.450, 104.680, 2102, 9, 'Tanggamus'],
  [-5.780, 105.625, 1281, 6, 'Rajabasa'],
  [-6.270, 106.041, 1778, 8, 'Karang'],
  [-6.720, 106.480, 1929, 10, 'Halimun'],
  [-6.716, 106.733, 2211, 8, 'Salak'],
  [-6.780, 106.970, 3019, 11, 'Gede-Pangrango'],
  [-6.770, 107.600, 2084, 9, 'Tangkuban Perahu'],
  // the ring of volcanoes around the Bandung basin
  [-6.770, 107.530, 2050, 6, 'Burangrang'], [-6.830, 107.720, 2206, 6, 'Bukit Tunggul'], [-6.880, 107.770, 1818, 5, 'Manglayang'],
  [-7.160, 107.400, 2434, 7, 'Patuha'], [-7.210, 107.630, 2182, 6, 'Wayang-Windu'], [-7.140, 107.840, 2249, 6, 'Guntur'],
  [-7.320, 107.860, 2821, 8, 'Cikuray'], [-7.220, 107.720, 2608, 6, 'Kendang'],
  [-7.130, 107.650, 2343, 8, 'Malabar'],
  [-7.320, 107.730, 2665, 8, 'Papandayan'],
  [-7.320, 107.860, 2821, 8, 'Cikuray'],
  [-6.892, 108.400, 3078, 10, 'Ciremai'],
  // Central Java, Yogyakarta and the east of West Java
  [-7.242, 109.208, 3428, 16, 'Slamet'], [-7.300, 109.992, 3136, 10, 'Sindoro'], [-7.384, 110.070, 3371, 11, 'Sumbing'],
  [-7.540, 110.446, 2930, 10, 'Merapi'], [-7.455, 110.440, 3145, 11, 'Merbabu'], [-7.627, 111.192, 3265, 14, 'Lawu'],
  [-7.180, 110.330, 2050, 9, 'Ungaran'], [-7.370, 110.400, 1894, 6, 'Telomoyo'], [-6.620, 110.880, 1602, 12, 'Muria'],
  [-7.250, 108.058, 2168, 8, 'Galunggung'], [-7.230, 108.270, 1764, 8, 'Sawal'], [-7.190, 109.920, 2565, 6, 'Prau (Dieng)'],
  [-6.770, 107.950, 1684, 7, 'Tampomas'], [-7.810, 111.760, 2563, 10, 'Wilis'], [-7.130, 108.100, 1721, 6, 'Cakrabuana'],
  [4.690, 101.300, 2183, 8, 'Korbu'],
  [4.633, 102.233, 2187, 9, 'Tahan'],
  [3.830, 102.020, 2107, 8, 'Benom'],
  [3.430, 101.780, 1772, 6, 'Ulu Kali'],
  [2.370, 102.610, 1276, 6, 'Ledang'],
  [2.050, 103.530, 1010, 6, 'Belumut'],
  [-0.200, 104.620, 1165, 5, 'Daik (Lingga)'],
  [-1.720, 105.900, 699, 5, 'Maras (Bangka)'],
  [-2.580, 107.680, 510, 5, 'Tajam (Belitung)'],
  [1.100, 97.700, 886, 8, 'Nias highlands'],
];

// Highland plateaus: [lat, lon, height, radius along, radius across, orientation (deg, 0 = north)]
export const PLATEAUS = [
  [4.60, 96.85, 1200, 32, 22, 90, 'Gayo highlands'],
  [3.10, 98.45, 1300, 26, 16, 120, 'Karo plateau'],
  [2.45, 98.95, 1350, 75, 42, 135, 'Toba plateau'],
  [-0.30, 100.40, 950, 16, 12, 140, 'Agam'],
  [-2.05, 101.40, 820, 16, 7, 140, 'Kerinci valley'],
  [-7.00, 107.40, 720, 90, 38, 100, 'Priangan'],
  [-6.93, 107.62, 700, 18, 12, 90, 'Bandung basin'],
  [4.45, 101.40, 1450, 10, 7, 0, 'Cameron Highlands'],
  [-7.20, 109.90, 2000, 8, 5, 90, 'Dieng plateau'],
  [-7.40, 110.20, 380, 16, 10, 0, 'Kedu plain'],
  [-7.33, 108.20, 350, 12, 9, 0, 'Tasikmalaya'],
  [-7.62, 110.68, 100, 36, 20, 100, 'Yogyakarta–Surakarta plain'],
];

// Lakes: polygon [[lat, lon], …] or ellipse; level = water surface (m). holes = islands.
export const LAKES = [
  // Lake Toba: exact outline since v2.0 (data/lakes-west.json, src/lakes.js)
  { name: 'Laut Tawar', level: 1100, ellipse: [4.620, 96.925, 8.5, 1.8, 90] },
  { name: 'Maninjau', level: 461, ellipse: [-0.310, 100.200, 8, 4, 0] },
  { name: 'Singkarak', level: 362, ellipse: [-0.615, 100.535, 10, 3.6, 145] },
  { name: 'Kerinci', level: 783, ellipse: [-2.130, 101.480, 6, 2.6, 140] },
  { name: 'Ranau', level: 540, ellipse: [-4.860, 103.920, 8, 4.2, 135] },
];

// Cities and towns: [lat, lon, radius km, name]. Drives ground colour, buildings and night lights.
export const CITIES = [
  [-6.200, 106.830, 15, 'Jakarta'], [-6.175, 106.630, 7, 'Tangerang'], [-6.240, 107.000, 8, 'Bekasi'],
  [-6.400, 106.820, 7, 'Depok'], [-6.595, 106.800, 6, 'Bogor'], [-6.120, 106.150, 4, 'Serang'], [-6.000, 106.050, 3, 'Cilegon'],
  [-6.920, 106.930, 3, 'Sukabumi'], [-6.915, 107.610, 9, 'Bandung'],
  [-5.430, 105.260, 6, 'Bandar Lampung'], [-2.980, 104.760, 8, 'Palembang'], [-1.610, 103.610, 5, 'Jambi'],
  [0.510, 101.450, 7, 'Pekanbaru'], [1.670, 101.450, 4, 'Dumai'], [-0.950, 100.360, 6, 'Padang'], [-0.305, 100.370, 3, 'Bukittinggi'],
  [3.590, 98.670, 10, 'Medan'], [3.600, 98.485, 3, 'Binjai'], [2.960, 99.060, 4, 'Pematangsiantar'], [5.550, 95.320, 4, 'Banda Aceh'],
  [-3.800, 102.270, 4, 'Bengkulu'], [-3.295, 102.860, 3, 'Lubuklinggau'], [-2.130, 106.110, 4, 'Pangkalpinang'],
  [-2.740, 107.630, 3, 'Tanjung Pandan'], [1.120, 104.050, 7, 'Batam'], [0.920, 104.450, 4, 'Tanjung Pinang'],
  [1.330, 103.830, 11, 'Singapore'], [1.490, 103.740, 7, 'Johor Bahru'], [3.140, 101.690, 13, 'Kuala Lumpur'],
  [3.040, 101.450, 5, 'Klang'], [2.730, 101.940, 4, 'Seremban'], [2.200, 102.250, 5, 'Malacca'], [4.600, 101.080, 5, 'Ipoh'],
  [1.740, 98.780, 2.5, 'Sibolga'], [2.330, 99.060, 2, 'Balige'], [2.660, 98.935, 1.5, 'Parapat'],
  // Central Java, Yogyakarta, the rest of West Java and the western edge of East Java
  [-6.990, 110.420, 9, 'Semarang'], [-7.800, 110.370, 8, 'Yogyakarta'], [-7.570, 110.820, 7, 'Surakarta'],
  [-7.480, 110.220, 3, 'Magelang'], [-7.330, 110.500, 3, 'Salatiga'], [-7.430, 109.240, 4.5, 'Purwokerto'],
  [-6.870, 109.140, 4, 'Tegal'], [-6.890, 109.670, 4, 'Pekalongan'], [-6.710, 108.560, 5, 'Cirebon'],
  [-6.800, 110.840, 3.5, 'Kudus'], [-7.720, 109.010, 4, 'Cilacap'], [-7.330, 108.220, 4.5, 'Tasikmalaya'],
  [-7.710, 110.610, 3, 'Klaten'], [-7.670, 109.650, 2.5, 'Kebumen'], [-7.710, 110.010, 2.5, 'Purworejo'],
  [-7.860, 110.160, 2, 'Wates'], [-7.890, 110.330, 3, 'Bantul'], [-7.720, 110.360, 3.5, 'Sleman'],
  [-7.530, 110.600, 2.5, 'Boyolali'], [-6.590, 110.670, 3, 'Jepara'], [-6.750, 111.040, 3, 'Pati'],
  [-6.710, 111.340, 2.5, 'Rembang'], [-6.970, 111.420, 2.5, 'Blora'], [-6.330, 108.320, 3, 'Indramayu'],
  [-6.840, 108.230, 2.5, 'Majalengka'], [-6.860, 107.920, 2.5, 'Sumedang'], [-6.980, 108.480, 2.5, 'Kuningan'],
  [-7.810, 110.920, 2.5, 'Wonogiri'], [-7.430, 111.020, 2.5, 'Sragen'], [-7.090, 110.910, 2.5, 'Purwodadi'],
  [-6.920, 110.200, 2.5, 'Kendal'], [-6.890, 110.640, 2.5, 'Demak'], [-6.910, 109.730, 2, 'Batang'],
  [-6.870, 109.040, 2.5, 'Brebes'], [-7.400, 109.690, 2, 'Banjarnegara'], [-7.360, 109.900, 2.5, 'Wonosobo'],
  [-7.320, 110.170, 2, 'Temanggung'], [-7.390, 109.360, 2.5, 'Purbalingga'], [-7.600, 110.950, 2, 'Karanganyar'],
  [-7.680, 110.840, 2, 'Sukoharjo'], [-7.330, 108.350, 2.5, 'Ciamis'], [-7.370, 108.540, 2, 'Banjar'],
  [-7.210, 107.900, 3.5, 'Garut'], [-6.310, 107.300, 4, 'Karawang'], [-6.550, 107.440, 3, 'Purwakarta'],
  [-6.570, 107.760, 2.5, 'Subang'], [-6.820, 107.140, 3, 'Cianjur'], [-7.690, 108.650, 1.5, 'Pangandaran'],
  [-7.630, 111.520, 4, 'Madiun'], [-7.400, 111.450, 2, 'Ngawi'], [-7.870, 111.460, 3, 'Ponorogo'],
  [-7.650, 111.330, 2, 'Magetan'], [-7.150, 111.880, 2.5, 'Bojonegoro'], [-8.200, 111.100, 2, 'Pacitan'],
  // the Medan–Kuala Lumpur–Singapore corridor. North Sumatra's east coast and the Riau shore
  [3.780, 98.690, 2.5, 'Belawan'], [3.730, 98.450, 2.5, 'Stabat'], [3.910, 98.430, 1.5, 'Tanjung Pura'], [4.020, 98.280, 2, 'Pangkalan Brandan'],
  [3.550, 98.870, 2.5, 'Lubuk Pakam'], [3.570, 98.960, 2, 'Perbaungan'], [3.450, 99.150, 1.5, 'Sei Rampah'], [3.330, 99.160, 3.5, 'Tebing Tinggi'],
  [3.360, 99.440, 1.5, 'Kuala Tanjung'], [3.170, 99.420, 1.5, 'Lima Puluh'], [2.980, 99.620, 3.5, 'Kisaran'], [2.970, 99.800, 3, 'Tanjung Balai'],
  [2.570, 99.640, 1.5, 'Aek Kanopan'], [2.100, 99.830, 3.5, 'Rantau Prapat'], [2.520, 100.170, 1.5, 'Labuhan Bilik'], [2.150, 100.810, 2.5, 'Bagan Siapiapi'],
  [1.470, 102.100, 2, 'Bengkalis'], [1.010, 102.710, 1.5, 'Selat Panjang'], [1.000, 103.430, 2.5, 'Tanjung Balai Karimun'],
  // Batam and Bintan
  [1.150, 104.010, 3, 'Nagoya (Batam)'], [1.130, 104.050, 2.5, 'Batam Centre'], [1.130, 103.950, 2.5, 'Sekupang'], [1.050, 103.980, 2.5, 'Batu Aji'],
  [1.190, 104.100, 1.5, 'Nongsa'], [1.065, 104.220, 1.5, 'Tanjung Uban'],
  // Klang Valley and the Peninsula's west coast
  [3.070, 101.520, 5, 'Shah Alam'], [3.110, 101.610, 5, 'Petaling Jaya'], [3.050, 101.580, 4, 'Subang Jaya'], [2.930, 101.690, 3.5, 'Putrajaya'],
  [2.920, 101.650, 2, 'Cyberjaya'], [2.990, 101.790, 3.5, 'Kajang'], [3.320, 101.580, 2.5, 'Rawang'], [3.250, 101.650, 3, 'Selayang'],
  [3.000, 101.390, 2.5, 'Port Klang'], [2.810, 101.500, 2, 'Banting'], [2.690, 101.750, 1.5, 'Sepang'], [2.820, 101.800, 2.5, 'Nilai'],
  [2.520, 101.800, 2.5, 'Port Dickson'], [3.340, 101.250, 1.5, 'Kuala Selangor'], [3.680, 100.990, 1.5, 'Sabak Bernam'], [4.020, 101.020, 3, 'Teluk Intan'],
  [4.220, 100.700, 2.5, 'Sitiawan'], [4.230, 100.630, 2, 'Lumut'], [2.380, 102.210, 1.5, 'Alor Gajah'], [2.310, 102.430, 1.5, 'Jasin'],
  [2.270, 102.550, 1.5, 'Tangkak'], [2.040, 102.570, 3.5, 'Muar'], [1.850, 102.930, 3.5, 'Batu Pahat'], [2.010, 103.070, 1.5, 'Yong Peng'],
  [1.920, 103.180, 1.5, 'Ayer Hitam'], [2.030, 103.320, 3.5, 'Kluang'], [2.510, 102.820, 2.5, 'Segamat'], [2.430, 103.840, 1.5, 'Mersing'],
  // Johor Bahru, the Johor Strait and Singapore's towns
  [1.490, 103.390, 2.5, 'Pontian'], [1.660, 103.600, 3, 'Kulai'], [1.600, 103.650, 2, 'Senai'], [1.530, 103.660, 3.5, 'Skudai'],
  [1.430, 103.640, 4, 'Iskandar Puteri'], [1.440, 103.590, 2, 'Gelang Patah'], [1.730, 103.900, 2, 'Kota Tinggi'], [1.470, 103.900, 3.5, 'Pasir Gudang'],
  [1.437, 103.786, 3, 'Woodlands'], [1.340, 103.700, 3.5, 'Jurong West'], [1.353, 103.945, 3, 'Tampines'], [1.395, 103.900, 3, 'Sengkang'],
  [1.320, 103.645, 2.5, 'Tuas'],
];

// the northern Malay Peninsula (the west sheet's later towns, kept apart so the older towns' night lights stay
// where they were) and the towns of the east sheet (src/geo.js EAST): east Java to Papua.
export const CITIES_NORTH = [
  [5.414, 100.320, 5, 'George Town'], [5.340, 100.290, 3.5, 'Bayan Lepas'], [5.400, 100.375, 3.5, 'Butterworth'], [5.363, 100.463, 4, 'Bukit Mertajam'],
  [5.370, 100.560, 3, 'Kulim'], [5.645, 100.490, 4, 'Sungai Petani'], [6.121, 100.368, 5, 'Alor Setar'], [6.260, 100.420, 2, 'Jitra'],
  [6.440, 100.200, 3, 'Kangar'], [6.325, 99.845, 2.5, 'Kuah (Langkawi)'], [5.130, 100.490, 2, 'Parit Buntar'], [4.850, 100.740, 4, 'Taiping'],
  [4.770, 100.940, 2.5, 'Kuala Kangsar'], [4.310, 101.150, 2.5, 'Kampar'], [6.125, 102.240, 5, 'Kota Bharu'], [5.330, 103.140, 4.5, 'Kuala Terengganu'],
  [4.760, 103.420, 2.5, 'Dungun'], [4.230, 103.430, 3, 'Kemaman'], [3.810, 103.330, 5, 'Kuantan'], [3.450, 102.420, 2.5, 'Temerloh'],
  [7.010, 100.475, 5, 'Hat Yai'], [7.200, 100.595, 3.5, 'Songkhla'], [6.540, 101.280, 3, 'Yala'], [6.870, 101.250, 3, 'Pattani'],
  [6.425, 101.820, 2.5, 'Narathiwat'], [6.030, 101.965, 2, 'Sungai Kolok'], [6.620, 100.070, 2, 'Satun'], [7.560, 99.610, 3, 'Trang'],
  [7.620, 100.080, 2.5, 'Phatthalung'], [7.885, 98.390, 4.5, 'Phuket'],
  // Nias, the Batu islands and the Mentawai islands
  [1.285, 97.615, 2.5, 'Gunungsitoli'], [0.570, 97.820, 1.5, 'Teluk Dalam'], [1.395, 97.175, 1.2, 'Lahewa'], [0.965, 97.440, 1, 'Sirombu'], [1.110, 97.545, 1, 'Gido'],
  [1.389, 97.359, 0.8, 'Lotu'], [0.900, 97.583, 0.7, 'Lolowau'], [0.854, 97.807, 0.6, 'Gomo'],
  // round Lake Toba and Sibolga (OSM place nodes)
  [2.608, 98.697, 1.2, 'Pangururan'], [2.260, 98.750, 1.8, 'Dolok Sanggul'], [2.213, 98.976, 1.8, 'Siborong-borong'], [2.023, 98.965, 2, 'Tarutung'], [1.682, 98.823, 1.5, 'Pandan'],
  [2.445, 99.156, 1.2, 'Porsea'], [2.353, 99.126, 0.9, 'Laguboti'], [2.651, 98.862, 0.7, 'Tomok'], [2.671, 98.861, 0.6, 'Tuktuk'], [2.752, 98.744, 0.6, 'Simanindo'], [2.434, 98.885, 0.7, 'Nainggolan'], [2.455, 98.978, 0.6, 'Onan Runggu'],
  [2.758, 98.298, 2, 'Sidikalang'], [2.944, 98.525, 1, 'Merek'], [2.876, 98.681, 0.6, 'Haranggaol'],
  [-0.050, 98.285, 1, 'Pulau Tello'], [-1.600, 99.205, 1.2, 'Muara Siberut'], [-1.150, 98.975, 1, 'Muara Sikabaluan'], [-2.035, 99.585, 1.5, 'Tuapejat'],
  [-2.370, 99.720, 0.8, 'Sioban'], [-2.780, 100.210, 1.2, 'Sikakap'],
  // Bekasi to Bandung (OSM place nodes)
  [-6.873, 107.542, 4, 'Cimahi'], [-6.262, 107.146, 4, 'Cikarang'], [-6.259, 107.056, 3, 'Tambun'], [-6.409, 107.463, 3, 'Cikampek'], [-6.154, 107.294, 2, 'Rengasdengklok'], [-6.407, 107.003, 3.5, 'Cileungsi'], [-6.503, 107.045, 1.8, 'Jonggol'],
  [-6.641, 107.390, 1.6, 'Plered'], [-6.842, 107.473, 2.2, 'Padalarang'], [-6.811, 107.617, 1.8, 'Lembang'], [-7.030, 107.520, 2.2, 'Soreang'], [-6.941, 107.743, 2.5, 'Cileunyi'], [-6.813, 107.251, 1.5, 'Ciranjang'],
];
export const CITIES_EAST = [
  // east Java, Madura, Bali
  [-7.265, 112.740, 13, 'Surabaya'], [-7.450, 112.715, 6, 'Sidoarjo'], [-7.160, 112.650, 4, 'Gresik'], [-7.980, 112.630, 7, 'Malang'],
  [-7.820, 112.015, 4.5, 'Kediri'], [-8.100, 112.165, 3.5, 'Blitar'], [-8.065, 111.900, 2.5, 'Tulungagung'], [-7.470, 112.435, 3.5, 'Mojokerto'],
  [-7.550, 112.235, 3, 'Jombang'], [-7.645, 112.905, 3.5, 'Pasuruan'], [-7.755, 113.215, 3.5, 'Probolinggo'], [-8.170, 113.700, 5, 'Jember'],
  [-8.130, 113.225, 2.5, 'Lumajang'], [-7.705, 114.010, 2.5, 'Situbondo'], [-8.215, 114.370, 4, 'Banyuwangi'], [-7.120, 112.415, 2.5, 'Lamongan'],
  [-6.895, 112.050, 2.5, 'Tuban'], [-7.160, 113.480, 2.5, 'Pamekasan'], [-7.010, 113.860, 2.5, 'Sumenep'],
  [-8.655, 115.220, 8, 'Denpasar'], [-8.115, 115.090, 3, 'Singaraja'], [-8.540, 115.125, 3, 'Tabanan'], [-8.540, 115.325, 3, 'Gianyar'],
  // Lombok to Timor
  [-8.585, 116.110, 5.5, 'Mataram'], [-8.710, 116.270, 2.5, 'Praya'], [-8.495, 117.420, 2.5, 'Sumbawa Besar'], [-8.460, 118.730, 3, 'Bima'],
  [-8.495, 119.885, 2, 'Labuan Bajo'], [-8.610, 120.465, 2, 'Ruteng'], [-8.845, 121.660, 2.5, 'Ende'], [-8.620, 122.215, 2.5, 'Maumere'],
  [-8.340, 122.985, 1.5, 'Larantuka'], [-9.660, 120.260, 2.5, 'Waingapu'], [-10.170, 123.605, 5.5, 'Kupang'], [-9.105, 124.895, 2.5, 'Atambua'],
  [-8.555, 125.575, 5, 'Dili'], [-8.215, 124.520, 1.5, 'Kalabahi'],
  // Kalimantan, Sarawak, Brunei, Sabah
  [-3.320, 114.595, 7, 'Banjarmasin'], [-3.440, 114.830, 4, 'Banjarbaru'], [-2.210, 113.915, 4.5, 'Palangkaraya'], [-2.535, 112.950, 3.5, 'Sampit'],
  [-2.685, 111.625, 3, 'Pangkalan Bun'], [-1.255, 116.850, 7, 'Balikpapan'], [-0.500, 117.145, 7, 'Samarinda'], [-0.420, 116.985, 3, 'Tenggarong'],
  [0.130, 117.480, 4, 'Bontang'], [0.505, 117.540, 2, 'Sangatta'], [2.155, 117.490, 2.5, 'Tanjung Redeb'], [2.840, 117.365, 2, 'Tanjung Selor'],
  [3.310, 117.595, 4.5, 'Tarakan'], [4.140, 117.650, 2, 'Nunukan'], [-3.240, 116.220, 2, 'Kotabaru'], [-1.910, 116.195, 2, 'Tanah Grogot'],
  [2.295, 111.830, 4, 'Sibu'], [3.170, 113.040, 3.5, 'Bintulu'], [4.395, 113.990, 5, 'Miri'], [4.900, 114.940, 5, 'Bandar Seri Begawan'],
  [5.975, 116.095, 6, 'Kota Kinabalu'], [5.840, 118.085, 4, 'Sandakan'], [4.250, 117.890, 4, 'Tawau'], [5.030, 118.330, 2.5, 'Lahad Datu'],
  // Sulawesi
  [-5.145, 119.435, 9, 'Makassar'], [-5.205, 119.455, 3.5, 'Sungguminasa'], [-5.005, 119.575, 3, 'Maros'], [-4.010, 119.630, 3, 'Parepare'],
  [-4.540, 120.325, 3, 'Watampone'], [-2.995, 120.200, 3.5, 'Palopo'], [-2.680, 118.890, 2.5, 'Mamuju'], [-3.990, 122.515, 5, 'Kendari'],
  [-5.480, 122.605, 3.5, 'Baubau'], [-0.895, 119.870, 5, 'Palu'], [-1.395, 120.750, 2.5, 'Poso'], [-0.950, 122.790, 2.5, 'Luwuk'],
  [0.540, 123.060, 4, 'Gorontalo'], [1.480, 124.845, 6, 'Manado'], [1.440, 125.185, 3.5, 'Bitung'], [1.300, 124.840, 2.5, 'Tomohon'],
  [0.730, 124.315, 2.5, 'Kotamobagu'], [-5.410, 119.440, 2, 'Takalar'], [-5.550, 120.195, 2, 'Bulukumba'], [-3.930, 119.790, 2.5, 'Sidrap'],
  // Maluku
  [-3.695, 128.180, 5, 'Ambon'], [0.785, 127.375, 3.5, 'Ternate'], [0.675, 127.445, 1.5, 'Tidore'], [1.730, 128.010, 2, 'Tobelo'],
  [-3.330, 128.920, 2, 'Masohi'], [-5.635, 132.745, 2, 'Tual'], [-3.250, 127.095, 1.5, 'Namlea'], [-7.980, 131.300, 1.5, 'Saumlaki'],
  // Papua
  [-2.540, 140.705, 4, 'Jayapura'], [-2.600, 140.670, 3, 'Abepura'], [-2.575, 140.515, 2.5, 'Sentani'], [-0.870, 131.260, 4, 'Sorong'],
  [-0.860, 134.065, 3.5, 'Manokwari'], [-1.180, 136.090, 3, 'Biak'], [-3.365, 135.500, 3, 'Nabire'], [-4.545, 136.885, 4, 'Timika'],
  [-8.495, 140.400, 4, 'Merauke'], [-4.095, 138.945, 3, 'Wamena'], [-2.925, 132.300, 2, 'Fakfak'], [-1.880, 136.240, 1.5, 'Serui'],
  [-2.685, 141.300, 2, 'Vanimo'],
  // southern Philippines
  [7.070, 125.600, 7, 'Davao'], [6.920, 122.080, 5, 'Zamboanga'], [6.115, 125.170, 4.5, 'General Santos'], [7.220, 124.245, 3, 'Cotabato'],
];

// settled lowland belts outside Java (kampung villages under fruit trees and oil palm, zinc roofs):
// [lat1, lon1, lat2, lon2, half-width km]. Strength fades to nothing at the half-width.
export const SETTLED = [
  [4.05, 98.25, 3.55, 98.90, 30], [3.55, 98.90, 2.95, 99.85, 32], [2.95, 99.85, 2.10, 100.85, 22], // North Sumatra east coast
  [3.60, 98.55, 2.95, 99.10, 18], // Medan – Pematangsiantar
  [4.30, 100.65, 3.35, 101.20, 22], [3.35, 101.20, 2.80, 101.75, 30], [3.35, 101.45, 3.05, 101.80, 22], // Perak coast, Klang Valley
  [2.80, 101.75, 2.20, 102.35, 24], [2.20, 102.35, 1.80, 102.95, 26], [1.80, 102.95, 1.45, 103.45, 24], // Negeri Sembilan, Malacca, Muar, Batu Pahat
  [2.05, 103.30, 1.45, 103.75, 22], [1.45, 103.45, 1.50, 104.00, 16], // Kluang – Johor Bahru, the Johor Strait shore
  [1.20, 103.95, 1.03, 104.10, 9], [1.13, 104.30, 0.90, 104.50, 10], [1.03, 103.40, 0.96, 103.45, 6], // Batam, Bintan, Karimun
  [6.45, 100.25, 5.65, 100.45, 20], [5.65, 100.45, 4.85, 100.65, 18], [5.45, 100.28, 5.30, 100.25, 8], [6.15, 102.20, 5.75, 102.45, 16], // Perlis and Kedah, Province Wellesley, Penang, Kelantan
  [1.38, 97.55, 1.00, 97.65, 7], [1.00, 97.65, 0.60, 97.85, 6], [1.38, 97.15, 1.30, 97.35, 5], // the east, south and north coasts of Nias
];

// High-rise clusters, by real skyline density: [lat, lon, radius km, towers, min height m, max height m, city].
// Jakarta and Singapore are dense, Johor Bahru, Batam and Medan have real skylines, provincial capitals a
// handful of towers, small towns (Silangit, Lubuklinggau, Tanjung Pandan) none.
export const SKYLINES = [
  // Jakarta
  [-6.212, 106.820, 2.2, 260, 80, 330, 'Jakarta'], [-6.228, 106.830, 1.2, 90, 80, 250, 'Jakarta'], [-6.226, 106.808, 0.8, 50, 120, 300, 'Jakarta'],
  [-6.293, 106.810, 2.0, 70, 60, 160, 'Jakarta'], [-6.155, 106.850, 1.4, 60, 60, 200, 'Jakarta'], [-6.158, 106.905, 1.5, 70, 60, 170, 'Jakarta'],
  [-6.115, 106.760, 2.0, 80, 60, 180, 'Jakarta'], [-6.188, 106.735, 1.8, 60, 60, 170, 'Jakarta'], [-6.243, 106.866, 1.5, 50, 60, 180, 'Jakarta'],
  [-6.180, 106.835, 1.8, 70, 50, 150, 'Jakarta'], [-6.190, 106.770, 1.5, 40, 50, 140, 'Jakarta'], [-6.070, 106.700, 2.0, 30, 50, 140, 'Jakarta'],
  [-6.225, 106.655, 2.5, 50, 50, 150, 'Tangerang'], [-6.300, 106.660, 2.5, 40, 50, 140, 'Tangerang'], [-6.245, 106.990, 2.5, 60, 50, 150, 'Bekasi'],
  [-6.380, 106.830, 2.0, 25, 50, 120, 'Depok'], [-6.590, 106.800, 1.5, 8, 40, 90, 'Bogor'], [-6.910, 107.610, 2.0, 30, 40, 120, 'Bandung'], [-6.890, 107.600, 1.2, 12, 40, 100, 'Bandung'],
  // Singapore and Johor
  [1.282, 103.852, 1.2, 140, 120, 290, 'Singapore'], [1.285, 103.860, 0.6, 20, 150, 250, 'Singapore'], [1.307, 103.835, 1.6, 80, 80, 190, 'Singapore'],
  [1.353, 103.945, 2.2, 130, 40, 110, 'Singapore'], [1.373, 103.950, 1.6, 60, 40, 90, 'Singapore'], [1.325, 103.930, 2.0, 100, 40, 100, 'Singapore'],
  [1.398, 103.900, 2.6, 160, 50, 130, 'Singapore'], [1.370, 103.880, 2.0, 80, 40, 100, 'Singapore'], [1.360, 103.845, 2.4, 110, 40, 110, 'Singapore'],
  [1.334, 103.850, 1.5, 70, 40, 110, 'Singapore'], [1.290, 103.810, 2.0, 110, 50, 160, 'Singapore'], [1.335, 103.742, 2.5, 110, 40, 140, 'Singapore'],
  [1.436, 103.786, 2.2, 90, 40, 100, 'Singapore'], [1.380, 103.750, 2.2, 80, 40, 100, 'Singapore'], [1.318, 103.893, 1.5, 60, 40, 120, 'Singapore'],
  [1.463, 103.762, 2.0, 70, 80, 220, 'Johor Bahru'], [1.420, 103.650, 2.0, 30, 60, 160, 'Johor Bahru'],
  // Kuala Lumpur
  [3.150, 101.710, 3.0, 160, 80, 450, 'Kuala Lumpur'],
  // Sumatra and the islands
  [
    3.110,
    101.620,
    1.5,
    40,
    40,
    140,
    'Petaling Jaya'
  ], [3.070, 101.520, 1.2, 15, 30, 110, 'Shah Alam'], [2.930, 101.690, 1.2, 15, 40, 140, 'Putrajaya'],
  [1.425, 103.635, 1.2, 15, 40, 150, 'Iskandar Puteri'], [1.470, 103.900, 1.0, 6, 30, 80, 'Pasir Gudang'],
  [1.143, 104.012, 2.5, 35, 50, 150, 'Batam'], [1.128, 104.055, 1.5, 15, 40, 110, 'Batam'], [3.588, 98.675, 2.5, 45, 50, 160, 'Medan'],
  [-2.983, 104.755, 2.0, 18, 40, 120, 'Palembang'], [0.510, 101.447, 2.0, 14, 40, 110, 'Pekanbaru'], [
    -5.420,
    105.260,
    1.5,
    8,
    35,
    90,
    'Bandar Lampung'
  ],
  [-0.940, 100.360, 1.5, 6, 30, 70, 'Padang'], [-1.610, 103.610, 1.2, 4, 30, 70, 'Jambi'], [5.550, 95.320, 1.0, 2, 30, 50, 'Banda Aceh'],
  [-3.800, 102.280, 1.0, 2, 30, 50, 'Bengkulu'], [
    -2.130,
    106.110,
    1.0,
    3,
    30,
    60,
    'Pangkalpinang'
  ], [0.920, 104.450, 1.0, 4, 30, 70, 'Tanjung Pinang'],
  // Central Java and Yogyakarta
  [-6.985, 110.415, 1.5, 25, 40, 110, 'Semarang'], [-7.780, 110.385, 1.5, 15, 30, 70, 'Yogyakarta'], [-7.565, 110.815, 1.2, 12, 30, 90, 'Solo'],
  [-6.720, 108.550, 1.0, 5, 30, 60, 'Cirebon'],
  // the northern Peninsula
  [5.425, 100.325, 2.2, 70, 50, 230, 'George Town'], [5.330, 100.295, 1.8, 30, 50, 130, 'Bayan Lepas'], [5.400, 100.370, 1.2, 12, 40, 110, 'Butterworth'],
  [6.120, 100.368, 1.0, 4, 30, 80, 'Alor Setar'], [7.010, 100.475, 1.2, 10, 30, 100, 'Hat Yai'], [6.125, 102.240, 1.0, 5, 30, 80, 'Kota Bharu'],
  [3.810, 103.330, 1.2, 6, 30, 90, 'Kuantan'],
  // the new towns and factory towns east of Bekasi (towers of Lippo Cikarang, Meikarta and Jababeka; heights ESTIMATED)
  [-6.335, 107.130, 1.6, 34, 50, 150, 'Cikarang'], [-6.290, 107.160, 1.8, 18, 40, 110, 'Cikarang'], [-6.262, 107.080, 1.5, 10, 40, 100, 'Tambun'], [-6.322, 107.300, 1.8, 14, 35, 95, 'Karawang'],
];
// the east sheet, built with it
export const SKYLINES_EAST = [
  [-7.265, 112.740, 2.5, 70, 50, 200, 'Surabaya'], [-7.285, 112.675, 2.0, 35, 50, 190, 'Surabaya'], [-7.275, 112.790, 1.8, 25, 50, 160, 'Surabaya'],
  [-5.145, 119.415, 1.8, 35, 40, 150, 'Makassar'], [-5.155, 119.445, 1.6, 15, 40, 130, 'Makassar'], [-1.270, 116.835, 1.5, 15, 40, 110, 'Balikpapan'],
  [-0.495, 117.145, 1.3, 8, 35, 90, 'Samarinda'], [-3.325, 114.600, 1.3, 8, 35, 80, 'Banjarmasin'], [1.485, 124.835, 1.3, 12, 35, 100, 'Manado'],
  [
    5.980,
    116.075,
    1.5,
    25,
    40,
    140,
    'Kota Kinabalu'
  ], [7.070, 125.610, 1.6, 20, 40, 130, 'Davao'], [-7.975, 112.630, 1.2, 8, 30, 80, 'Malang'],
];

// crossings of the Johor Strait: [name, lat1, lon1, lat2, lon2, deck width m, deck height m at the middle,
// height at the ends, kind]. The Causeway is a low rock embankment, the Second Link a girder bridge.
export const BRIDGES = [
  ['Johor–Singapore Causeway', 1.4497, 103.7692, 1.4591, 103.7697, 32, 5, 5, 'causeway'],
  ['Malaysia–Singapore Second Link', 1.3489, 103.6362, 1.3656, 103.6331, 25, 26, 9, 'bridge'],
  // over the Tano Ponggol canal at Pangururan, the road to Samosir (deck heights above the sea; the lake lies at 901 m)
  ['Aek Tano Ponggol', 2.6105, 98.6915, 2.6100, 98.6950, 16, 917, 906, 'bridge'],
];

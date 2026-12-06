// =====================================
// JUVIRU CAFÉ - PHILIPPINE ADDRESS LIST (province > city / municipality > ZIP code)
// Used by the courier Settings form: pick the province, then the city or municipality, and the ZIP code is filled in.
// ZIP codes follow the PHLPost lists. A few big cities (Quezon City, Manila, Antipolo, ...) have more than one ZIP code:
// the one here is the main one, and the courier can change it in the form.
// To add another province, add one more line in the same shape. Nothing else has to change.
// =====================================
const PH_ADDRESS = {
  "Batangas": {
    "Agoncillo": "4211", "Alitagtag": "4205", "Balayan": "4213", "Balete": "4219", "Batangas City": "4200", "Bauan": "4201",
    "Calaca": "4212", "Calatagan": "4215", "Cuenca": "4222", "Ibaan": "4230", "Laurel": "4221", "Lemery": "4209", "Lian": "4216",
    "Lipa": "4217", "Lobo": "4229", "Mabini": "4202", "Malvar": "4233", "Mataasnakahoy": "4223", "Nasugbu": "4231",
    "Padre Garcia": "4224", "Rosario": "4225", "San Jose": "4227", "San Juan": "4226", "San Luis": "4210", "San Nicolas": "4207",
    "San Pascual": "4204", "Santa Teresita": "4206", "Santo Tomas": "4234", "Taal": "4208", "Talisay": "4220", "Tanauan": "4232",
    "Taysan": "4228", "Tingloy": "4203", "Tuy": "4214"
  },
  "Cavite": {
    "Alfonso": "4123", "Amadeo": "4119", "Bacoor": "4102", "Carmona": "4116", "Cavite City": "4100", "Dasmariñas": "4114",
    "General Emilio Aguinaldo": "4124", "General Mariano Alvarez": "4117", "General Trias": "4107", "Imus": "4103", "Indang": "4122",
    "Kawit": "4104", "Magallanes": "4113", "Maragondon": "4112", "Mendez": "4121", "Naic": "4110", "Noveleta": "4105",
    "Rosario": "4106", "Silang": "4118", "Tagaytay": "4120", "Tanza": "4108", "Ternate": "4111", "Trece Martires": "4109"
  },
  "Laguna": {
    "Alaminos": "4001", "Bay": "4033", "Biñan": "4024", "Cabuyao": "4025", "Calamba": "4027", "Calauan": "4012", "Cavinti": "4013",
    "Famy": "4021", "Kalayaan": "4015", "Liliw": "4004", "Los Baños": "4030", "Luisiana": "4032", "Lumban": "4014", "Mabitac": "4020",
    "Magdalena": "4007", "Majayjay": "4005", "Nagcarlan": "4002", "Paete": "4016", "Pagsanjan": "4008", "Pakil": "4017",
    "Pangil": "4018", "Pila": "4010", "Rizal": "4003", "San Pablo": "4000", "San Pedro": "4023", "Santa Cruz": "4009",
    "Santa Maria": "4022", "Santa Rosa": "4026", "Siniloan": "4019", "Victoria": "4011"
  },
  "Metro Manila": {
    "Caloocan": "1400", "Las Piñas": "1740", "Makati": "1200", "Malabon": "1470", "Mandaluyong": "1550", "Manila": "1000",
    "Marikina": "1800", "Muntinlupa": "1770", "Navotas": "1485", "Parañaque": "1700", "Pasay": "1300", "Pasig": "1600",
    "Pateros": "1620", "Quezon City": "1100", "San Juan": "1500", "Taguig": "1630", "Valenzuela": "1440"
  },
  "Rizal": {
    "Angono": "1930", "Antipolo": "1870", "Baras": "1970", "Binangonan": "1940", "Cainta": "1900", "Cardona": "1950",
    "Jala-Jala": "1990", "Morong": "1960", "Pililla": "1910", "Rodriguez": "1860", "San Mateo": "1850", "Tanay": "1980",
    "Taytay": "1920", "Teresa": "1880"
  }
};

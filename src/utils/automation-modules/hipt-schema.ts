import type * as XLSXTypes from 'xlsx';
// @ts-ignore Pre-minified SheetJS mini bundle avoids pulling legacy format writers & codepages
import * as XLSXMini from 'xlsx/dist/xlsx.mini.min.js';
const XLSX: typeof XLSXTypes = ((XLSXMini as any)?.default || XLSXMini) as typeof XLSXTypes;

export const HIPT_ARREAR_YEARS = [
  '2020-21',
  '2021-22',
  '2022-23',
  '2023-24',
  '2024-25',
  '2025-26',
] as const;

export type HiptArrearYear = (typeof HIPT_ARREAR_YEARS)[number];

export interface HiptArrearYearEntry {
  year: HiptArrearYear;
  demand: string;
  recovery: string;
}

export type HiptUnitStatus = 'pending' | 'filled' | 'saved' | 'submitted' | 'error' | 'skipped';

export interface HiptStaticDefaults {
  // Location & Highway
  division: string;
  district: string;
  tehsil: string;
  circle: string;
  highway: string;

  // Property & Highway Information defaults
  propertyType: string;
  totalLandAreaUnit: string;
  constructionType: string;

  // DC Rate Information
  dcRateTehsil: string;
  dcRateTown: string;
  dcRateCircle: string;
  dcRateMauza: string;
  dcRateSquareNo: string;
  dcRateKillaNo: string;
  dcRateKhasraNo: string;

  // Optional static Owner defaults (applied in Bulk or Single when enabled)
  ownerIsOrg: boolean;
  ownerType: string;
  ownerGender: string;

  // Optional static Occupier defaults
  portionPrefix: string;
  portionNo: string;
  coverAreaUnit: string;
  classification: string;
  buildingType: string;
  occupancyStatus: string;

  // Behavior & Timing
  singleManualPin: string;
  singleAutoRun: boolean;
  singleIncludeOwnerOccupier: boolean;
  clickAddOwner: boolean;
  clickAddOccupier: boolean;
  autoSaveInBulk: boolean;
  autonomousBulkMode: boolean;
  autoSaveArrears: boolean;
  autoSubmitAfterArrear: boolean;
  autoSaveEditArrears: boolean;
  editArrearPin: string;
  submitRemarks: string;
  autoCueNextOnNewForm: boolean;
  groupByPropertyNo: boolean;
  delayMs: number;
  waitTimeoutMs: number;
  settleMs: number;
  dropdownReadyDelayMs: number;
  gapMs: number;
  interUnitDelayMs: number;
}

export interface HiptFieldAuditItem {
  section: 'Location' | 'Property' | 'Owners' | 'Occupiers' | 'DC Rate';
  field: string;
  controlName?: string;
  expected: string;
  actual: string;
  matched: boolean;
  kind: 'dropdown' | 'input' | 'cnic' | 'number' | 'table';
}

export interface HiptUnitAuditReport {
  passed: boolean;
  totalChecked: number;
  passedCount: number;
  mismatches: HiptFieldAuditItem[];
  items: HiptFieldAuditItem[];
}

export interface HiptOwnerEntry {
  isOrganization?: boolean;
  name: string;
  fatherHusbandName?: string;
  cnic?: string; // CNIC (13 digits / dashed) or NTN when Organization
  ownerType?: string;
  email?: string;
  phone?: string;
  gender?: string;
  share?: string; // e.g. "1/8"
}

export interface HiptOccupierEntry {
  portionPrefix?: string;
  portionNo?: string;
  name: string;
  fatherHusbandName?: string;
  cnic?: string;
  coverAreaUnit?: string;
  coverArea?: string;
  classification?: string;
  buildingType?: string;
  knownFor?: string;
  constructionType?: string;
  occupancyStatus?: string;
  phone?: string;
}

export interface HiptPropertyUnit {
  // Location & Highway (fallback to static defaults if blank)
  division: string;
  district: string;
  tehsil: string;
  circle: string;
  serialNo: string;
  highway: string;

  // Property & Highway Information
  propertyNo: string;
  propertyType: string;
  totalLandAreaUnit: string;
  totalLandArea: string;
  propertyAddress: string;
  constructionType: string;

  // Owners & Occupiers
  owners: HiptOwnerEntry[];
  occupiers: HiptOccupierEntry[];

  // DC Rate Information
  dcRateTehsil: string;
  dcRateTown: string;
  dcRateCircle: string;
  dcRateMauza: string;
  dcRateSquareNo: string;
  dcRateKillaNo: string;
  dcRateKhasraNo: string;

  // Portal System PIN & 6-year Arrear History (2020-21..2025-26)
  systemPin?: string;
  arrears?: HiptArrearYearEntry[];
}

export interface HiptBulkUnitRecord {
  id: string;
  unitKey: string;
  rowNumbers: number[]; // 1-based Excel/CSV row numbers
  unit: HiptPropertyUnit;
  status: HiptUnitStatus;
  arrearStatus?: HiptUnitStatus;
  notes?: string;
  error?: string;
  arrearNotes?: string;
  arrearError?: string;
  updatedAt?: number;
  arrearUpdatedAt?: number;
}

export interface HiptScannedCatalog {
  scannedAt?: number;
  divisions?: string[];
  districts?: string[];
  tehsils?: string[];
  circles?: string[];
  highways?: string[];
  propertyTypes?: string[];
  totalLandAreaUnits?: string[];
  constructionTypes?: string[];
  ownerTypes?: string[];
  genders?: string[];
  portionPrefixes?: string[];
  portionIds?: string[];
  coverAreaUnits?: string[];
  classifications?: string[];
  buildingTypes?: string[];
  occupancyStatuses?: string[];
  dcRateTehsils?: string[];
  dcRateTowns?: string[];
  dcRateCircles?: string[];
  dcRateMauzas?: string[];
  dcRateSquares?: string[];
  dcRateKillas?: string[];
  dcRateKhasras?: string[];
}

export const DEFAULT_HIPT_STATIC_CONFIG: HiptStaticDefaults = {
  division: 'Multan',
  district: 'Vehari',
  tehsil: 'Vehari',
  circle: 'Khanewal Road',
  highway: 'Vehari To Khanewal - (Shan Petroleum Service To 220/Kv Grid Station Chak 22/Wb)',

  propertyType: 'Regular',
  totalLandAreaUnit: 'Sq.yds',
  constructionType: '',

  dcRateTehsil: 'Vehari',
  dcRateTown: 'Vehari',
  dcRateCircle: '3-R',
  dcRateMauza: 'Chak No.24/WB (24 Adda CVT Area) - On Road',
  dcRateSquareNo: '',
  dcRateKillaNo: '',
  dcRateKhasraNo: '',

  ownerIsOrg: false,
  ownerType: 'Regular',
  ownerGender: 'Male',

  portionPrefix: 'B',
  portionNo: '1',
  coverAreaUnit: 'Sq.ft',
  classification: 'Residential',
  buildingType: '',
  occupancyStatus: 'Self',

  singleManualPin: '',
  singleAutoRun: false,
  singleIncludeOwnerOccupier: false,
  clickAddOwner: true,
  clickAddOccupier: true,
  autoSaveInBulk: false,
  autonomousBulkMode: false,
  autoSaveArrears: false,
  autoSubmitAfterArrear: false,
  autoSaveEditArrears: false,
  editArrearPin: '',
  submitRemarks: 'Verified and submitted',
  autoCueNextOnNewForm: true,
  groupByPropertyNo: true,
  delayMs: 1000,
  waitTimeoutMs: 20000,
  settleMs: 500,
  dropdownReadyDelayMs: 350,
  gapMs: 350,
  interUnitDelayMs: 1500,
};

const PORTION_NUMBERS_1_TO_50 = Array.from({ length: 50 }, (_, idx) => String(idx + 1));

export const HIPT_DROPDOWN_CATALOG = {
  divisions: ['Multan'],
  districts: ['Vehari'],
  tehsils: ['Vehari'],
  circles: ['Khanewal Road'],
  highways: [
    'Vehari To Khanewal - (Shan Petroleum Service To 220/Kv Grid Station Chak 22/Wb)',
    'Vehari To Khanewal - (Shahid Filling Station To Madina Petroleum Service) Ada 24/Wb',
    'Vehari To Khanewal - Basti Karyal To Jindran House Ada Pippli',
  ],
  propertyTypes: [
    'Regular',
    'Trust',
    'Graveyard',
    'Industry',
    'Mosque/Religious',
    'Open Plot',
    'Parking Plaza',
    'Plaza',
    'Site',
    'Super Structure',
    'Agricultural Land',
  ],
  totalLandAreaUnits: ['Sq.ft', 'Sq.yds', 'Guz', 'Marla', 'Kanal', 'Acre'],
  constructionTypes: ['RCC', 'Non-RCC'],
  ownerTypes: [
    'Regular',
    'Widow',
    'Minor Orphan',
    'Retired Govt. Servant',
    'Disabled Person',
    'Non Muslim',
    'Government',
    'Divorcee',
  ],
  genders: ['Male', 'Female', 'Transgender', 'Unspecified'],
  portionPrefixes: ['B', 'GF', 'F'],
  portionIdsByPrefix: {
    B: PORTION_NUMBERS_1_TO_50,
    GF: ['GF'],
    F: PORTION_NUMBERS_1_TO_50,
  } as Record<string, string[]>,
  coverAreaUnits: ['Sq.ft'],
  classifications: ['Residential', 'Commercial'],
  buildingTypesByClassification: {
    Residential: [
      'House',
      'Demolished / Under Construction',
      'Rubber Work / Rubber Factory',
      'Hostel-Private',
      'Open Land',
      'Govt. Servant Quarter',
      'Open Space',
      'Farm House',
    ],
    Commercial: [
      'Shop',
      'Hospital',
      'Cinema',
      'Industry',
      'Office',
      'Godown',
      'School/College/University',
      'Marriage Hall',
      'Tin-Shed',
      'Sesonal factory',
      'Clubs-Private',
      'Cold Storage',
      'Petrol Pump',
      'Bus Stand / Wagon Stand-Private',
      'Cabin Shop',
      'Cattle Farm',
      'Cattle Shed',
      'CNG Station',
      'Container Stand',
      'Fish Farm',
      'Grid Station',
      'Gymnasium-Private',
      'Health Club-Private',
      'Iron / Steel Work',
      'Motor Vehicle Service Station',
      'Massage Center',
      'Physiotherapy Centers-Private',
      'Power Generation Plant',
      'Race Course',
      'Rehabilitation Center-Private',
      'Show Room',
      'Software House',
      'Sports Good',
      'Sports Work',
      'Surgical Instruments Manufacturing Unit',
      'Surgical Work',
      'Swimming Pool-Private',
      'Telecommunication Tower',
      'Telephone Exchange',
      'Trailer Stand',
      'Trucking Stand',
      'TV channels(Private)',
      'Weighing Bridge',
      'Recreation Park-Private',
      'Auditorum-Private',
      'Boarding House-Private',
      'Shed',
      'Workshops without Tin Shed',
      'Educational Institution',
      'Law Chamber',
      'Cotton-Ginning Factory',
      'Rice Husking Mill',
      'Oil Mill',
      'Ice Factory',
      'Industrial Unit',
      'Workshops with Tin Shed',
      'Community Centers-Private',
      'Factory',
      'Ice Cream Factory',
      'Ice Cream Parlour',
      'Hall',
      'Demolished / Under Construction',
      'Grave Yard',
      'No Previous Entry',
      'Alm House',
      'Bar Room',
      'Canal',
      'Cemetery',
      'Churche',
      'Dharamshala',
      'Govt. Dispensary',
      'Drinking Water',
      'Emergency Services',
      'Fire Brigade',
      'Fountain',
      'Fountain House',
      'Govt. Bus / Wagon Stand',
      'Govt. Clubs',
      'Govt. Race Course',
      'Govt. Recreation Park',
      'Govt. Rehabilitation Center-Federal',
      'Govt. Sports Stadium',
      'Govt. Auditorum',
      'Govt. Godowon',
      'Govt. Health Club',
      'Govt. Mall Khana',
      'Gurduwaras',
      'High Court / Civil Court',
      'Infirmary',
      'Jail',
      'Lock-up',
      'Mosque',
      'Orphanage',
      'Overhead Water Tank',
      'Police Station',
      'Post office',
      'Govt. Radio Station',
      'Railway Station',
      'Rain Water Drain',
      'Septic Tank',
      'Sewerage Disposal Station',
      'Shamshan Ghat',
      'Shrine',
      'SOS Village',
      'Swimming Pool-Govt',
      'Water Filtration Plant',
      'Water Work',
      'Well',
      '1122 Control Centers',
      '15 Control Center',
      'Govt. Hostel',
      'College',
      'Power Station',
      'Store / Warehouse',
      'Bank',
      'Canteen',
      'Darbar',
      'Clinic',
      'Garage',
      'Workshop',
      'Garage without Tin Shed',
      'Garage with Tin-Shed',
      'Gallery-Interfloor',
      'Leather Work',
      'Chair Lift',
      'ARRA Machine / Saw Machine',
      'Electricity Exchange',
      'District Court',
      'Drinking Water Fountain',
      'Dry Port',
      'Govt. Botanical Garden',
      'Govt. Hospital',
      'Govt. Library',
      'Govt. Mall Godowon',
      'Govt. Zoo',
      'Museum',
      'Public Play ground',
      'Camping Ground owned by Federal Govt.',
      'Library',
      'Govt. Physiotherpy Center',
      'Restaurant',
      'Chamber of Commerce',
      'Sale Point',
      'Property Dealer Business',
      'Public Park',
      'Private Guest House',
      'Plant Nursery',
      'Poultry Farm',
      'Wood Works ( Furniture Manufacturing )',
      'Commercial Establishment',
      'Clinical/Diagnostic Lab',
      'Hosiery works',
      'Site',
      'Brick kiln',
      'Madrasa',
      'Seminary',
      'Temple',
      'Imam bargah',
      'Tube well',
      'Public bathroom',
      'Parking plaza',
      'Airport/Runway Strip',
      'Dry port',
      'Hotel',
      'Paid Parking',
      'Free Parking',
      'Industrial Hall',
      'Industrial Godown',
      'Bakery',
      'Beauty Parlor/Saloon',
      'Lodging Units',
    ],
  } as Record<string, string[]>,
  occupancyStatuses: ['Self', 'Rented'],
  dcRateTehsils: ['Burewala', 'Mailsi', 'Vehari'],
  dcRateTowns: [
    '3/R',
    '73/WB',
    '7-R',
    'Ahmad Pur',
    'Alam Pur',
    'Ali Wah',
    'Arain Wahin',
    'Bahadar Baloch',
    'Baloch',
    'Bhidda',
    'Burewala',
    'Chak Kot Qazi',
    'Chak No. 1/M',
    'Chak No. 106/WB',
    'Chak No. 114/WB',
    'Chak No.70/KB',
    'Chet Wahain',
    'Dahmki',
    'Dhalo',
    'Dhamaki',
    'Fadda',
    'Fateh Pur',
    'Fida',
    'Gaggoo',
    'Ghanwein',
    'Ghara More',
    'Ghous Pur Sani',
    'Ghulam Sindhi',
    'Halim Khichi',
    'Hussain Shah',
    'Jalal Qoyyam',
    'Jalla Jeem',
    'Joiya',
    'Kakari Klan',
    'Kambar',
    'Karam Pur',
    'Khan Pur',
    'Kharal Khakhani',
    'Kikari Kalan',
    'Kot Malik',
    'Lakkhan',
    'Lal Saggu',
    'Ludden',
    'Machhiwal',
    'Machiwal',
    'Mailsi',
    'Malik Wahin',
    'Mehfoz Abad',
    'Mitroo',
    'Muhammad Shah',
    'Murad Abad',
    'Naimat Ali',
    'Sandhal',
    'Sargana',
    'Saro Sani',
    'Shaman',
    'Shatab Garh',
    'Sheikh Fazal',
    'Tibba Sultan Pur',
    'Town',
    'Umer Pur',
    'Vehari',
    'Vehari-II',
    'Wairsi Wahin',
    'Zareen',
    'Zor Kot',
  ],
  dcRateCircles: [
    '10-L',
    '3-R',
    'Circle 10-L',
    'Kusmsar',
    'Kusumsar',
    'Ludden',
    'Vehari I',
    'Vehari-I',
    'Vehari-II',
  ],
  dcRateMauzas: [
    'Chak No.188/EB (Adda Mian Pakhi CVT Area) - Link Road',
    'Chak No.188/EB (Adda Mian Pakhi CVT Area) - On Road',
    'Chak No.188/EB (Adda Mian Pakhi CVT Area) For all Khasra Numbers - Off Road',
    'Chak No.24/WB (24 Adda CVT Area) - On Road',
    'Chak No.24/WB (24 Adda CVT Area) For all Khasra Numbers - Off Road',
    'Chak No.32/WB (Khanewal Road CVT Area) - On Road',
    'Chak No.32/WB (Khanewal Road CVT Area) for all Khasra Numbers - Off Road',
    'Chak No.34/WB (Pipli Adda CVT Area Poshia Cotton Factery) - On Road',
    'Chak No.34/WB (Pipli Adda CVT Area Scotland Factary) - On Road',
    'Chak No.34/WB (Pipli Adda CVT Area) - Link Road',
    'Chak No.34/WB (Pipli Adda CVT Area) - Off Road',
    'Chak No.34/WB (Pipli Adda CVT Area) - On Road',
  ],
  dcRateSquares: ['16', '45', '64', '78'],
  dcRateKillas: ['14;16;18;24-25'],
};

export interface HiptTemplateColumnDef {
  key: string;
  header: string;
  aliases: string[];
  sample1: string;
  sample2: string;
}

export const HIPT_TEMPLATE_COLUMNS: HiptTemplateColumnDef[] = [
  { key: 'unitKey', header: 'PIN', aliases: ['pin', 'manualpin', 'dbpin', 'sourcepin', 'propertyid', 'unitid', 'unitkey', 'id'], sample1: 'V-8-1', sample2: 'V-8-2' },
  { key: 'status', header: 'Feed Status', aliases: ['feedstatus', 'status', 'hiptstatus', 'syncstatus'], sample1: 'Pending', sample2: 'Pending' },
  { key: 'arrearStatus', header: 'Arrear & Submit Status', aliases: ['arrearsubmitstatus', 'arrearandsubmitstatus', 'arrearstatus', 'submissionstatus', 'submitstatus'], sample1: 'Pending', sample2: 'Pending' },
  { key: 'serialNo', header: 'Serial No', aliases: ['serial', 'serialno', 'srno', 'sr'], sample1: '101', sample2: '102' },
  { key: 'propertyNo', header: 'Property No', aliases: ['propertyno', 'propertynumber', 'propno', 'unitno'], sample1: '201', sample2: '202' },
  { key: 'propertyType', header: 'Property Type', aliases: ['propertytype', 'proptype'], sample1: 'Regular', sample2: 'Plaza' },
  { key: 'totalLandAreaUnit', header: 'Land Area Unit', aliases: ['landareaunit', 'totallandareaunit', 'areaunit'], sample1: 'Sq.yds', sample2: 'Marla' },
  { key: 'totalLandArea', header: 'Total Land Area', aliases: ['totallandarea', 'landarea'], sample1: '120', sample2: '5' },
  { key: 'propertyAddress', header: 'Property Address', aliases: ['propertyaddress', 'address'], sample1: 'Adda 24/WB Khanewal Road', sample2: 'Main Bazar Chak 24/WB' },
  { key: 'constructionType', header: 'Construction Type', aliases: ['constructiontype', 'construction'], sample1: 'RCC', sample2: 'Non-RCC' },

  { key: 'ownerIsOrg', header: 'Organization', aliases: ['organization', 'isorg', 'ownerisorg', 'org'], sample1: 'No', sample2: 'No' },
  { key: 'ownerName', header: 'Owner Name', aliases: ['ownername', 'nameofowner', 'organizationname'], sample1: 'Muhammad Ali', sample2: 'Ahmed Raza | Bilal Hassan' },
  { key: 'ownerFather', header: 'Owner Father/Husband', aliases: ['ownerfather', 'ownerfatherhusband', 'ownerfathername'], sample1: 'Ghulam Muhammad', sample2: 'Muhammad Ashraf | Noor Din' },
  { key: 'ownerCnic', header: 'Owner CNIC/NTN', aliases: ['ownercnic', 'ownercnicntn', 'ownerntn', 'ntnnumber'], sample1: '3660312345671', sample2: '3660311111111 | 3660322222222' },
  { key: 'ownerType', header: 'Owner Type', aliases: ['ownertype'], sample1: 'Regular', sample2: 'Regular' },
  { key: 'ownerEmail', header: 'Owner Email', aliases: ['owneremail', 'email'], sample1: '', sample2: '' },
  { key: 'ownerPhone', header: 'Owner Phone', aliases: ['ownerphone', 'ownercell', 'ownercellno'], sample1: '03001234567', sample2: '03017654321 | 03029998887' },
  { key: 'ownerGender', header: 'Owner Gender', aliases: ['ownergender', 'gender'], sample1: 'Male', sample2: 'Male' },
  { key: 'ownerShare', header: 'Owner Share', aliases: ['ownershare', 'share', 'shareholder'], sample1: '1/1', sample2: '1/2 | 1/2' },

  { key: 'portionPrefix', header: 'Portion Prefix', aliases: ['portionprefix'], sample1: 'GF', sample2: 'GF | F' },
  { key: 'portionNo', header: 'Portion No', aliases: ['portionno', 'portionnumber', 'portionid', 'portion'], sample1: 'GF', sample2: 'GF | 1' },
  { key: 'occupierName', header: 'Occupier Name', aliases: ['occupiername'], sample1: 'Muhammad Ali', sample2: 'Usman Traders | Zafar Medical' },
  { key: 'occupierFather', header: 'Occupier Father/Husband', aliases: ['occupierfather', 'occupierfatherhusband', 'occupierfathername'], sample1: 'Ghulam Muhammad', sample2: 'Tariq Mahmood | Karim Bakhsh' },
  { key: 'occupierCnic', header: 'Occupier CNIC', aliases: ['occupiercnic'], sample1: '3660312345671', sample2: '3660333333333 | 3660344444444' },
  { key: 'coverAreaUnit', header: 'Cover Area Unit', aliases: ['coverareaunit'], sample1: 'Sq.ft', sample2: 'Sq.ft' },
  { key: 'coverArea', header: 'Cover Area', aliases: ['coverarea', 'coveredarea', 'coveredareainsqft'], sample1: '450', sample2: '600 | 500' },
  { key: 'classification', header: 'Classification', aliases: ['classification', 'classificationofproperty'], sample1: 'Commercial', sample2: 'Commercial | Residential' },
  { key: 'buildingType', header: 'Type Of Building', aliases: ['typeofbuilding', 'buildingtype'], sample1: 'Shop', sample2: 'Shop | House' },
  { key: 'knownFor', header: 'Known For', aliases: ['knownfor'], sample1: 'Ali General Store', sample2: 'Usman Hardware | Residence' },
  { key: 'occupancyStatus', header: 'Occupancy Status', aliases: ['occupancystatus', 'selfrented'], sample1: 'Self', sample2: 'Rented | Rented' },
  { key: 'occupierPhone', header: 'Occupier Phone', aliases: ['occupierphone', 'occupiercell', 'occupiercellno'], sample1: '03001234567', sample2: '03035554441 | 03048887772' },

  { key: 'division', header: 'Division', aliases: ['division'], sample1: '', sample2: '' },
  { key: 'district', header: 'District', aliases: ['district'], sample1: '', sample2: '' },
  { key: 'tehsil', header: 'Tehsil', aliases: ['tehsil'], sample1: '', sample2: '' },
  { key: 'circle', header: 'Circle', aliases: ['circle'], sample1: '', sample2: '' },
  { key: 'highway', header: 'Highway', aliases: ['highway', 'highwaylandmark', 'highwaymotorwaynameandlandmark'], sample1: '', sample2: '' },
  { key: 'dcRateTehsil', header: 'DC Tehsil', aliases: ['dctehsil', 'dcratesehsil', 'dcratetehsil'], sample1: '', sample2: '' },
  { key: 'dcRateTown', header: 'DC Town', aliases: ['dctown', 'dcratetown', 'town'], sample1: '', sample2: '' },
  { key: 'dcRateCircle', header: 'DC Revenue Circle', aliases: ['dcrevenuecircle', 'dcratecircle', 'revenuecircle'], sample1: '', sample2: '' },
  { key: 'dcRateMauza', header: 'DC Mauza', aliases: ['dcmauza', 'dcratemauza', 'mauza', 'propertyarealocationmauza'], sample1: '', sample2: '' },
  { key: 'dcRateSquareNo', header: 'Square No', aliases: ['squareno', 'square', 'dcratesquareno'], sample1: '64', sample2: '64' },
  { key: 'dcRateKillaNo', header: 'Killa No', aliases: ['killano', 'killa', 'qila', 'dcratekillano'], sample1: '14;16;18;24-25', sample2: '' },
  { key: 'dcRateKhasraNo', header: 'Khasra No', aliases: ['khasrano', 'khasra', 'dcratekhasrano'], sample1: '', sample2: '' },
  { key: 'systemPin', header: 'HIPT System PIN', aliases: ['hiptsystempin', 'systempin', 'systemgeneratedpin', 'portalpin', 'propertypin'], sample1: '', sample2: '' },
  ...HIPT_ARREAR_YEARS.flatMap((fy) => {
    const slug = fy.replace('-', '_');
    const digits = fy.replace(/\D/g, '');
    return [
      {
        key: `demand_${slug}`,
        header: `Net Payable Tax ${fy}`,
        aliases: [`netpayabletax${digits}`, `demand${digits}`, `tax${digits}`],
        sample1: '0',
        sample2: '0',
      },
      {
        key: `paid_${slug}`,
        header: `Amount Paid ${fy}`,
        aliases: [`amountpaid${digits}`, `recovery${digits}`, `paid${digits}`],
        sample1: '0',
        sample2: '0',
      },
    ];
  }),
];

export function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function normalizeCompareText(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeCollapsedText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function isValidPortalSystemPin(pin: string | undefined, manualUnitKey?: string): boolean {
  const cleaned = String(pin ?? '').trim();
  if (!cleaned) return false;
  if (/^V-\d+-\d+$/i.test(cleaned)) return false;
  const manual = String(manualUnitKey ?? '').trim();
  if (manual && normalizeCompareText(cleaned) === normalizeCompareText(manual)) return false;
  return true;
}

export function normalizeUnitKey(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function parseUnitStatus(raw: string): HiptUnitStatus {
  const s = normalizeCompareText(raw);
  if (!s || s === 'pending' || s === 'todo' || s === 'new') return 'pending';
  if (s === 'done' || s === 'saved' || s === 'completed' || s === 'fed') return 'saved';
  if (s === 'submitted') return 'submitted';
  if (s === 'filled') return 'filled';
  if (s === 'error' || s === 'failed') return 'error';
  return 'skipped';
}

export function formatStatusForSheet(status: HiptUnitStatus): string {
  if (status === 'submitted') return 'Submitted';
  if (status === 'saved') return 'Done';
  if (status === 'filled') return 'Filled';
  if (status === 'error') return 'Error';
  if (status === 'skipped') return 'Skipped';
  return 'Pending';
}

export function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return String(val);
  }
  return String(val).trim();
}

export function parseBooleanFlag(raw: unknown): boolean {
  const s = normalizeCompareText(cellToString(raw));
  return s === 'yes' || s === 'true' || s === '1' || s === 'y' || s === 'org' || s === 'organization';
}

export function normalizeArrearAmount(raw: unknown): string {
  const cleaned = cellToString(raw).replace(/,/g, '').replace(/\s+/g, '');
  if (!cleaned) return '0';
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return '0';
  return String(n);
}

export function buildEmptyArrears(): HiptArrearYearEntry[] {
  return HIPT_ARREAR_YEARS.map((year) => ({ year, demand: '0', recovery: '0' }));
}

export function parseShareFraction(raw: string): [string, string] {
  const m = /^\s*(\d{1,4})\s*\/\s*(\d{1,4})\s*$/.exec(String(raw || ''));
  return m ? [m[1], m[2]] : ['', ''];
}

export function normalizeCnicDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * HIPT rejects 0 / <= 0 values for Occupier Cover Area and Total Land Area (`Validators.min(1)`).
 * Any numeric value <= 0 is coerced to "1" while blank strings remain empty.
 */
export function normalizePositiveAreaValue(raw: string): { value: string; coercedFromZero: boolean } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { value: '', coercedFromZero: false };
  const cleaned = trimmed.replace(/,/g, '').replace(/\s+/g, '');
  const numeric = Number(cleaned);
  if (Number.isFinite(numeric)) {
    return numeric <= 0
      ? { value: '1', coercedFromZero: true }
      : { value: String(numeric), coercedFromZero: false };
  }
  return { value: cleaned, coercedFromZero: false };
}

export function normalizeOwnerType(raw: string, fallback = 'Regular'): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return fallback;
  if (/under\s*construction|demolished/i.test(trimmed)) return 'Regular';
  return trimmed;
}

export function formatCnicDashed(raw: string): string {
  const d = normalizeCnicDigits(raw);
  if (d.length !== 13) return String(raw || '').trim();
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

/**
 * Splits multi-entry cell values ONLY on `|`.
 * Never splits on `;` or `,` because HIPT Killa values contain semicolons (e.g. "14;16;18;24-25")
 * and Mauza/Highway labels contain commas.
 */
export function splitPipeValues(raw: string): string[] {
  const str = String(raw || '').trim();
  if (!str) return [];
  if (!str.includes('|')) return [str];
  return str.split('|').map((part) => part.trim());
}

export function parseWorkbookToTable(
  buffer: ArrayBuffer | Uint8Array,
  preferredSheetName?: string
): { sheetNames: string[]; activeSheet: string; rows: unknown[][] } {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const workbook = XLSX.read(data, { type: 'array', raw: true });
  const sheetNames = Array.isArray(workbook.SheetNames) ? workbook.SheetNames : [];
  if (sheetNames.length === 0) {
    return { sheetNames: [], activeSheet: '', rows: [] };
  }
  const activeSheet =
    preferredSheetName && sheetNames.includes(preferredSheetName)
      ? preferredSheetName
      : sheetNames[0];
  const sheet = workbook.Sheets[activeSheet];
  const rows = (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][]) || [];
  return { sheetNames, activeSheet, rows };
}

function resolveColumnMap(headerRow: unknown[]): Record<string, number> {
  const aliasLookup = new Map<string, string>();
  for (const col of HIPT_TEMPLATE_COLUMNS) {
    aliasLookup.set(normalizeHeaderKey(col.header), col.key);
    aliasLookup.set(normalizeHeaderKey(col.key), col.key);
    for (const alias of col.aliases) {
      aliasLookup.set(normalizeHeaderKey(alias), col.key);
    }
  }

  // Secondary disambiguation for short generic headers
  aliasLookup.set('name', 'occupierName');
  aliasLookup.set('fathername', 'ownerFather');
  aliasLookup.set('fatherhusbandname', 'ownerFather');
  aliasLookup.set('cnic', 'ownerCnic');
  aliasLookup.set('cnicnumber', 'ownerCnic');
  aliasLookup.set('phoneno', 'ownerPhone');
  aliasLookup.set('phone', 'ownerPhone');

  const map: Record<string, number> = {};
  headerRow.forEach((cell, index) => {
    const norm = normalizeHeaderKey(cellToString(cell));
    if (!norm) return;
    const matchedKey = aliasLookup.get(norm);
    if (matchedKey && map[matchedKey] === undefined) {
      map[matchedKey] = index;
    }
  });
  return map;
}

function getFieldCell(row: unknown[], colMap: Record<string, number>, key: string): string {
  const idx = colMap[key];
  if (idx === undefined) return '';
  return cellToString(row[idx]);
}

function pickPart(parts: string[], index: number, fallback: string): string {
  if (parts.length === 0) return fallback;
  if (index < parts.length) {
    return parts[index] !== '' ? parts[index] : fallback;
  }
  if (parts.length === 1) {
    return parts[0] !== '' ? parts[0] : fallback;
  }
  return fallback;
}

function buildOwnersFromRow(
  row: unknown[],
  colMap: Record<string, number>,
  defaults: HiptStaticDefaults
): HiptOwnerEntry[] {
  const names = splitPipeValues(getFieldCell(row, colMap, 'ownerName'));
  const fathers = splitPipeValues(getFieldCell(row, colMap, 'ownerFather'));
  const cnics = splitPipeValues(getFieldCell(row, colMap, 'ownerCnic'));
  const types = splitPipeValues(getFieldCell(row, colMap, 'ownerType'));
  const emails = splitPipeValues(getFieldCell(row, colMap, 'ownerEmail'));
  const phones = splitPipeValues(getFieldCell(row, colMap, 'ownerPhone'));
  const genders = splitPipeValues(getFieldCell(row, colMap, 'ownerGender'));
  const shares = splitPipeValues(getFieldCell(row, colMap, 'ownerShare'));
  const orgFlags = splitPipeValues(getFieldCell(row, colMap, 'ownerIsOrg'));

  const count = Math.max(names.length, cnics.length);
  if (count === 0) return [];

  const entries: HiptOwnerEntry[] = [];
  for (let i = 0; i < count; i++) {
    const name = pickPart(names, i, '');
    const cnic = pickPart(cnics, i, '');
    if (!name && !cnic) continue;

    const orgRaw = pickPart(orgFlags, i, '');
    const isOrganization = orgRaw ? parseBooleanFlag(orgRaw) : Boolean(defaults.ownerIsOrg);

    entries.push({
      isOrganization,
      name,
      fatherHusbandName: pickPart(fathers, i, ''),
      cnic,
      ownerType: normalizeOwnerType(pickPart(types, i, defaults.ownerType), defaults.ownerType || 'Regular'),
      email: pickPart(emails, i, ''),
      phone: pickPart(phones, i, ''),
      gender: pickPart(genders, i, defaults.ownerGender),
      share: pickPart(shares, i, ''),
    });
  }
  return entries;
}

function buildOccupiersFromRow(
  row: unknown[],
  colMap: Record<string, number>,
  defaults: HiptStaticDefaults
): HiptOccupierEntry[] {
  const names = splitPipeValues(getFieldCell(row, colMap, 'occupierName'));
  const fathers = splitPipeValues(getFieldCell(row, colMap, 'occupierFather'));
  const cnics = splitPipeValues(getFieldCell(row, colMap, 'occupierCnic'));
  const prefixes = splitPipeValues(getFieldCell(row, colMap, 'portionPrefix'));
  const portionNos = splitPipeValues(getFieldCell(row, colMap, 'portionNo'));
  const areaUnits = splitPipeValues(getFieldCell(row, colMap, 'coverAreaUnit'));
  const coverAreas = splitPipeValues(getFieldCell(row, colMap, 'coverArea'));
  const classes = splitPipeValues(getFieldCell(row, colMap, 'classification'));
  const buildingTypes = splitPipeValues(getFieldCell(row, colMap, 'buildingType'));
  const knownFors = splitPipeValues(getFieldCell(row, colMap, 'knownFor'));
  const constructionTypes = splitPipeValues(getFieldCell(row, colMap, 'constructionType'));
  const statuses = splitPipeValues(getFieldCell(row, colMap, 'occupancyStatus'));
  const phones = splitPipeValues(getFieldCell(row, colMap, 'occupierPhone'));

  const count = Math.max(names.length, cnics.length, coverAreas.length, knownFors.length);
  if (count === 0) return [];

  const entries: HiptOccupierEntry[] = [];
  for (let i = 0; i < count; i++) {
    const name = pickPart(names, i, '');
    const cnic = pickPart(cnics, i, '');
    const coverArea = normalizePositiveAreaValue(pickPart(coverAreas, i, '')).value;
    const knownFor = pickPart(knownFors, i, '');
    if (!name && !cnic && !coverArea && !knownFor) continue;

    entries.push({
      portionPrefix: pickPart(prefixes, i, defaults.portionPrefix),
      portionNo: pickPart(portionNos, i, defaults.portionNo),
      name,
      fatherHusbandName: pickPart(fathers, i, ''),
      cnic,
      coverAreaUnit: pickPart(areaUnits, i, defaults.coverAreaUnit),
      coverArea,
      classification: pickPart(classes, i, defaults.classification),
      buildingType: pickPart(buildingTypes, i, defaults.buildingType),
      knownFor,
      constructionType: pickPart(constructionTypes, i, defaults.constructionType || ''),
      occupancyStatus: pickPart(statuses, i, defaults.occupancyStatus),
      phone: pickPart(phones, i, ''),
    });
  }
  return entries;
}

function ownerSignature(o: HiptOwnerEntry): string {
  return [
    o.isOrganization ? '1' : '0',
    normalizeCompareText(o.name),
    normalizeCnicDigits(o.cnic || ''),
    normalizeCompareText(o.share || ''),
  ].join('|');
}

function occupierSignature(o: HiptOccupierEntry): string {
  return [
    normalizeCompareText(o.portionPrefix || ''),
    normalizeCompareText(o.portionNo || ''),
    normalizeCompareText(o.name),
    normalizeCnicDigits(o.cnic || ''),
    normalizeCompareText(o.coverArea || ''),
    normalizeCompareText(o.knownFor || ''),
    normalizeCompareText(o.constructionType || ''),
  ].join('|');
}

function mergeUniqueOwners(target: HiptOwnerEntry[], incoming: HiptOwnerEntry[]): void {
  const seen = new Set(target.map(ownerSignature));
  for (const item of incoming) {
    const sig = ownerSignature(item);
    if (!seen.has(sig)) {
      seen.add(sig);
      target.push(item);
    }
  }
}

function mergeUniqueOccupiers(target: HiptOccupierEntry[], incoming: HiptOccupierEntry[]): void {
  const seen = new Set(target.map(occupierSignature));
  for (const item of incoming) {
    const sig = occupierSignature(item);
    if (!seen.has(sig)) {
      seen.add(sig);
      target.push(item);
    }
  }
}

export function parseRowsToHiptUnits(
  table: unknown[][],
  defaults: HiptStaticDefaults = DEFAULT_HIPT_STATIC_CONFIG,
  options?: { groupByPropertyNo?: boolean }
): HiptBulkUnitRecord[] {
  if (!Array.isArray(table) || table.length < 2) return [];
  const colMap = resolveColumnMap(table[0] || []);
  const groupByPropertyNo = options?.groupByPropertyNo ?? defaults.groupByPropertyNo;

  const records: HiptBulkUnitRecord[] = [];
  let seq = 1;
  let prevHasExplicitKey = false;

  for (let r = 1; r < table.length; r++) {
    const row = table[r];
    if (!Array.isArray(row)) continue;
    const hasAnyValue = row.some((c) => cellToString(c) !== '');
    if (!hasAnyValue) continue;

    const rawUnitKey = getFieldCell(row, colMap, 'unitKey');
    const rawStatus = getFieldCell(row, colMap, 'status');
    const parsedStatus = parseUnitStatus(rawStatus);
    const rawArrearStatus = getFieldCell(row, colMap, 'arrearStatus');
    const parsedArrearStatus = parseUnitStatus(rawArrearStatus);
    const systemPin = getFieldCell(row, colMap, 'systemPin');
    const arrears: HiptArrearYearEntry[] = HIPT_ARREAR_YEARS.map((year) => {
      const slug = year.replace('-', '_');
      return {
        year,
        demand: normalizeArrearAmount(getFieldCell(row, colMap, `demand_${slug}`)),
        recovery: normalizeArrearAmount(getFieldCell(row, colMap, `paid_${slug}`)),
      };
    });

    const serialNo = getFieldCell(row, colMap, 'serialNo');
    const propertyNo = getFieldCell(row, colMap, 'propertyNo');
    const highwayVal = getFieldCell(row, colMap, 'highway') || defaults.highway;
    const unitKey = rawUnitKey || (propertyNo ? `${highwayVal}::${propertyNo}` : `row_${r + 1}`);
    const hasExplicitKey = rawUnitKey !== '';

    const owners = buildOwnersFromRow(row, colMap, defaults);
    const occupiers = buildOccupiersFromRow(row, colMap, defaults);

    const prev = records.length > 0 ? records[records.length - 1] : null;
    const bothHaveExplicitKeys = hasExplicitKey && prevHasExplicitKey && prev !== null;
    const keysMatch =
      !bothHaveExplicitKeys ||
      normalizeUnitKey(rawUnitKey) === normalizeUnitKey(prev.unitKey);

    const isSamePropertyGroup =
      groupByPropertyNo &&
      prev !== null &&
      keysMatch &&
      ((bothHaveExplicitKeys && normalizeUnitKey(rawUnitKey) === normalizeUnitKey(prev.unitKey)) ||
        (propertyNo !== '' &&
          prev.unit.propertyNo !== '' &&
          normalizeCompareText(propertyNo) === normalizeCompareText(prev.unit.propertyNo)) ||
        (propertyNo === '' && serialNo === '' && (owners.length > 0 || occupiers.length > 0)));

    if (isSamePropertyGroup && prev) {
      prev.rowNumbers.push(r + 1);
      mergeUniqueOwners(prev.unit.owners, owners);
      mergeUniqueOccupiers(prev.unit.occupiers, occupiers);
      if (parsedStatus === 'saved') {
        prev.status = 'saved';
      }
      if (parsedArrearStatus === 'submitted') {
        prev.arrearStatus = 'submitted';
      } else if (parsedArrearStatus === 'saved' && prev.arrearStatus !== 'submitted') {
        prev.arrearStatus = 'saved';
      }
      if (systemPin && !prev.unit.systemPin) {
        prev.unit.systemPin = systemPin;
      }
      continue;
    }

    const rowMauza = getFieldCell(row, colMap, 'dcRateMauza');
    const sameMauzaAsDefault =
      !rowMauza || normalizeCompareText(rowMauza) === normalizeCompareText(defaults.dcRateMauza);
    const hasSquareCol = colMap.dcRateSquareNo !== undefined;
    const hasKillaCol = colMap.dcRateKillaNo !== undefined;
    const hasKhasraCol = colMap.dcRateKhasraNo !== undefined;

    const unit: HiptPropertyUnit = {
      division: getFieldCell(row, colMap, 'division') || defaults.division,
      district: getFieldCell(row, colMap, 'district') || defaults.district,
      tehsil: getFieldCell(row, colMap, 'tehsil') || defaults.tehsil,
      circle: getFieldCell(row, colMap, 'circle') || defaults.circle,
      serialNo,
      highway: highwayVal,

      propertyNo,
      propertyType: getFieldCell(row, colMap, 'propertyType') || defaults.propertyType,
      totalLandAreaUnit: getFieldCell(row, colMap, 'totalLandAreaUnit') || defaults.totalLandAreaUnit,
      totalLandArea: normalizePositiveAreaValue(getFieldCell(row, colMap, 'totalLandArea')).value,
      propertyAddress: getFieldCell(row, colMap, 'propertyAddress'),
      constructionType: getFieldCell(row, colMap, 'constructionType') || defaults.constructionType,

      owners,
      occupiers,

      dcRateTehsil: getFieldCell(row, colMap, 'dcRateTehsil') || defaults.dcRateTehsil,
      dcRateTown: getFieldCell(row, colMap, 'dcRateTown') || defaults.dcRateTown,
      dcRateCircle: getFieldCell(row, colMap, 'dcRateCircle') || defaults.dcRateCircle,
      dcRateMauza: rowMauza || defaults.dcRateMauza,
      dcRateSquareNo: hasSquareCol
        ? getFieldCell(row, colMap, 'dcRateSquareNo')
        : sameMauzaAsDefault
          ? defaults.dcRateSquareNo
          : '',
      dcRateKillaNo: hasKillaCol
        ? getFieldCell(row, colMap, 'dcRateKillaNo')
        : sameMauzaAsDefault
          ? defaults.dcRateKillaNo
          : '',
      dcRateKhasraNo: hasKhasraCol
        ? getFieldCell(row, colMap, 'dcRateKhasraNo')
        : sameMauzaAsDefault
          ? defaults.dcRateKhasraNo
          : '',

      systemPin: systemPin || undefined,
      arrears,
    };

    records.push({
      id: `unit_${seq++}_row_${r + 1}`,
      unitKey,
      rowNumbers: [r + 1],
      unit,
      status: parsedStatus,
      arrearStatus: parsedArrearStatus,
    });
    prevHasExplicitKey = hasExplicitKey;
  }

  return records;
}

export function buildHiptTemplateWorkbook(
  defaults: Partial<HiptStaticDefaults> = {},
  scannedCatalog: Partial<HiptScannedCatalog> = {}
): XLSXTypes.WorkBook {
  const merged = { ...DEFAULT_HIPT_STATIC_CONFIG, ...defaults };
  const headers = HIPT_TEMPLATE_COLUMNS.map((c) => c.header);

  const sample1 = HIPT_TEMPLATE_COLUMNS.map((c) => {
    if (c.key === 'division') return merged.division;
    if (c.key === 'district') return merged.district;
    if (c.key === 'tehsil') return merged.tehsil;
    if (c.key === 'circle') return merged.circle;
    if (c.key === 'highway') return merged.highway;
    if (c.key === 'dcRateTehsil') return merged.dcRateTehsil;
    if (c.key === 'dcRateTown') return merged.dcRateTown;
    if (c.key === 'dcRateCircle') return merged.dcRateCircle;
    if (c.key === 'dcRateMauza') return merged.dcRateMauza;
    if (c.key === 'dcRateSquareNo') return merged.dcRateSquareNo || c.sample1;
    if (c.key === 'dcRateKillaNo') return merged.dcRateKillaNo || c.sample1;
    return c.sample1;
  });
  const sample2 = HIPT_TEMPLATE_COLUMNS.map((c) => c.sample2);

  const wb = XLSX.utils.book_new();
  const unitsSheet = XLSX.utils.aoa_to_sheet([headers, sample1, sample2]);
  XLSX.utils.book_append_sheet(wb, unitsSheet, 'Units');

  // Sheet 2: Verified & scanned dropdown values side-by-side
  const lists: Array<[string, string[]]> = [
    ['Division', scannedCatalog.divisions?.length ? scannedCatalog.divisions : HIPT_DROPDOWN_CATALOG.divisions],
    ['District', scannedCatalog.districts?.length ? scannedCatalog.districts : HIPT_DROPDOWN_CATALOG.districts],
    ['Tehsil', scannedCatalog.tehsils?.length ? scannedCatalog.tehsils : HIPT_DROPDOWN_CATALOG.tehsils],
    ['Circle', scannedCatalog.circles?.length ? scannedCatalog.circles : HIPT_DROPDOWN_CATALOG.circles],
    ['Highway', scannedCatalog.highways?.length ? scannedCatalog.highways : HIPT_DROPDOWN_CATALOG.highways],
    ['Property Type', scannedCatalog.propertyTypes?.length ? scannedCatalog.propertyTypes : HIPT_DROPDOWN_CATALOG.propertyTypes],
    ['Land Area Unit', scannedCatalog.totalLandAreaUnits?.length ? scannedCatalog.totalLandAreaUnits : HIPT_DROPDOWN_CATALOG.totalLandAreaUnits],
    ['Construction Type', scannedCatalog.constructionTypes?.length ? scannedCatalog.constructionTypes : HIPT_DROPDOWN_CATALOG.constructionTypes],
    ['Owner Type', scannedCatalog.ownerTypes?.length ? scannedCatalog.ownerTypes : HIPT_DROPDOWN_CATALOG.ownerTypes],
    ['Gender', scannedCatalog.genders?.length ? scannedCatalog.genders : HIPT_DROPDOWN_CATALOG.genders],
    ['Portion Prefix', scannedCatalog.portionPrefixes?.length ? scannedCatalog.portionPrefixes : HIPT_DROPDOWN_CATALOG.portionPrefixes],
    ['Portion No (B/F)', HIPT_DROPDOWN_CATALOG.portionIdsByPrefix.B],
    ['Classification', scannedCatalog.classifications?.length ? scannedCatalog.classifications : HIPT_DROPDOWN_CATALOG.classifications],
    ['Building Type (Residential)', HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Residential],
    ['Building Type (Commercial)', scannedCatalog.buildingTypes?.length ? scannedCatalog.buildingTypes : HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Commercial],
    ['Occupancy Status', scannedCatalog.occupancyStatuses?.length ? scannedCatalog.occupancyStatuses : HIPT_DROPDOWN_CATALOG.occupancyStatuses],
    ['DC Tehsil', scannedCatalog.dcRateTehsils?.length ? scannedCatalog.dcRateTehsils : HIPT_DROPDOWN_CATALOG.dcRateTehsils],
    ['DC Town', scannedCatalog.dcRateTowns?.length ? scannedCatalog.dcRateTowns : HIPT_DROPDOWN_CATALOG.dcRateTowns],
    ['DC Revenue Circle', scannedCatalog.dcRateCircles?.length ? scannedCatalog.dcRateCircles : HIPT_DROPDOWN_CATALOG.dcRateCircles],
    ['DC Mauza', scannedCatalog.dcRateMauzas?.length ? scannedCatalog.dcRateMauzas : HIPT_DROPDOWN_CATALOG.dcRateMauzas],
    ['Square No', scannedCatalog.dcRateSquares?.length ? scannedCatalog.dcRateSquares : HIPT_DROPDOWN_CATALOG.dcRateSquares],
    ['Killa No', scannedCatalog.dcRateKillas?.length ? scannedCatalog.dcRateKillas : HIPT_DROPDOWN_CATALOG.dcRateKillas],
  ];

  const maxLen = lists.reduce((acc, [, arr]) => Math.max(acc, arr.length), 0);
  const dropdownRows: string[][] = [lists.map(([title]) => title)];
  for (let i = 0; i < maxLen; i++) {
    dropdownRows.push(lists.map(([, arr]) => arr[i] ?? ''));
  }
  const dropdownSheet = XLSX.utils.aoa_to_sheet(dropdownRows);
  XLSX.utils.book_append_sheet(wb, dropdownSheet, 'Dropdown Values');

  // Sheet 3: Instructions
  const instructionsRows = [
    ['HIPT Property Units Bulk Import Guide'],
    ['1. Static Defaults Fallback', 'Any cell left blank (such as Division, District, Tehsil, Circle, Highway, DC Tehsil/Town/Circle/Mauza) automatically falls back to your Static Defaults in the HUD.'],
    ['2. Multiple Owners / Occupiers (Option A: Pipe "|")', 'Separate multiple owners or occupiers in one row using "|" (e.g. Owner Name: "Ali | Bilal", Owner CNIC: "3660311111111 | 3660322222222", Owner Share: "1/2 | 1/2", Construction Type: "RCC | Non-RCC"). Construction Type now applies per Occupier; single values like "RCC" or Gender "Male" apply to all entries.'],
    ['3. Multiple Owners / Occupiers (Option B: Grouped Rows)', 'Alternatively, place each additional owner/occupier on the next row with the same Property No (or blank Serial No & Property No). Enable "Group by Property No" in the Bulk HUD to merge them into one property.'],
    ['4. Killa No Semicolons', 'Do NOT modify semicolons inside HIPT Killa values like "14;16;18;24-25". Use "|" only if selecting multiple Killa dropdown items.'],
    ['5. CNIC Format', 'Both 13-digit numbers (3660312345671) and dashed CNICs (36603-1234567-1) are supported. For Organization mode, set Organization = Yes and enter NTN in Owner CNIC/NTN.'],
    ['6. Unique PIN & Status Tracking', 'PIN uniquely identifies each unit inside the Bulk HUD (it is never typed into HIPT form inputs, even when Serial No repeats across clusters). Status (Pending / Done) tracks completed units permanently so no unit is fed twice.'],
  ];
  const instructionsSheet = XLSX.utils.aoa_to_sheet(instructionsRows);
  XLSX.utils.book_append_sheet(wb, instructionsSheet, 'Instructions');

  return wb;
}

function escapeCsvCell(val: unknown): string {
  const s = cellToString(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function recordFieldValueForColumn(rec: HiptBulkUnitRecord, key: string): string {
  const u = rec.unit;
  switch (key) {
    case 'unitKey':
      return rec.unitKey;
    case 'status':
      return formatStatusForSheet(rec.status);
    case 'arrearStatus':
      return formatStatusForSheet(rec.arrearStatus || 'pending');
    case 'systemPin':
      return u.systemPin || '';
    case 'serialNo':
      return u.serialNo;
    case 'propertyNo':
      return u.propertyNo;
    case 'propertyType':
      return u.propertyType;
    case 'totalLandAreaUnit':
      return u.totalLandAreaUnit;
    case 'totalLandArea':
      return u.totalLandArea;
    case 'propertyAddress':
      return u.propertyAddress;
    case 'constructionType':
      return u.constructionType;
    case 'ownerIsOrg':
      return u.owners.map((o) => (o.isOrganization ? 'Yes' : 'No')).join(' | ');
    case 'ownerName':
      return u.owners.map((o) => o.name).join(' | ');
    case 'ownerFather':
      return u.owners.map((o) => o.fatherHusbandName || '').join(' | ');
    case 'ownerCnic':
      return u.owners.map((o) => o.cnic || '').join(' | ');
    case 'ownerType':
      return u.owners.map((o) => o.ownerType || '').join(' | ');
    case 'ownerEmail':
      return u.owners.map((o) => o.email || '').join(' | ');
    case 'ownerPhone':
      return u.owners.map((o) => o.phone || '').join(' | ');
    case 'ownerGender':
      return u.owners.map((o) => o.gender || '').join(' | ');
    case 'ownerShare':
      return u.owners.map((o) => o.share || '').join(' | ');
    case 'portionPrefix':
      return u.occupiers.map((o) => o.portionPrefix || '').join(' | ');
    case 'portionNo':
      return u.occupiers.map((o) => o.portionNo || '').join(' | ');
    case 'occupierName':
      return u.occupiers.map((o) => o.name).join(' | ');
    case 'occupierFather':
      return u.occupiers.map((o) => o.fatherHusbandName || '').join(' | ');
    case 'occupierCnic':
      return u.occupiers.map((o) => o.cnic || '').join(' | ');
    case 'coverAreaUnit':
      return u.occupiers.map((o) => o.coverAreaUnit || '').join(' | ');
    case 'coverArea':
      return u.occupiers.map((o) => o.coverArea || '').join(' | ');
    case 'classification':
      return u.occupiers.map((o) => o.classification || '').join(' | ');
    case 'buildingType':
      return u.occupiers.map((o) => o.buildingType || '').join(' | ');
    case 'knownFor':
      return u.occupiers.map((o) => o.knownFor || '').join(' | ');
    case 'occupancyStatus':
      return u.occupiers.map((o) => o.occupancyStatus || '').join(' | ');
    case 'occupierPhone':
      return u.occupiers.map((o) => o.phone || '').join(' | ');
    case 'division':
      return u.division;
    case 'district':
      return u.district;
    case 'tehsil':
      return u.tehsil;
    case 'circle':
      return u.circle;
    case 'highway':
      return u.highway;
    case 'dcRateTehsil':
      return u.dcRateTehsil;
    case 'dcRateTown':
      return u.dcRateTown;
    case 'dcRateCircle':
      return u.dcRateCircle;
    case 'dcRateMauza':
      return u.dcRateMauza;
    case 'dcRateSquareNo':
      return u.dcRateSquareNo;
    case 'dcRateKillaNo':
      return u.dcRateKillaNo;
    case 'dcRateKhasraNo':
      return u.dcRateKhasraNo;
    default: {
      if (key.startsWith('demand_') || key.startsWith('paid_')) {
        const isDemand = key.startsWith('demand_');
        const fy = key.slice(isDemand ? 7 : 5).replace('_', '-');
        const entry = u.arrears?.find((a) => a.year === fy);
        return entry ? (isDemand ? entry.demand : entry.recovery) : '0';
      }
      return '';
    }
  }
}

export function buildUpdatedHiptCsv(
  rawTable: unknown[][],
  records: HiptBulkUnitRecord[]
): string {
  let rows: string[][];

  if (Array.isArray(rawTable) && rawTable.length >= 1) {
    rows = rawTable.map((row) => (Array.isArray(row) ? row.map((c) => cellToString(c)) : []));
    const colMap = resolveColumnMap(rows[0] || []);
    let statusColIdx = colMap.status;
    if (statusColIdx === undefined) {
      rows[0].push('Feed Status');
      statusColIdx = rows[0].length - 1;
    }

    const shouldWriteArrearCol =
      colMap.arrearStatus !== undefined || records.some((r) => (r.arrearStatus || 'pending') !== 'pending');
    let arrearColIdx = colMap.arrearStatus;
    if (shouldWriteArrearCol && arrearColIdx === undefined) {
      rows[0].push('Arrear & Submit Status');
      arrearColIdx = rows[0].length - 1;
    }

    const maxNeededIdx = Math.max(statusColIdx, arrearColIdx ?? -1);
    for (const row of rows) {
      while (row.length <= maxNeededIdx) {
        row.push('');
      }
    }

    for (const rec of records) {
      const statusLabel = formatStatusForSheet(rec.status);
      const arrearLabel = formatStatusForSheet(rec.arrearStatus || 'pending');
      for (const rowNum of rec.rowNumbers) {
        const rIdx = rowNum - 1;
        if (rIdx >= 1 && rIdx < rows.length) {
          while (rows[rIdx].length <= maxNeededIdx) {
            rows[rIdx].push('');
          }
          rows[rIdx][statusColIdx] = statusLabel;
          if (arrearColIdx !== undefined) {
            rows[rIdx][arrearColIdx] = arrearLabel;
          }
        }
      }
    }
  } else {
    rows = [HIPT_TEMPLATE_COLUMNS.map((c) => c.header)];
    for (const rec of records) {
      rows.push(HIPT_TEMPLATE_COLUMNS.map((c) => recordFieldValueForColumn(rec, c.key)));
    }
  }

  return rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\r\n');
}

export function buildHiptStatusExportWorkbook(records: HiptBulkUnitRecord[]): XLSXTypes.WorkBook {
  const headers = [
    'PIN',
    'HIPT System PIN',
    'Rows',
    'Feed Status',
    'Arrear & Submit Status',
    'Notes',
    'Error',
    'Arrear Notes',
    'Arrear Error',
    'Serial No',
    'Property No',
    'Property Type',
    'Land Area Unit',
    'Total Land Area',
    'Property Address',
    'Construction Type',
    'Owners Count',
    'Owner Names',
    'Owner CNICs',
    'Occupiers Count',
    'Occupier Names',
    'Occupier Known For',
    'DC Tehsil',
    'DC Town',
    'DC Revenue Circle',
    'DC Mauza',
    'Square No',
    'Killa No',
    'Khasra No',
  ];

  const rows: string[][] = [headers];
  for (const rec of records) {
    const u = rec.unit;
    rows.push([
      rec.unitKey,
      u.systemPin || '',
      rec.rowNumbers.join(','),
      formatStatusForSheet(rec.status),
      formatStatusForSheet(rec.arrearStatus || 'pending'),
      rec.notes || '',
      rec.error || '',
      rec.arrearNotes || '',
      rec.arrearError || '',
      u.serialNo,
      u.propertyNo,
      u.propertyType,
      u.totalLandAreaUnit,
      u.totalLandArea,
      u.propertyAddress,
      u.constructionType,
      String(u.owners.length),
      u.owners.map((o) => o.name).join(' | '),
      u.owners.map((o) => o.cnic || '').join(' | '),
      String(u.occupiers.length),
      u.occupiers.map((o) => o.name).join(' | '),
      u.occupiers.map((o) => o.knownFor || '').join(' | '),
      u.dcRateTehsil,
      u.dcRateTown,
      u.dcRateCircle,
      u.dcRateMauza,
      u.dcRateSquareNo,
      u.dcRateKillaNo,
      u.dcRateKhasraNo,
    ]);
  }

  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, sheet, 'HIPT Status');
  return wb;
}

export function workbookToUint8Array(wb: XLSXTypes.WorkBook): Uint8Array {
  const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return arr instanceof Uint8Array ? arr : new Uint8Array(arr as ArrayBuffer);
}

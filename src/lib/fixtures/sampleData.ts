import { getTodayIST } from '@/lib/date/ist';
import {
  importDailySnapshot,
  markStockAsRead,
  createEmptyDatabaseState,
} from '@/lib/engine/trackingEngine';
import { parseChartinkTable } from '@/lib/parser/chartinkParser';
import type { DatabaseState } from '@/types/highlist';

/**
 * Exact two-row Chartink sample provided in the specification, with header.
 */
export const PROMPT_EXACT_SAMPLE = [
  'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\tAdd Column',
  '1\tBlack Box Ltd\tBBOX\t1,073.8\t2.59%\t845.56\ti.t\tcomputers - software - medium / small\t',
  '2\tAther Energy Ltd\tATHERENERG\t2,032.9\t4.97%\t591.05\tauto\tautomobiles - scooters and 3 - wheeler\t',
].join('\n');

/**
 * 25-row Chartink screener test fixture (including comma-separated prices,
 * negative percentages, empty Add Column, and varied sectors/industries).
 */
export const SAMPLE_25_ROW_CHARTINK_TSV = [
  'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\tAdd Column',
  '1\tBlack Box Ltd\tBBOX\t1,073.8\t2.59%\t845.56\ti.t\tcomputers - software - medium / small\t',
  '2\tAther Energy Ltd\tATHERENERG\t2,032.9\t4.97%\t591.05\tauto\tautomobiles - scooters and 3 - wheeler\t',
  '3\tKaynes Technology India Ltd\tKAYNES\t5,412.5\t3.18%\t1,240.80\telectronics\telectronic components\t',
  '4\tPersistent Systems Ltd\tPERSISTENT\t6,125.0\t1.45%\t982.30\ti.t\tcomputers - software - large\t',
  '5\tDixon Technologies (India) Ltd\tDIXON\t11,410\t2.12%\t2,104.55\tconsumer durables\tconsumer electronics\t',
  '6\tTrent Ltd\tTRENT\t6,842.3\t-0.84%\t1,455.10\tretail\tdepartment stores\t',
  '7\tCoforge Ltd\tCOFORGE\t8,310.75\t4.05%\t1,120.40\ti.t\tcomputers - software - large\t',
  '8\tBharat Electronics Ltd\tBEL\t312.4\t1.92%\t1,890.22\tdefence\taerospace & defence\t',
  '9\tMazagon Dock Shipbuilders Ltd\tMAZDOCK\t4,620.1\t-2.26%\t1,650.00\tdefence\tshipbuilding\t',
  '10\tPolycab India Ltd\tPOLYCAB\t7,185.0\t0.65%\t620.18\tcapital goods\tcables - electricals\t',
  '11\tKPIT Technologies Ltd\tKPITTECH\t1,490.6\t3.44%\t745.90\ti.t\tcomputers - software - medium / small\t',
  '12\tSolar Industries India Ltd\tSOLARINDS\t10,245.5\t1.10%\t510.75\tchemicals\texplosives\t',
  '13\tCG Power and Industrial Solutions Ltd\tCGPOWER\t748.9\t-1.15%\t832.40\tcapital goods\telectric equipment\t',
  '14\tIndian Hotels Company Ltd\tINDHOTEL\t792.25\t2.88%\t678.12\thospitality\thotels\t',
  '15\tMax Healthcare Institute Ltd\tMAXHEALTH\t1,128.0\t0.94%\t540.66\thealthcare\thospitals & medical services\t',
  '16\tABB India Ltd\tABB\t7,490.3\t-0.35%\t498.20\tcapital goods\telectric equipment\t',
  '17\tDeepak Fertilisers & Petrochemicals\tDEEPAKFERT\t1,342.8\t5.62%\t412.55\tchemicals\tfertilisers\t',
  '18\tZomato Ltd\tZOMATO\t284.75\t1.75%\t2,340.10\tconsumer services\te-commerce / app aggregator\t',
  '19\tInfo Edge (India) Ltd\tNAUKRI\t8,025.0\t0.42%\t390.44\ti.t\te-commerce / internet\t',
  '20\tKalyan Jewellers India Ltd\tKALYANKJIL\t715.6\t-1.48%\t615.30\tconsumer durables\tdiamonds & jewellery\t',
  '21\tAmber Enterprises India Ltd\tAMBER\t6,230.4\t3.91%\t355.80\tconsumer durables\tair conditioners\t',
  '22\tBlue Star Ltd\tBLUESTARCO\t1,945.2\t2.04%\t298.60\tconsumer durables\tair conditioners\t',
  '23\tSuven Pharmaceuticals Ltd\tSUVENPHAR\t1,288.9\t4.12%\t275.15\tpharma\tpharmaceuticals\t',
  '24\tApar Industries Ltd\tAPARINDS\t9,640.0\t-0.62%\t318.90\tcapital goods\telectric equipment\t',
  '25\tData Patterns (India) Ltd\tDATAPATTNS\t2,580.5\t2.30%\t264.75\tdefence\taerospace & defence\t',
].join('\n');

function shiftDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates an isolated demo database (NEVER touches production highlist_db)
 * showing tracking (1/7..6/7), qualified active watchlist (7+/7), and an archived cycle.
 */
export function buildDemoDatabaseState(): DatabaseState {
  const today = getTodayIST();
  // Create 8 past trading days ending yesterday so today remains ready to import
  const dates = Array.from({ length: 8 }, (_, idx) => shiftDays(today, -(8 - idx)));

  const dayRows: Array<Array<[string, string, string, string, string, string, string]>> = [
    // Day 1..7: BBOX, DIXON appear 7 times; ATHERENERG appears 6 times; KAYNES appears 4 times; BEL archived after day 7
    [
      ['Black Box Ltd', 'BBOX', '1,012.0', '2.10%', '620.10', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '10,980.0', '1.85%', '1,820.00', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '295.4', '3.10%', '1,540.00', 'defence', 'aerospace & defence'],
      ['Ather Energy Ltd', 'ATHERENERG', '1,910.5', '2.45%', '410.20', 'auto', 'automobiles - scooters and 3 - wheeler'],
      ['Kaynes Technology India Ltd', 'KAYNES', '5,180.0', '1.90%', '890.00', 'electronics', 'electronic components'],
    ],
    [
      ['Black Box Ltd', 'BBOX', '1,028.4', '1.62%', '645.30', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '11,050.5', '0.64%', '1,790.20', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '301.2', '1.96%', '1,610.40', 'defence', 'aerospace & defence'],
      ['Ather Energy Ltd', 'ATHERENERG', '1,945.0', '1.81%', '435.50', 'auto', 'automobiles - scooters and 3 - wheeler'],
      ['Persistent Systems Ltd', 'PERSISTENT', '5,990.0', '2.15%', '910.00', 'i.t', 'computers - software - large'],
    ],
    [
      ['Black Box Ltd', 'BBOX', '1,040.2', '1.15%', '710.00', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '11,140.0', '0.81%', '1,850.00', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '304.8', '1.20%', '1,490.00', 'defence', 'aerospace & defence'],
      ['Kaynes Technology India Ltd', 'KAYNES', '5,240.0', '1.16%', '920.00', 'electronics', 'electronic components'],
      ['Persistent Systems Ltd', 'PERSISTENT', '6,045.0', '0.92%', '940.00', 'i.t', 'computers - software - large'],
    ],
    [
      ['Black Box Ltd', 'BBOX', '1,051.0', '1.04%', '740.20', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '11,220.0', '0.72%', '1,910.00', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '308.0', '1.05%', '1,530.00', 'defence', 'aerospace & defence'],
      ['Ather Energy Ltd', 'ATHERENERG', '1,978.0', '1.70%', '480.00', 'auto', 'automobiles - scooters and 3 - wheeler'],
      ['Polycab India Ltd', 'POLYCAB', '7,110.0', '2.30%', '580.00', 'capital goods', 'cables - electricals'],
    ],
    [
      ['Black Box Ltd', 'BBOX', '1,059.5', '0.81%', '770.00', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '11,290.0', '0.62%', '1,960.00', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '309.5', '0.49%', '1,620.00', 'defence', 'aerospace & defence'],
      ['Ather Energy Ltd', 'ATHERENERG', '1,998.0', '1.01%', '512.00', 'auto', 'automobiles - scooters and 3 - wheeler'],
      ['Kaynes Technology India Ltd', 'KAYNES', '5,310.0', '1.34%', '1,040.00', 'electronics', 'electronic components'],
    ],
    [
      ['Black Box Ltd', 'BBOX', '1,066.2', '0.63%', '802.00', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '11,355.0', '0.58%', '2,010.00', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '311.0', '0.48%', '1,710.00', 'defence', 'aerospace & defence'],
      ['Ather Energy Ltd', 'ATHERENERG', '2,012.5', '0.73%', '555.00', 'auto', 'automobiles - scooters and 3 - wheeler'],
      ['Persistent Systems Ltd', 'PERSISTENT', '6,105.0', '0.99%', '965.00', 'i.t', 'computers - software - large'],
    ],
    [
      ['Black Box Ltd', 'BBOX', '1,073.8', '2.59%', '845.56', 'i.t', 'computers - software - medium / small'],
      ['Dixon Technologies (India) Ltd', 'DIXON', '11,410.0', '2.12%', '2,104.55', 'consumer durables', 'consumer electronics'],
      ['Bharat Electronics Ltd', 'BEL', '312.4', '1.92%', '1,890.22', 'defence', 'aerospace & defence'],
      ['Ather Energy Ltd', 'ATHERENERG', '2,032.9', '4.97%', '591.05', 'auto', 'automobiles - scooters and 3 - wheeler'],
      ['Kaynes Technology India Ltd', 'KAYNES', '5,412.5', '3.18%', '1,240.80', 'electronics', 'electronic components'],
    ],
    // Day 8: BEL reappears after archive (starts Cycle 2 at 1/7), BBOX hits 8/7
    [
      ['Black Box Ltd', 'BBOX', '1,089.0', '1.42%', '880.10', 'i.t', 'computers - software - medium / small'],
      ['Bharat Electronics Ltd', 'BEL', '318.5', '1.95%', '1,940.00', 'defence', 'aerospace & defence'],
      ['Trent Ltd', 'TRENT', '6,842.3', '-0.84%', '1,455.10', 'retail', 'department stores'],
    ],
  ];

  let state = createEmptyDatabaseState();

  for (let i = 0; i < 7; i++) {
    const tsv = [
      'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\tAdd Column',
      ...dayRows[i].map(
        (cols, idx) => `${idx + 1}\t${cols.join('\t')}\t`
      ),
    ].join('\n');
    const parsed = parseChartinkTable(tsv);
    state = importDailySnapshot(state, {
      tradingDate: dates[i],
      validRows: parsed.validRows,
      duplicateCount: 0,
      rawInput: tsv,
      nowIso: `${dates[i]}T13:45:00.000Z`,
    }).nextState;
  }

  // Archive BEL after Day 7
  state = markStockAsRead(state, 'BEL', `${dates[6]}T14:30:00.000Z`);

  // Import Day 8 where BEL reappears in Cycle #2 (1/7)
  const day8Tsv = [
    'Sr.\tStock Name\tSymbol\tclose\t%_change\tValue\tsector\tindustry\tAdd Column',
    ...dayRows[7].map((cols, idx) => `${idx + 1}\t${cols.join('\t')}\t`),
  ].join('\n');
  const day8Parsed = parseChartinkTable(day8Tsv);
  state = importDailySnapshot(state, {
    tradingDate: dates[7],
    validRows: day8Parsed.validRows,
    duplicateCount: 0,
    rawInput: day8Tsv,
    nowIso: `${dates[7]}T13:45:00.000Z`,
  }).nextState;

  return state;
}

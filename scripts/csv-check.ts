/* 验证施工清单 CSV 内容生成 */
import { writeFileSync } from 'node:fs';
import { buildSeedProject } from '../src/lib/catalog';
import { simulate } from '../src/lib/simulation';
import { buildLampCsv } from '../src/lib/exporter';

const p = buildSeedProject();
const sim = simulate(p);
const csv = buildLampCsv(p, sim);
writeFileSync('shots/施工清单-验收.csv', csv, 'utf-8');
const lines = csv.split('\r\n');
console.log('BOM:', csv.charCodeAt(0) === 0xfeff, '行数:', lines.length);
console.log(lines.slice(0, 14).join('\n'));
console.log('...');
console.log(lines.filter((l) => l.includes('采购汇总') || l.includes('合计') || l.includes('校验') || l.includes('达标') || l.includes('未达标')).join('\n'));

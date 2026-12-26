import { readFileSync, existsSync } from 'node:fs';
import { readXlsx } from '../lib/xlsx.js';
import { parseWorkbook } from '../lib/parse.js';
// Usage: node scripts/test-robust.mjs <PV_Module_BIS_BOM_Dynamic_Dashboard.xlsx>   (or: npm test -- <workbook.xlsx>)
const file = process.argv[2] || 'sample/BOM_newer.xlsx';
if (!existsSync(file)) { console.error(`Workbook not found: ${file}\nUsage: node scripts/test-robust.mjs <PV_Module_BIS_BOM_Dynamic_Dashboard.xlsx>`); process.exit(2); }
const base = readXlsx(readFileSync(file));
const clone = () => JSON.parse(JSON.stringify(base));
const sh = (b, re) => b.sheets.find(s => re.test(s.name));
const summary = (d) => `boms=${d.boms.length} plants=${d.plants.map(p=>p.code)} classes=${d.productClasses} byKey=${JSON.stringify(d.boms.reduce((o,b)=>(o[b.plant+'|'+b.productClass]=(o[b.plant+'|'+b.productClass]||0)+1,o),{}))} certRows=${d.certifications.rows.length} certCols=${d.certifications.columns.map(c=>c.key)} bee=${d.bee.ratings.length} cells=${d.cells.length} extras=${JSON.stringify(d.unmappedBomRows)} enc0=${d.boms[0]?.components.encapsulant?.summary} warn=${d.warnings.length}`;
console.log('BASE      ', summary(parseWorkbook(base)));

// 1+2+3+4: shift, reorder, new row, new column
let b = clone(); let g = sh(b,/master/i).grid;
g.unshift(Array(g[0].length).fill(''), Array(g[0].length).fill('')); g.forEach(r => r.unshift(''));
const flux = g.splice(g.findIndex(r => r[1]==='Flux'),1)[0]; g.splice(4,0,flux);
g.push(['', 'Label / Nameplate', ...Array(g[0].length-2).fill('Polycarbonate label, Example Solar')]);
g.forEach((r,i) => r.push(i===2?'15': i===3?'SolB (M10R)': r[1]?.includes('Lookup')?'Alpha Solar-AL182N16BB-(91.875x182.2)': r[1]?.startsWith('Encaps')?'SampleFilm A(Front) -POE\nSampleFilm B(Back)-EVA':(r[1]? 'x':'')));
console.log('EDITED    ', summary(parseWorkbook(b)));

// 5: cert sheet shifted + extra column + new planned standard
b = clone(); g = sh(b,/certif/i).grid;
g.unshift(Array(g[0].length).fill(''),Array(g[0].length).fill(''),Array(g[0].length).fill('')); g.forEach(r => r.splice(2,0,''));
const hdr = g.findIndex(r => r.some(v=>/standard/i.test(v)));
g.splice(hdr+3,0,['IEC 61215 Hail (55mm)','132x','','Planned Q1-27','','132x','YES','Planned'].slice(0,g[0].length));
g[hdr].push('SolB (M10R)'); g.forEach((r,i)=>{ if(i!==hdr) r.push(i>hdr && i<hdr+16 && r[0]? 'To be Planned':''); });
console.log('CERT EDIT ', summary(parseWorkbook(b)));

// 6: transposed BOM (BOMs as rows)
b = clone(); g = sh(b,/master/i).grid; sh(b,/master/i).grid = g[0].map((_,c)=>g.map(r=>r[c]));
console.log('TRANSPOSED', summary(parseWorkbook(b)));

// 7: sheets renamed
b = clone(); b.sheets.forEach((s,i)=> s.name = ['Sheet1','BOMs FY27','Cells','Certs'][i]);
console.log('RENAMED   ', summary(parseWorkbook(b)));

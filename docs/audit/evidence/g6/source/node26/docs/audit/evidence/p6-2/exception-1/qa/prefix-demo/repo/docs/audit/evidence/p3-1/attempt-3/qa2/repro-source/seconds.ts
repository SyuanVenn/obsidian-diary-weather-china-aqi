const DAY = 86_400_000, HOUR = 3_600_000;
function f(zone: string) { return new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }); }
function wall(fm: Intl.DateTimeFormat, t: number) { const p = new Map(fm.formatToParts(t).map(({type,value}) => [type,value])); return Date.parse(`${p.get("year")}-${p.get("month")}-${p.get("day")}T${p.get("hour")}:${p.get("minute")}:${p.get("second")}Z`); }
function off(fm: Intl.DateTimeFormat, t: number) { const s = Math.floor(t/1000); return wall(fm, s*1000)/1000 - s; }
function label(fm: Intl.DateTimeFormat, t: number) { return fm.format(new Date(t)); }
function ds(date: string) { return Date.parse(`${date}T00:00:00Z`); }
function trs(fm: Intl.DateTimeFormat, a: number, b: number) { const out: number[] = []; let prev = off(fm,a); for (let t=a+12*HOUR;t<=b;t+=12*HOUR) { const c=off(fm,t); if(c!==prev){let lo=t-12*HOUR,hi=t;while(hi-lo>1000){const m=lo+Math.floor((hi-lo)/2000)*1000;if(off(fm,m)===prev)lo=m;else hi=m;}out.push(hi);prev=c;}} return out; }
function measure(fm: Intl.DateTimeFormat, roots: number[], date: string) {
  const day=ds(date), next=day+DAY, A=day-20*HOUR, B=day+40*HOUR;
  const pts=[A,...roots.filter(t=>t>A&&t<B),B]; let total=0, start=Infinity;
  for(let i=0;i+1<pts.length;i++){const a=pts[i],b=pts[i+1],o=off(fm,a)*1000;const lo=Math.max(a,day-o),hi=Math.min(b,next-o);if(lo<hi){total+=hi-lo;start=Math.min(start,lo);} }
  return {total,start};
}
const cases = [
  ["America/Santiago","2026-09-05"],["America/Havana","2026-03-07"],["Pacific/Apia","2011-12-29"],
  ["America/Havana","2026-11-01"],["America/Santiago","2026-04-04"],["Pacific/Apia","2011-12-30"],
  ["Pacific/Apia","2011-12-31"],["America/Santiago","2026-09-06"],["America/Havana","2026-03-08"],
  ["America/Havana","2026-10-31"],["America/Havana","2026-11-02"],["America/Santiago","2026-04-03"],["America/Santiago","2026-04-05"],
];
const lines: string[] = [];
for (const [zone,date] of cases) {
  const fm=f(zone); const roots=trs(fm, ds(date)-2*DAY, ds(date)+3*DAY); const m=measure(fm,roots,date);
  if (m.total === 0) { lines.push(`${zone} ${date}: length=0h (skipped local date; no start)`); continue; }
  const start=m.start, end=start+m.total;
  const endInside=end-1000, endAt=end;
  lines.push(`${zone} ${date}: length=${m.total/HOUR}h start=${label(fm,start)} off(start)=${off(fm,start)/3600}h end-1s=${label(fm,endInside)} off=${off(fm,endInside)/3600}h end=${label(fm,endAt)} off=${off(fm,endAt)/3600}h`);
}
console.log(lines.join("\n"));
require("node:fs/promises").then((fs:any)=>fs.appendFile("/tmp/diary-p31-qa2-evidence/reproduction.txt","\n-- independent second-level boundary table --\n"+lines.join("\n")+"\n"));

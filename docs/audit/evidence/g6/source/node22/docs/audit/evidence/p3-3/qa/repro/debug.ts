import { geocodeCity } from "/tmp/diary-p33-qa.TTREHp/src/api/openMeteo";
import { FakeClock, installWindow } from "/tmp/diary-p33-qa.TTREHp/test/harness/clock";
import { TestRequests } from "/tmp/diary-p33-qa.TTREHp/test/harness/fixtures";
async function main() {
  installWindow(new FakeClock(new Date(2024,0,2,12)));
  const requests = new TestRequests(); requests.install();
  const withoutZone = { id: 1, name: "上海", lat: 31.22222, lon: 121.45806, timezone: undefined };
  const second = { id: 2, name: "上海", lat: 31.1, lon: 121.1, timezone: "Asia/Shanghai" };
  requests.handler = async () => ({ json: { results: [withoutZone, second] } });
  try {
    const candidates = await geocodeCity("上海");
    console.log("OK", JSON.stringify(candidates));
  } catch (e) { console.log("ERR", (e as Error).message); }
  console.log("withoutZone keys", Object.keys(withoutZone), withoutZone.id, typeof withoutZone.timezone);
}
void main();

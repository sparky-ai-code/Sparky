const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const power = [24, 36, 28, 42, 38, 49, 51];

export function weeklyOutput() {
  const peak = Math.max(...power);

  return days.map((day, index) => ({
    day,
    value: power[index],
    isPeak: power[index] === peak,
    height: power[index] / peak
  }));
}

export function formatEnergy(kwh) {
  return `${kwh.toFixed(1)} kWh`;
}

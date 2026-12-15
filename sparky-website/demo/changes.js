// Actual Helio sample diff. Preview preferences never change these files.
export const files = [
  {
    "name": "src/forecast.js",
    "lines": [
      "@@ -2,12 +2,16 @@",
      " const power = [24, 36, 28, 42, 38, 49, 51];",
      " ",
      " export function weeklyOutput() {",
      "+  const peak = Math.max(...power);",
      "+",
      "   return days.map((day, index) => ({",
      "     day,",
      "-    value: power[index]",
      "+    value: power[index],",
      "+    isPeak: power[index] === peak,",
      "+    height: power[index] / peak",
      "   }));",
      " }",
      " ",
      " export function formatEnergy(kwh) {",
      "-  return kwh + \" kWh\";",
      "+  return `${kwh.toFixed(1)} kWh`;",
      " }"
    ],
    "added": 6,
    "deleted": 2
  },
  {
    "name": "src/theme.css",
    "lines": [
      "@@ -1,6 +1,6 @@",
      " :root {",
      "-  --sky: #3553b0;",
      "-  --sun: #fcda76;",
      "+  --sky: #2045b5;",
      "+  --sun: #ffda54;",
      "   --paper: #f8f8f6;",
      "   --ink: #151c2e;",
      " }"
    ],
    "added": 2,
    "deleted": 2
  },
  {
    "name": "forecast.test.js",
    "lines": [
      "@@ -0,0 +1,15 @@",
      "+import test from \"node:test\";",
      "+import assert from \"node:assert/strict\";",
      "+import {weeklyOutput, formatEnergy} from \"./src/forecast.js\";",
      "+",
      "+test(\"show all seven days\", () => {",
      "+  assert.equal(weeklyOutput().length, 7);",
      "+});",
      "+test(\"highlight the strongest day\", () => {",
      "+  const top = weeklyOutput().find(item => item.isPeak);",
      "+  assert.equal(top.day, \"Sun\");",
      "+  assert.equal(top.height, 1);",
      "+});",
      "+test(\"include units and one decimal place\", () => {",
      "+  assert.equal(formatEnergy(51), \"51.0 kWh\");",
      "+});"
    ],
    "added": 15,
    "deleted": 0
  }
];

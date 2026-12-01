"use strict";

globalThis.historicalDate = (() => {
  const months = ["január","február","március","április","május","június",
    "július","augusztus","szeptember","október","november","december"];
  const gedMonths = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
  function format(value) {
    const text = String(value ?? "");
    const iso = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text);
    const ged = /^(?:(\d{1,2}) )?([A-Z]{3}) (\d{4})$/i.exec(text);
    const year = iso?.[1] || ged?.[3];
    const month = iso ? Number(iso[2] ?? 0) : ged ? gedMonths.indexOf(ged[2].toUpperCase()) + 1 : 0;
    const day = Number((iso ? iso[3] : ged?.[1]) ?? 0);
    if (year && month >= 1 && month <= 12 && day <= new Date(Date.UTC(+year, month, 0)).getUTCDate())
      return `${year}. ${months[month - 1]}${day ? " " + day + "." : ""}`;
    if (iso && !iso[2]) return year + ".";
    const approximate = /^(ABT|CAL|EST|BEF|AFT) (.+)$/i.exec(text);
    if (approximate) {
      const labels = {ABT:"kb.",CAL:"számítva",EST:"becslés",BEF:"előtt",AFT:"után"};
      const key = approximate[1].toUpperCase(), date = format(approximate[2]);
      return ["BEF","AFT"].includes(key) ? date + " " + labels[key] : labels[key] + " " + date;
    }
    const range = /^(BET|FROM) (.+) (AND|TO) (.+)$/i.exec(text);
    return range ? format(range[2]) + " – " + format(range[4]) : text;
  }
  return format;
})();

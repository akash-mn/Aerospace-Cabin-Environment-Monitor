import { csvHeader, csvRow } from "./csv";
import type { Analysis } from "./analysis";
import { clock, modeNames, phaseNames } from "./types";
function save(blob: Blob, file: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function downloadCsv(a: Analysis, source: string) {
  save(
    new Blob([csvHeader, ...a.items.map((item) => csvRow(item, source))], {
      type: "text/csv;charset=utf-8",
    }),
    "AeroSense-" + a.p.mode + "-" + a.p.sec + ".csv",
  );
}
export async function downloadPdf(a: Analysis, source: string) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]),
    y = 0;
  function line(text: string, size = 11, heading = false) {
    if (y > 770) {
      page = pdf.addPage([595, 842]);
      y = 0;
    }
    if (y === 0) {
      page.drawRectangle({
        x: 0,
        y: 754,
        width: 595,
        height: 88,
        color: rgb(0.035, 0.095, 0.16),
      });
      page.drawText("AeroSense", {
        x: 40,
        y: 786,
        size: 24,
        font: bold,
        color: rgb(0.28, 0.9, 0.8),
      });
      page.drawText("CABIN ENVIRONMENT   /   RUN REPORT", {
        x: 300,
        y: 790,
        size: 10,
        font: bold,
        color: rgb(1, 1, 1),
      });
      page.drawText(
        "Educational simulation   /   Project targets only   /   No airworthiness or dispatch assessment",
        { x: 40, y: 26, size: 9, font: regular, color: rgb(0.26, 0.34, 0.42) },
      );
      y = 124;
    }
    const clean = text.replace(/[^\x20-\xff]/g, "-"),
      font = heading ? bold : regular;
    let part = "";
    for (const word of clean.split(" ")) {
      if (font.widthOfTextAtSize(part + " " + word, size) > 505 && part) {
        line(part, size, heading);
        part = "";
      }
      part += (part ? " " : "") + word;
    }
    page.drawText(part, {
      x: 40,
      y: 842 - y,
      font,
      size,
      color: heading ? rgb(0.04, 0.37, 0.38) : rgb(0.1, 0.16, 0.25),
    });
    y += size + 9;
  }
  const p = a.p,
    l = p.limits;
  line(
    source + "   /   " + modeNames[p.mode] + "   /   " + phaseNames[p.phase],
    17,
    true,
  );
  line(
    "Generated " +
      new Date().toISOString() +
      "   |   " +
      a.items.length +
      " samples",
  );
  line(
    "Run " +
      p.session +
      "   |   " +
      clock(a.items[0].point.sec) +
      " to " +
      clock(p.sec),
  );
  line(
    "Project band " +
      l.minC +
      " to " +
      l.maxC +
      " °C   |   " +
      l.minRH +
      " to " +
      l.maxRH +
      " % RH   |   " +
      l.minFt +
      " to " +
      l.maxFt +
      " ft",
  );
  y += 9;
  line(a.title, 15, true);
  if (p.board)
    line(
      "ESP32 " +
        p.board.status +
        "   |   Sequence " +
        p.board.seq +
        "   |   Elapsed " +
        p.sec +
        " s",
    );
  p.probes.forEach((q, i) =>
    line(
      ["Front", "Mid", "Rear A", "Rear B"][i] +
        "    " +
        (q
          ? q.temp +
            " °C   /   " +
            q.hum +
            " % RH   /   dew " +
            (q.dew ?? "unknown") +
            " °C"
          : "unavailable"),
    ),
  );
  line(
    "Cabin pressure " +
      (p.pressure ?? "--") +
      " Pa   |   Dew margin " +
      (a.d.margin ?? "--") +
      " °C   |   Hot trim " +
      (p.trim ?? "--") +
      " degrees",
  );
  line(
    "Rear trend " +
      (a.trend.rate ?? "--") +
      " °C/min   |   Time to target " +
      (a.trend.eta ?? "--") +
      " s",
  );
  line(
    "Rear peak " +
      (a.peak ?? "--") +
      " °C   |   Above target " +
      a.above +
      " s   |   Unverified " +
      a.unknown +
      " s",
  );
  line(
    "Cooling recovery " +
      (a.returned == null ? "unavailable" : a.returned + " s"),
  );
  y += 10;
  line("Review", 14, true);
  line(a.advice);
  y += 10;
  line("Event log", 14, true);
  if (!a.events.length) line("No observed events in this window.");
  a.events.forEach((e) => line(clock(e.sec) + "     " + e.text));
  save(
    new Blob([Uint8Array.from(await pdf.save())], { type: "application/pdf" }),
    "AeroSense-report-" + p.sec + ".pdf",
  );
}

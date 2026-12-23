// Builds the PDF inside the app: window.print() does nothing when the iPhone opens the app
// from the Home Screen. The libraries and fonts are loaded only when a report is opened.
const fontName = "VHDReportSans";
const margin = 15;
const pageHeight = 297;
const contentWidth = 180;
let toolkit = null;

async function readFont(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error("Font unavailable: " + path);
  let binary = "";
  for (const byte of new Uint8Array(await response.arrayBuffer())) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function loadToolkit() {
  const [regular, bold] = await Promise.all([
    readFont("./lib/vhd-report-sans-regular.ttf"),
    readFont("./lib/vhd-report-sans-bold.ttf"),
    import("./lib/jspdf.umd.min.js"),
    import("./lib/jspdf.plugin.autotable.min.js"),
  ]);
  return { jsPDF: window.jspdf.jsPDF, autoTable: window.autoTable, regular, bold };
}

// iPhone text can store a letter and its accent separately; the PDF needs them joined.
const text = value => String(value ?? "").normalize("NFC");

export async function createReportPdf({ title, lines, tables }) {
  toolkit ??= loadToolkit().catch(error => {
    toolkit = null;
    throw error;
  });
  const { jsPDF, autoTable, regular, bold } = await toolkit;
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  for (const [style, data] of [["normal", regular], ["bold", bold]]) {
    pdf.addFileToVFS(fontName + "-" + style + ".ttf", data);
    pdf.addFont(fontName + "-" + style + ".ttf", fontName, style);
  }

  let y = margin + 5;
  pdf.setFont(fontName, "bold").setFontSize(15);
  pdf.text(text(title), margin + contentWidth / 2, y, { align: "center" });
  y += 10;
  for (const line of lines) {
    pdf.setFont(fontName, line.bold ? "bold" : "normal").setFontSize(11);
    const wrapped = pdf.splitTextToSize(text(line.text), contentWidth);
    pdf.text(wrapped, margin, y);
    y += wrapped.length * 5 + 2;
  }

  for (const table of tables) {
    // Keep the heading on the same page as the first rows of its table.
    if (y > pageHeight - margin - 40) {
      pdf.addPage();
      y = margin;
    }
    y += 5;
    pdf.setFont(fontName, "bold").setFontSize(12);
    pdf.text(text(table.title), margin, y);
    const columns = table.headers.length;
    const firstWidth = contentWidth * .38;
    const otherWidth = (contentWidth - firstWidth) / (columns - 1);
    const body = table.rows.map(row => row.group == null
      ? row.cells.map(text)
      : [{ content: text(row.group), colSpan: columns, styles: { fontStyle: "bold", halign: "left", fillColor: "#f5f5f5" } }]);
    if (!body.length) body.push([{ content: table.empty, colSpan: columns, styles: { halign: "left" } }]);
    autoTable(pdf, {
      startY: y + 3,
      margin,
      theme: "grid",
      rowPageBreak: "avoid",
      head: [table.headers],
      body,
      styles: {
        font: fontName, fontSize: 11, cellPadding: 2.1, textColor: "#111111",
        lineColor: "#222222", lineWidth: .2, valign: "top", overflow: "linebreak",
      },
      headStyles: { fontStyle: "bold", halign: "center", fillColor: "#eeeeee" },
      columnStyles: Object.fromEntries(table.headers.map((_, index) => [index, {
        cellWidth: index ? otherWidth : firstWidth,
        halign: index && table.centered ? "center" : "left",
      }])),
    });
    y = pdf.lastAutoTable.finalY + 6;
  }
  pdf.setProperties({ title: text(title) });
  return pdf.output("blob");
}

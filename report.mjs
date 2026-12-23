import { createReportPdf } from "./report-pdf.mjs?v=2.13";

const number = value => value == null ? "" : String(value).replace(".", ",");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// The page and the PDF are both built from this description.
function describeReport(record) {
  const rows = (assets, values) => assets.map(asset =>
    asset.kind === "title" ? { group: asset.name } : { cells: values(asset) });
  const empty = "Chưa có tài sản.";
  return {
    title: "BẢNG KIỂM KÊ TÀI SẢN",
    lines: [
      { text: "Họ và tên chủ hộ: " + record.name, bold: true },
      { text: "Ngày xuất: " + new Date().toLocaleDateString("vi-VN") },
    ],
    tables: [
      { title: "I. NHÀ / CÔNG TRÌNH", headers: ["Tên tài sản", "Thông số kỹ thuật"], empty,
        rows: rows(record.house, asset => [asset.name, asset.spec]) },
      { title: "II. CÂY", headers: ["Tên cây", "Đường kính (cm)", "Chiều cao (m)", "Số lượng (cây)"],
        empty, centered: true, rows: rows(record.tree, asset =>
          [asset.name, number(asset.diameterCm), number(asset.heightM), number(asset.quantity)]) },
    ],
  };
}

function assetTable({ title, headers, rows, empty }) {
  const section = element("section", null, "report-section");
  section.append(element("h2", title));
  const table = element("table");
  const caption = element("caption", title);
  caption.className = "report-sr-only";
  const head = element("thead");
  const heading = element("tr");
  for (const label of headers) {
    const cell = element("th", label);
    cell.scope = "col";
    heading.append(cell);
  }
  head.append(heading);
  const body = element("tbody");
  for (const row of rows) {
    const line = element("tr");
    if (row.group != null) {
      const cell = element("td", row.group, "report-group");
      cell.colSpan = headers.length;
      line.append(cell);
    } else {
      for (const value of row.cells) line.append(element("td", value ?? ""));
    }
    body.append(line);
  }
  if (!rows.length) {
    const line = element("tr");
    const cell = element("td", empty);
    cell.colSpan = headers.length;
    line.append(cell);
    body.append(line);
  }
  table.append(caption, head, body);
  section.append(table);
  return section;
}

function download(file) {
  const url = URL.createObjectURL(file);
  const link = element("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Phones open the share sheet (save to Files, Zalo, Mail, print); computers download the file.
function canShare(file) {
  return window.matchMedia("(pointer: coarse)").matches && Boolean(navigator.canShare?.({ files: [file] }));
}

export function openHouseholdReport(record) {
  document.getElementById("household-report")?.remove();
  const previousTitle = document.title;
  const previousFocus = document.activeElement;
  const report = element("section", null, "household-report");
  report.id = "household-report";
  report.setAttribute("aria-label", "Bản kiểm kê để lưu PDF");
  const toolbar = element("div", null, "report-toolbar");
  const back = element("button", "Quay lại", "secondary");
  back.type = "button";
  back.addEventListener("click", () => {
    document.body.classList.remove("show-report");
    document.title = previousTitle;
    report.remove();
    previousFocus?.focus();
  });
  const content = describeReport(record);
  const save = element("button", "Đang tạo PDF…", "primary");
  save.type = "button";
  const status = element("p", "", "report-status");
  status.setAttribute("role", "status");
  let file = null;

  // The file is ready before the button is pressed, because the iPhone only opens the share
  // sheet directly from a press.
  async function preparePdf() {
    save.disabled = true;
    save.textContent = "Đang tạo PDF…";
    status.textContent = "";
    try {
      const pdf = await createReportPdf(content);
      const name = "GPMB-" + record.name.normalize("NFC").replace(/[^\p{L}\p{N}-]+/gu, "-") + ".pdf";
      file = new File([pdf], name, { type: "application/pdf" });
      save.textContent = "Lưu PDF";
    } catch {
      save.textContent = "Tạo lại PDF";
      status.textContent = "Chưa tạo được PDF. Hãy kiểm tra mạng rồi bấm Tạo lại PDF.";
    }
    save.disabled = false;
  }
  save.addEventListener("click", async () => {
    if (!file) {
      await preparePdf();
      return;
    }
    if (canShare(file)) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (error) {
        if (error.name === "AbortError") return; // The share sheet was closed.
      }
    }
    download(file);
    status.textContent = "Đã tải file " + file.name + ".";
  });
  toolbar.append(back, save);
  // An iPhone app opened from the Home Screen cannot print; its share sheet can.
  if (!navigator.standalone) {
    const print = element("button", "In", "secondary");
    print.type = "button";
    print.addEventListener("click", () => window.print());
    toolbar.append(print);
  }
  toolbar.append(element("p",
    "Chỉ gồm các dòng đã bấm Lưu. Trên điện thoại: bấm Lưu PDF, rồi chọn Lưu vào Tệp hoặc ứng dụng muốn gửi. Trên máy tính: file nằm trong thư mục Tải xuống."),
  status);
  const sheet = element("article", null, "report-sheet");
  sheet.append(element("h1", content.title),
    ...content.lines.map(line => element("p", line.text, line.bold ? "report-household" : "")),
    ...content.tables.map(assetTable));
  report.append(toolbar, sheet);
  document.body.append(report);
  document.title = "GPMB - " + record.name;
  document.body.classList.add("show-report");
  window.scrollTo(0, 0);
  back.focus();
  preparePdf();
}

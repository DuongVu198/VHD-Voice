import { formatHouseSpec, formatTitle, normalizeMathSymbols, readNumber, validateAsset } from "./commands.mjs?v=2.2";
import { assetCatalog } from "./asset-catalog.mjs?v=2.8.2";
import { createCatalogSearch } from "./catalog-search.mjs?v=2.8.1";
import { readBackup, readLegacyProfiles } from "./unified-data.mjs";
import { openHouseholdReport } from "./report.mjs?v=2.13";
import { createSwipeList } from "./swipe-actions.mjs?v=2.10";

const find = id => document.getElementById(id);
const form = find("asset-form");
const stop = find("stop");
const keyboardDictation = find("keyboard-dictation");
const specPreview = find("spec-preview");
const cancel = find("cancel");
const save = find("save");
const list = find("assets");
const swipeList = createSwipeList(list, { row: ".asset", front: ".asset-front", actions: ".asset-actions" });
const workspace = find("workspace");
const scrollHint = find("scroll-hint");
const statuses = [find("status"), find("entry-status")];
// These function keys act on the open household; Mở file đã lưu is always available.
const householdKeys = ["update-file", "export-pdf", "close-household", "trash-household"].map(find);
const modeButtons = [...document.querySelectorAll("[data-mode]")];
const inputs = Object.fromEntries(["title", "name", "spec", "diameter", "height", "quantity"]
  .map(key => [key, find(key)]));
const nameSuggestions = find("name-suggestions");
const catalogSuggestions = find("catalog-suggestions");
const catalogPreferenceKey = "gpmb-catalog-suggestions-v1";
const storageKey = "gpmb-field-assets-v1";
const storageKeys = { house: "gpmb-field-house-v2", tree: "gpmb-field-tree-v2" };
const householdPrefix = "gpmb-household-v3:";
const trashPrefix = "gpmb-trash-v1:";
const activeKey = "gpmb-active-household-v3";
const mathKeys = find("math-keys");
const numberDictation = find("number-dictation");
const deviceKeyboard = find("device-keyboard");
const deviceInput = find("device-keyboard-input");
const numericFields = new Set(["spec", "diameter", "height", "quantity"]);
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const fieldLabels = {
  title: "tiêu đề", spec: "thông số kỹ thuật", diameter: "đường kính",
  height: "chiều cao", quantity: "số lượng",
};
const microphoneErrors = {
  "not-allowed": "Hãy cấp quyền micro cho trang rồi thử lại.",
  "service-not-allowed": "Dịch vụ nhận giọng nói chưa khả dụng trên thiết bị.",
  "audio-capture": "Trình duyệt không tìm thấy micro.",
  network: "Mất kết nối với dịch vụ nhận giọng nói.",
  "no-speech": "Chưa nghe rõ giọng nói.",
  "language-not-supported": "Thiết bị chưa hỗ trợ nhận giọng nói tiếng Việt.",
};

let mode = "house";
let editingId = null;
let editingTitle = false;
let insertBeforeId = null; // The new row goes above this one instead of at the end.
let capture = null;
let recognition = null;
let activeHousehold = null;
let micTimer = null;
let useKeyboardDictation = true;
let keypadField = null;
let pressedKeypad = false;
let touching = false;
let revealTimer = null;
let revealTop = null; // Where the running keypad scroll is heading.
let deviceField = null;
let specTaps = 0;
let lastSpecTap = -Infinity;
let retainedProfiles = new Map();
let status = statuses[0];

function notify(message = "", tone = "") {
  for (const line of statuses) {
    line.textContent = line === status ? message : "";
    line.dataset.tone = line === status ? tone : "";
    line.hidden = !line.textContent;
  }
}

// Show each message next to the part of the page the user last pressed.
document.addEventListener("click", event => {
  status = statuses[workspace.contains(event.target) ? 1 : 0];
}, true);

function currentFields() {
  return Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
}

function hasDraft() {
  return Object.values(currentFields()).some(value => value.trim());
}

function householdDraft() {
  return { mode, editingId, insertBeforeId, fields: currentFields() };
}

function renderForm() {
  const tree = mode === "tree";
  find("name-label").textContent = tree ? "Tên cây" : "Tên tài sản";
  find("guide").textContent = useKeyboardDictation
    ? "Với ô số, chọn Bàn phím iPhone để gõ hoặc đọc."
    : "Chạm ô cần nhập. Khi thấy Đang nghe, hãy đọc rồi chạm ô khác hoặc bấm Lưu.";
  find("spec-field").hidden = tree;
  find("tree-fields").hidden = !tree;
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", button.dataset.mode === mode);
  }
  stop.hidden = !recognition;
  stop.textContent = "Dừng mic";
  save.disabled = false;
  save.textContent = editingId ? "Lưu thay đổi" : insertBeforeId ? "Thêm phía trên" : "Lưu tài sản";
  cancel.textContent = editingId ? "Hủy sửa" : insertBeforeId ? "Hủy thêm" : "Xóa nhập";
  cancel.disabled = !editingId && !insertBeforeId && !hasDraft();
  renderSpecPreview();
}

function loadAssets() {
  if (activeHousehold) return activeHousehold[mode];
  const current = localStorage.getItem(storageKeys[mode]);
  const saved = JSON.parse(current ?? localStorage.getItem(storageKey) ?? "[]");
  if (!Array.isArray(saved)) throw new Error("Invalid asset list");
  return current === null ? saved.filter(item => item.mode === mode) : saved;
}

const searchCatalog = {
  house: createCatalogSearch(assetCatalog.house, { structured: true }),
  tree: createCatalogSearch(assetCatalog.tree),
};

function nameMatches(text) {
  const saved = activeHousehold[mode]
    .filter(asset => asset.kind !== "title" && typeof asset.name === "string")
    .map(asset => asset.name);
  return searchCatalog[mode](text, saved, catalogSuggestions.checked).slice(0, 100);
}

try {
  catalogSuggestions.checked = localStorage.getItem(catalogPreferenceKey) !== "off";
} catch {
  // Keep the HTML default if storage is unavailable.
}
catalogSuggestions.addEventListener("change", () => {
  try {
    localStorage.setItem(catalogPreferenceKey, catalogSuggestions.checked ? "on" : "off");
  } catch {
    notify("Đã đổi nguồn gợi ý cho lần mở này. Chưa lưu được cài đặt trên thiết bị.", "error");
  }
  renderNameSuggestions();
});

function hideNameSuggestions() {
  inputs.name.removeAttribute("aria-activedescendant");
  inputs.name.setAttribute("aria-expanded", "false");
  nameSuggestions.hidden = true;
  nameSuggestions.replaceChildren();
}

function renderNameSuggestions() {
  hideNameSuggestions();
  const query = inputs.name.value.trim();
  if (!query || !activeHousehold || document.activeElement !== inputs.name) return;

  const matches = nameMatches(query);
  if (!matches.length) return;
  for (const [index, { name, unit }] of matches.entries()) {
    const option = document.createElement("li");
    option.id = "name-suggestion-" + (index + 1);
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.dataset.name = name;
    option.textContent = name;
    if (unit) {
      const label = document.createElement("span");
      label.className = "unit";
      label.textContent = unit;
      option.append(" ", label);
    }
    nameSuggestions.append(option);
  }
  nameSuggestions.hidden = false;
  inputs.name.setAttribute("aria-expanded", "true");
}

function chooseNameSuggestion(option) {
  inputs.name.value = option.dataset.name;
  hideNameSuggestions();
  const nextField = mode === "house" ? "spec" : "diameter";
  inputs[nextField].focus();
  if (recognition) listenToField(nextField);
  persistHousehold();
  renderForm();
}

inputs.name.addEventListener("focus", renderNameSuggestions);
inputs.name.addEventListener("blur", hideNameSuggestions);
inputs.name.addEventListener("keydown", event => {
  if (event.isComposing) return;
  const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
  if (arrow && nameSuggestions.hidden) renderNameSuggestions();
  if (nameSuggestions.hidden) return;

  const selected = nameSuggestions.querySelector('[aria-selected="true"]');
  if (arrow) {
    event.preventDefault();
    const option = event.key === "ArrowDown"
      ? selected?.nextElementSibling ?? nameSuggestions.firstElementChild
      : selected?.previousElementSibling ?? nameSuggestions.lastElementChild;
    selected?.setAttribute("aria-selected", "false");
    option.setAttribute("aria-selected", "true");
    inputs.name.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter" && selected) {
    event.preventDefault();
    chooseNameSuggestion(selected);
  } else if (event.key === "Escape") {
    event.preventDefault();
    hideNameSuggestions();
  }
});
nameSuggestions.addEventListener("pointerdown", event => {
  if (event.target.closest('[role="option"]')) event.preventDefault();
});
nameSuggestions.addEventListener("click", event => {
  const option = event.target.closest('[role="option"]');
  if (option) chooseNameSuggestion(option);
});
form.addEventListener("reset", hideNameSuggestions);

function persistHousehold() {
  if (!activeHousehold) return false;
  const draft = householdDraft();
  // Opening a household or switching views must not make it look newer than its backups.
  const edited = Object.keys(inputs).some(key =>
    draft.fields[key] !== (activeHousehold.draft?.fields?.[key] ?? ""));
  activeHousehold.draft = draft;
  if (edited || !activeHousehold.updatedAt) activeHousehold.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(householdPrefix + activeHousehold.id, JSON.stringify(activeHousehold));
    localStorage.setItem(activeKey, activeHousehold.id);
    find("backup-status").textContent = "Đã tự lưu trên thiết bị lúc "
      + new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
      + ". Bấm Lưu File để giữ thêm một bản sao.";
    return true;
  } catch {
    find("backup-status").textContent = "Không tự lưu được trên thiết bị. Hãy bấm Lưu File.";
    return false;
  }
}

function renderHousehold() {
  workspace.hidden = !activeHousehold;
  find("session-controls").hidden = !activeHousehold;
  find("new-household-fields").hidden = Boolean(activeHousehold);
  find("household-picker").hidden = Boolean(activeHousehold);
  for (const key of householdKeys) key.hidden = !activeHousehold;
  if (activeHousehold) find("active-household").textContent = "Hộ " + activeHousehold.name;
  renderForm();
  renderAssets();
  list.scrollTop = 0;
  renderSavedHouseholds();
}

const displayNumber = value => value == null ? "" : String(value).replace(".", ",");
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, "0")).join("");

function assetProblem(asset) {
  if (asset.kind === "title") return "";
  if (asset.legacyAsset && !asset.legacyAsset.name?.trim() && asset.name === "Chưa có tên") {
    return "Hãy điền tên.";
  }
  return validateAsset(asset.mode, {
    name: asset.name, spec: asset.spec, diameter: displayNumber(asset.diameterCm),
    height: displayNumber(asset.heightM), quantity: displayNumber(asset.quantity),
  }).error ?? "";
}

function assetDescription(asset) {
  if (asset.mode === "house") return asset.spec;
  return [
    asset.diameterCm == null ? "" : displayNumber(asset.diameterCm) + " cm",
    asset.heightM == null ? "" : "Cao " + displayNumber(asset.heightM) + " m",
    asset.quantity === null ? "" : displayNumber(asset.quantity) + " cây",
  ].filter(Boolean).join(" · ");
}

function updateScrollHint() {
  scrollHint.hidden = list.scrollHeight <= list.clientHeight + 1;
}
new ResizeObserver(updateScrollHint).observe(list);

function scrollBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function markActiveRow() {
  for (const row of list.children) {
    row.classList.toggle("is-editing", row.dataset.id === editingId);
    row.classList.toggle("is-insert-before", row.dataset.id === insertBeforeId);
  }
}

// Scroll the list itself, then the page only as far as needed to show the list.
function revealAsset(id) {
  const row = [...list.children].find(item => item.dataset.id === id);
  if (!row) return;
  const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  list.scrollTop += offset - (list.clientHeight - row.offsetHeight) / 2;
  row.classList.add("is-recent");
  find("saved-panel").scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#icon-" + name);
  svg.append(use);
  return svg;
}

function assetButton(name, label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "asset-" + name;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(name));
  button.addEventListener("click", onClick);
  return button;
}

async function copySpec(asset, button) {
  const spec = assetDescription(asset);
  try {
    await navigator.clipboard.writeText(spec);
  } catch {
    notify("Không sao chép được thông số trên trình duyệt này.", "error");
    return;
  }
  notify("Đã sao chép: " + spec);
  button.replaceChildren(icon("check"));
  setTimeout(() => button.replaceChildren(icon("copy")), 1500);
}

function renderAssets() {
  swipeList.close();
  const scrollTop = list.scrollTop;
  const isTree = mode === "tree";
  find("saved-title").textContent = isTree ? "Cây đã lưu" : "Tài sản đã lưu";
  const count = find("count");
  count.setAttribute("aria-label", isTree ? "Số dòng cây đã lưu" : "Số tài sản đã lưu");
  list.replaceChildren();
  let assets;
  try {
    assets = loadAssets();
  } catch {
    count.textContent = "—";
    find("empty").hidden = false;
    find("empty").textContent = "Không đọc được dữ liệu đã lưu trong trình duyệt.";
    return;
  }
  count.textContent = assets.filter(asset => asset.kind !== "title").length;
  find("empty").hidden = Boolean(assets.length);
  find("empty").textContent = isTree ? "Chưa có cây nào." : "Chưa có tài sản nào.";
  for (const asset of assets) {
    const isTitle = asset.kind === "title";
    const row = document.createElement("li");
    row.className = isTitle ? "asset asset-heading" : "asset";
    row.dataset.id = asset.id;
    const text = document.createElement("div");
    text.className = "asset-content";
    const name = document.createElement(isTitle ? "h3" : "p");
    name.className = "asset-name";
    name.textContent = asset.name;
    if (isTitle) {
      const label = document.createElement("span");
      label.className = "asset-title-label";
      label.textContent = "Tiêu đề";
      text.append(label);
    }
    text.append(name);
    text.addEventListener("click", () => row.classList.toggle("is-expanded"));
    if (!isTitle) {
      const detail = document.createElement("p");
      detail.className = "asset-detail";
      detail.textContent = assetDescription(asset);
      text.append(detail);
    }
    const front = document.createElement("div");
    front.className = "asset-front";
    front.append(text);
    if (!isTitle && assetDescription(asset)) {
      const copy = assetButton("copy", "Sao chép thông số " + asset.name, () => copySpec(asset, copy));
      front.append(copy);
    }
    const insert = assetButton("insert", "Thêm dòng phía trên " + asset.name, () => {
      swipeList.close();
      insertAbove(asset);
    });
    const edit = assetButton("edit", "Sửa " + asset.name, () => {
      swipeList.close();
      editAsset(asset);
    });
    const remove = assetButton("delete", "Xóa " + asset.name, () => {
      deleteAsset(asset);
      swipeList.close();
    });
    const actions = document.createElement("div");
    actions.className = "asset-actions";
    if (!isTitle) {
      const review = document.createElement("p");
      review.className = "asset-detail";
      const problem = assetProblem(asset);
      if (problem) {
        review.textContent = "Cần bổ sung. " + problem;
        text.append(review);
      }
    }
    actions.append(insert, edit, remove);
    row.append(front, actions);
    list.append(row);
  }
  list.scrollTop = scrollTop;
  markActiveRow();
  updateScrollHint();
}

function deleteAsset(asset) {
  if (!window.confirm('Xóa dòng “' + asset.name + '”?')) return;
  try {
    const remaining = loadAssets().filter(item => item.id !== asset.id);
    if (activeHousehold) {
      const next = { ...activeHousehold, [mode]: remaining, updatedAt: new Date().toISOString() };
      localStorage.setItem(householdPrefix + next.id, JSON.stringify(next));
      activeHousehold = next;
    } else localStorage.setItem(storageKeys[mode], JSON.stringify(remaining));
  } catch {
    notify("Không xóa được dòng này.", "error");
    return;
  }
  if (editingId === asset.id) {
    if (recognition) releaseMic();
    editingId = null;
    hideKeypad();
    form.reset();
    persistHousehold();
    renderForm();
  }
  const lostPlace = insertBeforeId === asset.id;
  if (lostPlace) {
    insertBeforeId = null;
    persistHousehold();
    renderForm();
  }
  renderAssets();
  notify("Đã xóa " + asset.name + "." + (lostPlace ? " Dòng đang nhập sẽ thêm vào cuối danh sách." : ""));
}

// Older records may hold a free-text specification, which stays valid until it is changed.
function editedSpec() {
  if (!editingId || mode !== "house" || !activeHousehold) return undefined;
  return activeHousehold.house.find(item => item.id === editingId)?.spec
    ?.replace(/\r\n?/gu, "\n").trim();
}

function saveAsset(fields = currentFields(), titleOnly = !fields.name?.trim()) {
  const title = formatTitle(fields.title ?? "");
  const measurements = [...numericFields];
  const hasMeasurements = measurements.some(key => fields[key]?.trim());
  const { asset, error } = title && titleOnly && !hasMeasurements
    ? { asset: { mode, kind: "title", name: title } }
    : validateAsset(mode, fields, editedSpec());
  if (editingId && editingTitle !== (asset?.kind === "title") && asset) {
    notify(editingTitle ? "Hãy chỉ điền ô Tiêu đề." : "Hãy giữ tên của dòng đang sửa.", "error");
    return false;
  }
  if (error) {
    notify(error, "error");
    const keys = mode === "house" ? ["name", "spec"] : ["name", "diameter", "height", "quantity"];
    const invalid = keys.find(key => {
      if (key === "name") return !fields.name?.trim();
      if (key === "spec") return !formatHouseSpec(fields.spec ?? "").complete;
      if ((key === "height" || key === "diameter") && !fields[key]?.trim()) return false;
      const number = readNumber(fields[key] ?? "", key);
      return !Number.isFinite(number) || number <= 0 || (key === "quantity" && !Number.isSafeInteger(number));
    });
    inputs[invalid]?.focus();
    return false;
  }
  let savedId;
  try {
    const assets = [...loadAssets()];
    const index = assets.findIndex(item => item.id === editingId);
    if (editingId && index < 0) {
      notify("Không tìm thấy dòng đang sửa. Hãy hủy sửa rồi mở lại danh sách.", "error");
      return false;
    }
    const record = { ...assets[index], ...asset, id: editingId ?? newId() };
    savedId = record.id;
    if (record.kind !== "title") record.review_status = "confirmed";
    if (index < 0) {
      const added = title && asset.kind !== "title"
        ? [{ mode, kind: "title", name: title, id: newId() }, record] : [record];
      const place = assets.findIndex(item => item.id === insertBeforeId);
      assets.splice(place < 0 ? assets.length : place, 0, ...added);
    }
    else assets[index] = record;
    if (activeHousehold) {
      const next = {
        ...activeHousehold,
        [mode]: assets,
        draft: { ...householdDraft(), editingId: null, insertBeforeId: null, fields: {} },
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(householdPrefix + next.id, JSON.stringify(next));
      activeHousehold = next;
    } else localStorage.setItem(storageKeys[mode], JSON.stringify(assets));
  } catch {
    notify("Không lưu được vào trình duyệt. Dữ liệu vẫn còn trong các ô nhập.", "error");
    return false;
  }
  const edited = Boolean(editingId);
  editingId = null;
  insertBeforeId = null;
  hideKeypad();
  form.reset();
  persistHousehold();
  renderForm();
  renderAssets();
  notify((edited ? "Đã lưu chỉnh sửa cho " : "Đã lưu ") + asset.name + ".");
  if (edited) find("saved-title").focus({ preventScroll: true });
  revealAsset(savedId);
  return true;
}

function allowNewDraft() {
  if (editingId || hasDraft()) {
    notify("Hãy lưu hoặc bỏ bản nháp đang nhập trước.", "error");
    return false;
  }
  return true;
}

function assetFields(asset) {
  const empty = { title: "", name: "", spec: "", diameter: "", height: "", quantity: "" };
  if (asset.kind === "title") return { ...empty, title: asset.name };
  if (asset.mode === "house") return { ...empty, name: asset.name, spec: asset.spec };
  return {
    ...empty, name: asset.name, diameter: displayNumber(asset.diameterCm),
    height: displayNumber(asset.heightM), quantity: displayNumber(asset.quantity),
  };
}

// An opened row that has not been changed can be left without losing anything.
function editIsUnchanged() {
  const asset = editingId && loadAssets().find(item => item.id === editingId);
  if (!asset) return false;
  const saved = assetFields(asset);
  return Object.entries(currentFields()).every(([key, value]) =>
    value.trim() === String(saved[key] ?? "").replace(/\r\n?/gu, "\n").trim());
}

function editAsset(asset) {
  if (!editIsUnchanged() && !allowNewDraft()) return;
  if (recognition) releaseMic();
  mode = asset.mode;
  insertBeforeId = null;
  editingId = asset.id;
  editingTitle = asset.kind === "title";
  for (const [key, value] of Object.entries(assetFields(asset))) inputs[key].value = value ?? "";
  renderForm();
  notify("Đang sửa " + asset.name + ".");
  markActiveRow();
  inputs[editingTitle ? "title" : "name"].focus({ preventScroll: true });
  hideNameSuggestions(); // Keep the loaded values visible until the name is typed in.
  form.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
  persistHousehold();
}

// Text already typed for a new row is kept; it only moves to the chosen place.
function insertAbove(asset) {
  if (editingId) {
    if (!editIsUnchanged() && !allowNewDraft()) return;
    editingId = null;
    form.reset();
  }
  if (recognition) releaseMic();
  hideKeypad();
  insertBeforeId = asset.id;
  renderForm();
  notify("Dòng mới sẽ thêm phía trên " + asset.name + ".");
  markActiveRow();
  inputs.name.focus({ preventScroll: true });
  hideNameSuggestions();
  form.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
  persistHousehold();
}

function fieldLabel(field) {
  if (field === "name") return mode === "tree" ? "tên cây" : "tên tài sản";
  return fieldLabels[field];
}

function releaseMic() {
  const mic = recognition;
  recognition = null;
  capture = null;
  clearTimeout(micTimer);
  if (mic) mic.abort();
  renderForm();
  persistHousehold();
}

function setSpeechTarget(field) {
  const firstInterim = capture.results.findIndex(result => !result.final);
  const offset = firstInterim === -1 ? capture.results.length : firstInterim;
  capture.target = {
    field, base: inputs[field].value, offset,
    previous: capture.results.slice(offset).map(result => result.text),
    heard: false,
  };
}

// Browsers resend earlier phrases and can revise the unfinished phrase at the boundary.
function speechAfterBoundary(text, previous) {
  if (!previous) return text;
  const words = value => [...value.normalize("NFC").matchAll(/\p{N}+(?:[.,]\p{N}+)?|\p{L}+|[()+*/−%-]/gu)];
  const before = words(previous);
  const after = words(text);
  if (!before.length || !before.every((word, i) =>
    word[0].toLocaleLowerCase("vi") === after[i]?.[0].toLocaleLowerCase("vi"))) return "";
  const last = after[before.length - 1];
  return text.normalize("NFC").slice(last.index + last[0].length).replace(/^[\s,.!?;:]+/u, "");
}

function spokenValue(target, phrases) {
  const { field, base } = target;
  const words = phrases.join(" ").replace(/[.!?;:…]+$/u, "");
  if (field === "spec") return formatHouseSpec([base, words].filter(Boolean).join(" ")).text;
  if (field === "title") return formatTitle([base, words].filter(Boolean).join(" "));
  if (field === "name") return [base, words].filter(Boolean).join(" ");
  // A new measurement replaces the old one. Try the complete phrase before
  // trying the latest chunk, so a decimal split across results stays together.
  for (const attempt of [words, phrases.at(-1)]) {
    const number = readNumber(attempt, field);
    if (Number.isFinite(number)) return displayNumber(number);
  }
  return "";
}

function watchMic() {
  clearTimeout(micTimer);
  const session = capture;
  micTimer = setTimeout(() => {
    if (capture !== session) return;
    const message = session.target.heard
      ? "Micro đã dừng sau một lúc không có kết quả mới. Chạm ô để đọc tiếp."
      : "Chưa có kết quả nhận giọng nói. Chạm lại ô hoặc chọn Dùng mic bàn phím.";
    releaseMic();
    notify(message, session.target.heard ? "" : "error");
  }, 9000);
}

function receiveSpeech(event) {
  const { target } = capture;
  const results = Array.from(event.results, result => ({
    text: result[0]?.transcript.trim() ?? "", final: result.isFinal,
  }));
  capture.results = results;
  target.previous.length = Math.min(target.previous.length, Math.max(0, results.length - target.offset));
  const fresh = results.slice(target.offset).map((result, index) => ({
    ...result, text: speechAfterBoundary(result.text, target.previous[index]),
  })).filter(result => result.text);
  if (!fresh.length) return;
  target.heard = true;
  watchMic();
  const value = spokenValue(target, fresh.map(result => result.text));
  if (!value) {
    if (fresh.at(-1).final) {
      notify("Đã nghe nhưng chưa hiểu " + fieldLabel(target.field) + ". Hãy đọc lại hoặc nhập bằng tay.", "error");
      // A rejected measurement must not contaminate the next attempt in this field.
      if (!["name", "title", "spec"].includes(target.field)) setSpeechTarget(target.field);
    }
    return;
  }
  const input = inputs[target.field];
  if (input.value !== value) {
    input.value = value;
    if (target.field === "name") renderNameSuggestions();
    renderForm();
    persistHousehold();
  }
  notify("Đang nghe ô " + fieldLabel(target.field) + "…");
}

function openMic() {
  const mic = new SpeechRecognition();
  mic.lang = "vi-VN";
  mic.continuous = true;
  mic.interimResults = true;
  recognition = mic;
  mic.onstart = mic.onaudiostart = () => {
    if (recognition !== mic) return;
    capture.started = true;
    notify("Đang nghe ô " + fieldLabel(capture.target.field) + "…");
  };
  mic.onresult = event => {
    if (recognition !== mic) return;
    capture.started = true;
    receiveSpeech(event);
  };
  mic.onerror = event => {
    if (recognition !== mic) return;
    releaseMic();
    notify(microphoneErrors[event.error] ?? "Micro bị gián đoạn. Chạm lại ô để thử.", "error");
  };
  mic.onend = () => {
    if (recognition !== mic) return;
    const heard = capture.target.heard;
    clearTimeout(micTimer);
    recognition = null;
    capture = null;
    renderForm();
    persistHousehold();
    notify(heard ? "Đã dừng micro. Chạm ô để đọc tiếp."
      : "Phiên nghe kết thúc mà chưa có kết quả. Chạm lại ô để thử.", heard ? "" : "error");
  };
  renderForm();
  notify("Đang mở micro…");
  watchMic();
  try { mic.start(); }
  catch {
    clearTimeout(micTimer);
    recognition = null;
    capture = null;
    renderForm();
    notify("Không mở được micro. Hãy thử lại.", "error");
  }
}

function listenToField(field) {
  if (!window.isSecureContext || !SpeechRecognition) {
    notify("Trình duyệt chưa hỗ trợ micro trên trang này.", "error");
    return;
  }
  if (recognition) {
    if (capture.target.field !== field) {
      setSpeechTarget(field);
      watchMic();
      notify((capture.started ? "Đang nghe ô " + fieldLabel(field) : "Đang mở micro") + "…");
    }
    return;
  }
  capture = { results: [], started: false };
  setSpeechTarget(field);
  openMic();
}

stop.addEventListener("click", () => {
  releaseMic();
  notify("Đã dừng micro. Nội dung trong ô được tự lưu.");
});

function renderKeyboardPreference() {
  keyboardDictation.setAttribute("aria-pressed", String(useKeyboardDictation));
  keyboardDictation.textContent = useKeyboardDictation ? "Chuyển sang mic web" : "Bàn phím iPhone";
}

function hideKeypad() {
  keypadField = null;
  mathKeys.hidden = true;
}

function showKeypad(key) {
  if (!numericFields.has(key) || deviceKeyboard.open) {
    hideKeypad();
    return;
  }
  keypadField = key;
  mathKeys.hidden = false;
  for (const button of mathKeys.querySelectorAll("[data-key]")) {
    const character = button.dataset.key;
    button.disabled = (key !== "spec" && "x/+-()".includes(character))
      || (key === "quantity" && character === ",");
  }
}

// Scroll to the end of the page so every key shows. On a short screen, stop while the field
// being typed in is still visible.
function scrollToKeypad() {
  if (!keypadField) return;
  const fieldTop = window.scrollY + inputs[keypadField].closest("label").getBoundingClientRect().top - 8;
  const top = Math.round(Math.min(document.documentElement.scrollHeight - window.innerHeight, fieldTop));
  if (top === revealTop || Math.abs(top - window.scrollY) <= 1) return;
  revealTop = top;
  window.scrollTo({ top, behavior: scrollBehavior() });
}

function stopReveal() {
  clearTimeout(revealTimer);
  revealTop = null;
}

// The iPhone may still move the page itself, for example while its own keyboard closes. Check
// the position once more, but only after the page stands still, so one scroll never cuts another.
function settleKeypad(lastY) {
  if (window.scrollY !== lastY) {
    revealTimer = setTimeout(settleKeypad, 100, window.scrollY);
    return;
  }
  revealTop = null;
  scrollToKeypad();
  revealTop = null;
}

function revealKeypad() {
  clearTimeout(revealTimer);
  scrollToKeypad();
  revealTimer = setTimeout(settleKeypad, 350);
}
renderKeyboardPreference();
keyboardDictation.addEventListener("click", () => {
  normalizeKeyboardValue("spec");
  useKeyboardDictation = !useKeyboardDictation;
  renderKeyboardPreference();
  releaseMic();
  notify();
});

function keyboardExpression(text) {
  const cleaned = text.trim().replace(/[.!?;:…]+$/u, "");
  const expression = formatHouseSpec(cleaned);
  return expression.complete ? expression.text : normalizeMathSymbols(text);
}

function renderSpecPreview() {
  const source = inputs.spec.value;
  const preview = keyboardExpression(source).trim();
  specPreview.hidden = mode !== "house";
  specPreview.textContent = "Phép tính: " + (preview || "—");
}

function normalizeKeyboardValue(field) {
  const input = inputs[field];
  if (!useKeyboardDictation || !input.value.trim()) return;
  if (field === "spec") {
    if (input.value.trim() === editedSpec()) return;
    input.value = keyboardExpression(input.value);
  } else if (numericFields.has(field)) {
    const number = readNumber(input.value, field);
    if (Number.isFinite(number)) input.value = displayNumber(number);
  }
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    if (button.dataset.mode === mode || !allowNewDraft()) return;
    if (recognition) releaseMic();
    mode = button.dataset.mode;
    insertBeforeId = null;
    hideNameSuggestions();
    renderForm();
    hideKeypad();
    renderAssets();
    list.scrollTop = 0;
    persistHousehold();
    notify();
  });
}
form.addEventListener("input", event => {
  if (capture && event.target === inputs[capture.target.field]) {
    setSpeechTarget(capture.target.field);
  }
  if (event.target === inputs.name) renderNameSuggestions();
  persistHousehold();
  renderForm();
});
for (const [key, input] of Object.entries(inputs)) {
  input.addEventListener("focus", () => {
    showKeypad(key);
    // While the field is being pressed, wait for the click: moving the page now could lose it.
    if (!pressedKeypad && !input.matches(":active")) revealKeypad();
  });
  input.addEventListener("click", () => {
    if (key === "spec") {
      const now = performance.now();
      specTaps = now - lastSpecTap <= 700 ? specTaps + 1 : 1;
      lastSpecTap = now;
      if (specTaps === 3) {
        specTaps = 0;
        openDeviceKeyboard(key);
        return;
      }
    }
    showKeypad(key);
    if (!useKeyboardDictation) listenToField(key);
    revealKeypad();
  });
  input.addEventListener("blur", event => {
    if (key === "spec") specTaps = 0;
    if (!useKeyboardDictation || (pressedKeypad && !event.relatedTarget)) return;
    normalizeKeyboardValue(key);
    if (key === "spec") renderSpecPreview();
    persistHousehold();
  });
}
form.addEventListener("focusout", event => {
  if (pressedKeypad && !event.relatedTarget) return;
  // Hiding the keypad between two number fields would shorten the page and make it jump.
  if (numericFields.has(event.relatedTarget?.id)) return;
  if (!mathKeys.contains(event.relatedTarget) && event.relatedTarget !== save && event.relatedTarget !== cancel) {
    hideKeypad();
  }
});
for (const button of [save, cancel]) {
  button.addEventListener("pointerdown", event => {
    if (keypadField) event.preventDefault();
  });
}
// On iPhone a touch can start in the gap beside a key and still click that key, and the field
// can lose focus before the click arrives. Pressing anywhere on the keypad must keep it open.
for (const type of ["pointerdown", "mousedown"]) {
  document.addEventListener(type, event => {
    stopReveal();
    if (type === "pointerdown") touching = event.pointerType !== "mouse";
    pressedKeypad = mathKeys.contains(event.target);
    if (pressedKeypad) event.preventDefault();
  }, true);
}
// When a tap focuses a field, the iPhone scrolls to center it, on top of the scroll in
// revealKeypad(). Focusing it here with preventScroll leaves only that one scroll.
form.addEventListener("mousedown", event => {
  const field = event.target.closest("label")?.control;
  if (!touching || !numericFields.has(field?.id) || field === document.activeElement) return;
  event.preventDefault();
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
});
function openDeviceKeyboard(key) {
  if (deviceKeyboard.open) return;
  releaseMic();
  useKeyboardDictation = true;
  renderKeyboardPreference();
  deviceField = key;
  deviceInput.value = inputs[key].value;
  find("device-keyboard-title").textContent = fieldLabel(key);
  deviceKeyboard.returnValue = "cancel";
  hideKeypad();
  deviceKeyboard.showModal();
  deviceInput.focus();
  deviceInput.setSelectionRange(deviceInput.value.length, deviceInput.value.length);
}
deviceKeyboard.addEventListener("close", () => {
  const key = deviceField;
  deviceField = null;
  if (!key || deviceKeyboard.returnValue !== "apply") return;
  inputs[key].value = deviceInput.value;
  normalizeKeyboardValue(key);
  persistHousehold();
  renderForm();
});
numberDictation.addEventListener("click", () => {
  if (keypadField) openDeviceKeyboard(keypadField);
});
mathKeys.addEventListener("click", event => {
  const button = event.target.closest("[data-key]");
  if (!button || button.disabled || !keypadField) return;
  const key = button.dataset.key;
  const field = inputs[keypadField];
  let start = field.selectionStart;
  let end = field.selectionEnd;
  if (key === "clear") {
    start = 0;
    end = field.value.length;
  }
  if (key === "backspace" && start === end) start = Math.max(0, start - 1);
  field.focus({ preventScroll: true });
  field.setRangeText(key === "backspace" || key === "clear" ? "" : key, start, end, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
form.addEventListener("submit", event => {
  event.preventDefault();
  for (const field of Object.keys(inputs)) normalizeKeyboardValue(field);
  releaseMic();
  saveAsset();
});
cancel.addEventListener("click", () => {
  const edited = Boolean(editingId);
  const inserting = Boolean(insertBeforeId);
  if (recognition) releaseMic();
  editingId = null;
  insertBeforeId = null;
  hideKeypad();
  form.reset();
  renderForm();
  persistHousehold();
  notify(edited ? "Đã hủy chỉnh sửa." : inserting ? "Đã hủy thêm dòng." : "Đã xóa nội dung đang nhập.");
  markActiveRow();
  if (edited || inserting) find("saved-title").focus();
});
window.addEventListener("storage", event => {
  if (event.key === catalogPreferenceKey || event.key === null) {
    catalogSuggestions.checked = event.newValue !== "off";
    renderNameSuggestions();
  }
  if (event.key === storageKeys[mode] || event.key === storageKey || event.key === null) renderAssets();
});

function filePayload() {
  return JSON.stringify({
    ...activeHousehold,
    format: "gpmb-field-v1",
    id: activeHousehold.id,
    name: activeHousehold.name,
    house: activeHousehold.house,
    tree: activeHousehold.tree,
    updatedAt: activeHousehold.updatedAt,
    draft: householdDraft(),
  }, null, 2);
}

function exportFile() {
  if (!activeHousehold) return;
  persistHousehold();
  download(filePayload(), "GPMB-" + activeHousehold.name.replace(/[^\p{L}\p{N}-]+/gu, "-") + ".json");
}

function download(payload, filename) {
  const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  notify("Đã tạo file hồ sơ. Hãy lưu vào Files trên iPhone hoặc thư mục Tải xuống.");
}

function activateHousehold(record) {
  releaseMic();
  hideKeypad();
  activeHousehold = record;
  mode = record.draft?.mode === "tree" ? "tree" : "house";
  editingId = record[mode].some(item => item.id === record.draft?.editingId) ? record.draft.editingId : null;
  insertBeforeId = !editingId && record[mode].some(item => item.id === record.draft?.insertBeforeId)
    ? record.draft.insertBeforeId : null;
  editingTitle = Boolean(editingId && record[mode].find(item => item.id === editingId)?.kind === "title");
  form.reset();
  for (const [key, value] of Object.entries(record.draft?.fields ?? {})) {
    if (Object.hasOwn(inputs, key) && typeof value === "string") inputs[key].value = value;
  }
  find("household-name").value = record.name;
  persistHousehold();
  renderHousehold();
}

find("new-household").addEventListener("click", () => {
  const name = find("household-name").value.trim();
  if (!name) {
    find("household-name").focus();
    notify("Hãy nhập tên hộ.", "error");
    return;
  }
  const record = {
    format: "gpmb-field-v1", id: newId(), name, house: [], tree: [],
    draft: { mode: "house", fields: {} },
    updatedAt: new Date().toISOString(),
  };
  try {
    const legacy = ["house", "tree"].map(kind => {
      const rows = JSON.parse(localStorage.getItem(storageKeys[kind])
        ?? localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(rows) ? rows.filter(item => item?.mode === kind) : [];
    });
    // Search the raw text so that an unreadable household still counts.
    const stored = Object.keys(localStorage)
      .filter(key => key.startsWith(householdPrefix) || key.startsWith(trashPrefix))
      .map(key => localStorage.getItem(key));
    const imported = legacy.flat().some(row =>
      stored.some(text => text.includes('"id":' + JSON.stringify(row.id))));
    if (!imported && legacy.some(rows => rows.length)
        && window.confirm("Đưa dữ liệu Nhà và Cây đã nhập trên thiết bị này vào hồ sơ hộ mới?")) {
      [record.house, record.tree] = legacy;
    }
  } catch {
    notify("Chưa đọc được dữ liệu cũ. Hãy mở bản sao JSON để chuyển hồ sơ.", "error");
    return;
  }
  activateHousehold(record);
  exportFile();
});

find("update-file").addEventListener("click", exportFile);
find("export-pdf").addEventListener("click", () => {
  if (!activeHousehold) return;
  releaseMic();
  persistHousehold();
  openHouseholdReport(activeHousehold);
});
find("open-file").addEventListener("click", () => find("file-input").click());
find("file-input").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const records = readBackup(JSON.parse(await file.text()));
    if (activeHousehold && !persistHousehold()) {
      notify("Hãy bấm Lưu File cho hộ hiện tại trước khi mở hồ sơ khác.", "error");
      return;
    }
    const existing = records.filter(record => localStorage.getItem(householdPrefix + record.id)
      || localStorage.getItem(trashPrefix + record.id) || retainedProfiles.has(record.id));
    if (existing.length && !window.confirm("File sẽ thay " + existing.length
      + " hồ sơ cùng mã đang lưu. Bạn muốn tiếp tục?")) return;
    for (const record of records) {
      localStorage.setItem(householdPrefix + record.id, JSON.stringify(record));
      localStorage.removeItem(trashPrefix + record.id);
    }
    activeHousehold = null;
    if (records.length === 1) activateHousehold(records[0]);
    else renderHousehold();
    notify("Đã nhập " + records.length + " hồ sơ.");
  } catch {
    notify("File hồ sơ không hợp lệ hoặc không đọc được.", "error");
  } finally {
    event.target.value = "";
  }
});
function confirmHousehold(message) {
  const dialog = find("household-confirm");
  if (typeof dialog.showModal !== "function") return Promise.resolve(window.confirm(message));
  find("confirm-message").textContent = message;
  dialog.returnValue = "no";
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
    dialog.showModal();
  });
}

function finishHousehold() {
  activeHousehold = null;
  localStorage.removeItem(activeKey);
  form.reset();
  hideKeypad();
  find("household-name").value = "";
  renderHousehold();
}

find("close-household").addEventListener("click", async () => {
  if (!activeHousehold || !await confirmHousehold("Bạn có muốn đóng hồ sơ “" + activeHousehold.name + "”?")) return;
  releaseMic();
  if (!persistHousehold()) {
    notify("Chưa tự lưu được. Hãy bấm Lưu File để giữ một bản sao.", "error");
    return;
  }
  finishHousehold();
  notify("Đã đóng hồ sơ. Bạn có thể mở lại từ danh sách.");
});

find("trash-household").addEventListener("click", async () => {
  const record = activeHousehold;
  if (!record || !await confirmHousehold("Chuyển hồ sơ “" + record.name
    + "” vào Hồ sơ đã xóa? Bạn có thể khôi phục sau.")) return;
  releaseMic();
  try {
    localStorage.setItem(trashPrefix + record.id, JSON.stringify(record));
    finishHousehold();
    notify("Đã chuyển hồ sơ vào Hồ sơ đã xóa.");
  } catch {
    notify("Chưa chuyển được hồ sơ vào Hồ sơ đã xóa.", "error");
  }
});

const savedHouseholds = find("saved-households");
function readProfile(key) {
  try {
    return readBackup({ ...JSON.parse(localStorage.getItem(key)), format: "gpmb-field-v1" })[0];
  } catch {
    return null;
  }
}

// One damaged household must not hide the others, so it is counted instead of thrown.
function savedProfiles() {
  const inTrash = id => localStorage.getItem(trashPrefix + id) !== null;
  const profiles = new Map(retainedProfiles);
  let unreadable = 0;
  for (const key of Object.keys(localStorage).filter(key => key.startsWith(householdPrefix))) {
    if (inTrash(key.slice(householdPrefix.length))) continue;
    const record = readProfile(key);
    if (record) profiles.set(record.id, record);
    else unreadable += 1;
  }
  return { records: [...profiles.values()].filter(record => !inTrash(record.id)), unreadable };
}

function renderTrash() {
  const list = find("trash-list");
  list.replaceChildren();
  let unreadable = 0;
  for (const key of Object.keys(localStorage).filter(key => key.startsWith(trashPrefix))) {
    const record = readProfile(key);
    if (!record) {
      unreadable += 1;
      continue;
    }
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = record.name + " ";
    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "text-button";
    restore.textContent = "Khôi phục";
    restore.setAttribute("aria-label", "Khôi phục " + record.name);
    restore.addEventListener("click", () => {
      try {
        localStorage.setItem(householdPrefix + record.id, JSON.stringify(record));
        localStorage.removeItem(key);
        renderSavedHouseholds();
        notify("Đã khôi phục hồ sơ " + record.name + ".");
      } catch {
        notify("Chưa khôi phục được hồ sơ.", "error");
      }
    });
    item.append(name, restore);
    list.append(item);
  }
  find("trash").hidden = !list.childElementCount || Boolean(activeHousehold);
  return unreadable;
}

function renderSavedHouseholds() {
  savedHouseholds.replaceChildren(new Option("Chọn hồ sơ", ""));
  const warning = find("unreadable-households");
  warning.hidden = true;
  try {
    const { records, unreadable } = savedProfiles();
    for (const record of records) savedHouseholds.add(new Option(record.name, record.id));
    const damaged = unreadable + renderTrash();
    warning.hidden = !damaged;
    warning.textContent = "Có " + damaged + " hồ sơ không đọc được. Dữ liệu gốc vẫn được giữ trên máy. "
      + "Nếu có bản sao JSON, hãy chọn Mở file đã lưu để khôi phục.";
  } catch {
    // Storage itself is unavailable; households can still be opened from JSON.
  }
  savedHouseholds.value = activeHousehold?.id ?? "";
  const empty = savedHouseholds.options.length < 2;
  find("saved-households-label").hidden = empty;
  find("no-households").hidden = !empty;
}
savedHouseholds.addEventListener("change", () => {
  if (!savedHouseholds.value) return;
  try {
    if (activeHousehold && !persistHousehold()) throw new Error("Unsaved household");
    const record = JSON.parse(localStorage.getItem(householdPrefix + savedHouseholds.value))
      ?? retainedProfiles.get(savedHouseholds.value);
    const [validated] = readBackup({ ...record, format: "gpmb-field-v1" });
    activateHousehold(validated);
    notify();
  } catch {
    renderSavedHouseholds();
    notify("Chưa thể mở hồ sơ. Hãy kiểm tra bản sao JSON.", "error");
  }
});

function commitRows(rows, draft = householdDraft()) {
  if (!activeHousehold) return false;
  try {
    const next = { ...activeHousehold, [mode]: rows, draft, updatedAt: new Date().toISOString() };
    localStorage.setItem(householdPrefix + next.id, JSON.stringify(next));
    activeHousehold = next;
    return true;
  } catch {
    notify("Không lưu được vào trình duyệt. Nội dung đang nhập vẫn còn.", "error");
    return false;
  }
}

renderHousehold();
readLegacyProfiles().then(records => {
  retainedProfiles = new Map(records.map(record => [record.id, record]));
  renderSavedHouseholds();
}).catch(() => {
  notify("Chưa đọc được một số hồ sơ trên thiết bị. Bạn có thể chọn Mở file đã lưu để nhập bản JSON.", "error");
});
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

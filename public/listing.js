const root = document.querySelector("[data-listing-id]");
const listingId = root.dataset.listingId;
const mode = root.dataset.mode;
const sessionKey = "inshi-fuda-session";
const sessionId = () => {
  let value = localStorage.getItem(sessionKey) ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(value)) {
    value = crypto.randomUUID();
    localStorage.setItem(sessionKey, value);
  }
  return value;
};
const managerKey = () => new URLSearchParams(location.hash.slice(1)).get("key") ?? "";
const headers = (manage = false) => ({
  "content-type": "application/json",
  "x-inshi-key": manage ? managerKey() : "",
  "x-inshi-session": sessionId(),
});
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== "") node.textContent = String(text);
  return node;
};
const addFact = (container, tone, label, value, stars) => {
  if (!value || value === "なし") return;
  const node = element("div", `detail-factor ${tone}`);
  node.append(
    element("i", "", label),
    element("b", "", value),
    element("small", "", stars ? `★${stars}` : ""),
  );
  container.append(node);
};
const request = async (path, method = "POST", body = {}, manage = false) => {
  const options =
    method === "GET"
      ? { headers: headers(manage), method }
      : { body: JSON.stringify(body), headers: headers(manage), method };
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "request_failed");
  return data;
};

const render = (listing) => {
  root.replaceChildren();
  const head = element("section", "listing-head");
  const beacon = element("span", "purpose-beacon");
  beacon.append(element("i"), element("b", "", listing.purposeLabel));
  const title = element("div");
  title.append(
    element("p", "eyebrow", `${listing.contextLabel} · あと${listing.daysRemaining}日`),
    element("h1", "", listing.representative || "公開中の因子札"),
    element("p", "", `${listing.distanceLabel} · ${listing.strategyLabel}`),
  );
  head.append(beacon, title);
  const consoleNode = element("section", "detail-console");
  const id = element("div", "detail-id");
  for (const digit of listing.trainerId) id.append(element("i", "", digit));
  const copy = element("button", "primary", "9桁をコピー");
  copy.type = "button";
  copy.dataset.action = "copy";
  const factors = element("div", "detail-factors");
  addFact(factors, "blue", "青", listing.blueLabel, listing.blueStars);
  addFact(factors, "red", "赤", listing.redLabel, listing.redStars);
  addFact(factors, "green", "固", listing.uniqueFactor, listing.uniqueStars);
  addFact(factors, "white", "白", listing.whiteFactors, 0);
  if (!factors.children.length) factors.append(element("p", "muted", "因子の指定なし"));
  consoleNode.append(id, copy, factors);
  if (listing.supportName)
    consoleNode.append(
      element(
        "div",
        "support-slot",
        `${listing.supportName}${listing.supportStage ? ` · ${listing.supportStage === 4 ? "完凸" : `${listing.supportStage}凸`}` : ""}`,
      ),
    );
  if (listing.note) consoleNode.append(element("p", "detail-note", listing.note));
  const actions = element("section", "public-actions");
  const followed = element("button", "secondary", `フォローできた · ${listing.followedCount}`);
  followed.type = "button";
  followed.dataset.action = "followed";
  const full = element("button", "secondary", `枠が埋まっていた · ${listing.fullCount}`);
  full.type = "button";
  full.dataset.action = "full";
  const report = element("button", "text-button danger", "問題を通報");
  report.type = "button";
  report.dataset.action = "report";
  const message = element("p", "form-message");
  message.dataset.message = "";
  actions.append(followed, full, report, message);
  root.append(head, consoleNode, actions);
  if (mode === "manage") root.append(makeManager(listing));
  root.append(
    element(
      "p",
      "listing-disclaimer",
      "掲載内容は自己申告です。ゲーム内表示と公式案内を優先し、フォロー操作はゲーム内で行ってください。",
    ),
  );
};

const makeManager = (listing) => {
  const section = element("section", "manager-console");
  section.append(
    element("p", "eyebrow", "OWNER CONTROL"),
    element("h2", "", "この札を管理"),
    element("p", "capability-note", "このURLを持つ人だけが状態変更・延長・削除できます。"),
  );
  const actions = element("div", "manager-actions");
  const status = element("select");
  status.dataset.managerStatus = "";
  for (const [value, label] of [
    ["active", "公開中"],
    ["full", "満枠"],
    ["closed", "終了"],
  ]) {
    const option = element("option", "", label);
    option.value = value;
    option.selected = listing.status === value;
    status.append(option);
  }
  const update = element("button", "secondary", "状態を更新");
  update.type = "button";
  update.dataset.manageAction = "status";
  const extend = element("button", "secondary", listing.extensions ? "延長済み" : "7日延長");
  extend.type = "button";
  extend.dataset.manageAction = "extend";
  extend.disabled = Boolean(listing.extensions);
  const remove = element("button", "text-button danger", "札を削除");
  remove.type = "button";
  remove.dataset.manageAction = "delete";
  actions.append(status, update, extend, remove);
  section.append(actions);
  return section;
};

root.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const message = root.querySelector("[data-message]");
  button.disabled = true;
  try {
    if (button.dataset.action === "copy") {
      const data = await request(`/api/listings/${listingId}/copy`);
      await navigator.clipboard.writeText(data.trainerId);
      button.textContent = "コピーしました";
    } else if (button.dataset.action === "followed" || button.dataset.action === "full") {
      await request(`/api/listings/${listingId}/${button.dataset.action}`);
      message.textContent =
        button.dataset.action === "followed"
          ? "フォロー確認を記録しました。"
          : "満枠の情報を記録しました。";
      button.textContent = "記録しました";
    } else if (button.dataset.action === "report") {
      await request(`/api/listings/${listingId}/report`, "POST", { reason: "unsafe" });
      message.textContent = "通報を受け付けました。";
      button.textContent = "通報済み";
    } else if (button.dataset.manageAction === "status") {
      const status = root.querySelector("[data-manager-status]").value;
      await request(`/api/listings/${listingId}/manage`, "PATCH", { status }, true);
      location.reload();
    } else if (button.dataset.manageAction === "extend") {
      await request(`/api/listings/${listingId}/manage`, "PATCH", { extend: true }, true);
      location.reload();
    } else if (button.dataset.manageAction === "delete") {
      if (!confirm("この札を削除しますか？元に戻せません。")) {
        button.disabled = false;
        return;
      }
      await request(`/api/listings/${listingId}`, "DELETE", {}, true);
      location.replace("/board");
    }
  } catch {
    message.textContent = "操作できませんでした。時間を置いてお試しください。";
    button.disabled = false;
  }
});

request(`/api/listings/${listingId}${mode === "manage" ? "/manage" : ""}`, "GET", {}, mode)
  .then(render)
  .catch(() => {
    root.replaceChildren(element("section", "not-found"));
    const box = root.firstElementChild;
    box.append(element("div", "empty-symbol", "○—○—○"), element("h1", "", "札が見つかりません"));
    const link = element("a", "primary", "公開盤へ戻る");
    link.href = "/board";
    box.append(link);
  });

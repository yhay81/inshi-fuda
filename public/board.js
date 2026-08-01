const sessionKey = "inshi-fuda-session";
const sessionId = () => {
  let value = localStorage.getItem(sessionKey) ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(value)) {
    value = crypto.randomUUID();
    localStorage.setItem(sessionKey, value);
  }
  return value;
};
const headers = () => ({ "content-type": "application/json", "x-inshi-session": sessionId() });
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== "") node.textContent = String(text);
  return node;
};
const addFact = (container, tone, label, value, stars) => {
  if (!value || value === "なし") return;
  const fact = element("span", `factor-chip ${tone}`);
  fact.append(element("i", "", label), element("b", "", value));
  if (stars) fact.append(element("small", "", `★${stars}`));
  container.append(fact);
};
const results = document.querySelector("[data-board-results]");
const count = document.querySelector("[data-board-count]");
const form = document.querySelector("[data-board-filter]");

const makeCard = (listing) => {
  const card = element("article", "listing-card");
  const top = element("div", "card-status");
  top.append(
    element("span", "", `${listing.purposeLabel} · ${listing.contextLabel}`),
    element("b", "", `あと${listing.daysRemaining}日`),
  );
  const id = element("div", "mini-id");
  for (const digit of listing.trainerId) id.append(element("i", "", digit));
  const factors = element("div", "factor-chips");
  addFact(factors, "blue", "青", listing.blueLabel, listing.blueStars);
  addFact(factors, "red", "赤", listing.redLabel, listing.redStars);
  addFact(factors, "green", "固", listing.uniqueFactor, listing.uniqueStars);
  if (listing.whiteFactors) addFact(factors, "white", "白", listing.whiteFactors, 0);
  const tags = element("div", "tag-row");
  tags.append(
    element("span", "", listing.distanceLabel),
    element("span", "", listing.strategyLabel),
  );
  if (listing.representative) tags.append(element("span", "", listing.representative));
  if (listing.supportName)
    tags.append(
      element(
        "span",
        "support-tag",
        `${listing.supportName}${listing.supportStage ? ` · ${listing.supportStage === 4 ? "完凸" : `${listing.supportStage}凸`}` : ""}`,
      ),
    );
  const actions = element("div", "card-actions");
  const copy = element("button", "copy-id", "9桁をコピー");
  copy.type = "button";
  copy.dataset.copyId = listing.id;
  const detail = element("a", "", "詳しく見る");
  detail.href = `/f/${listing.id}`;
  actions.append(copy, detail);
  card.append(top, id, factors, tags);
  if (listing.note) card.append(element("p", "card-note", listing.note));
  card.append(element("p", "card-proof", `フォロー確認 ${listing.followedCount}`), actions);
  return card;
};

const load = async (recordFilter = false) => {
  count.textContent = "札を読み込んでいます";
  const search = new URLSearchParams();
  for (const [key, value] of new FormData(form).entries())
    if (typeof value === "string" && value) search.set(key, value);
  try {
    const response = await fetch(`/api/listings?${search}`);
    const body = await response.json();
    if (!response.ok) throw new Error("request_failed");
    results.replaceChildren();
    for (const listing of body.listings) results.append(makeCard(listing));
    if (!body.listings.length) {
      const empty = element("div", "empty-board");
      empty.append(
        element("div", "empty-symbol", "○—○—○"),
        element("p", "", "条件に合う札はまだありません"),
      );
      results.append(empty);
    }
    count.textContent = `${body.listings.length}枚の札`;
    history.replaceState(null, "", search.size ? `/board?${search}` : "/board");
    if (recordFilter && search.size) {
      fetch("/api/telemetry", {
        body: JSON.stringify({ name: "board_filtered" }),
        headers: headers(),
        method: "POST",
      }).catch(() => undefined);
    }
  } catch {
    count.textContent = "札を読み込めませんでした。時間を置いてお試しください。";
  }
};

for (const [key, value] of new URLSearchParams(location.search)) {
  const field = form.elements.namedItem(key);
  if (field instanceof HTMLSelectElement) field.value = value;
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  void load(true);
});
results.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-id]");
  if (!button) return;
  button.disabled = true;
  try {
    const response = await fetch(`/api/listings/${button.dataset.copyId}/copy`, {
      body: "{}",
      headers: headers(),
      method: "POST",
    });
    const body = await response.json();
    if (!response.ok) throw new Error("copy_failed");
    await navigator.clipboard.writeText(body.trainerId);
    button.textContent = "コピーしました";
  } catch {
    button.textContent = "コピーできませんでした";
    button.disabled = false;
  }
});
void load(false);

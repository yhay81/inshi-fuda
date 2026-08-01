const sessionKey = "inshi-fuda-session";
const firstSeenKey = "inshi-fuda-first-seen";

const sessionId = () => {
  let value = localStorage.getItem(sessionKey) ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(value)) {
    value = crypto.randomUUID();
    localStorage.setItem(sessionKey, value);
  }
  return value;
};

const headers = () => ({
  "content-type": "application/json",
  "x-inshi-session": sessionId(),
});

const telemetry = (name) =>
  fetch("/api/telemetry", {
    body: JSON.stringify({ name }),
    headers: headers(),
    method: "POST",
  }).catch(() => undefined);

if (localStorage.getItem(firstSeenKey)) void telemetry("returned");
else localStorage.setItem(firstSeenKey, new Date().toISOString());
void telemetry("visited");

const form = document.querySelector("[data-create-form]");
const message = document.querySelector("[data-form-message]");

const errorMessages = {
  create_rate_limited: "1日に置ける札は3枚までです。明日もう一度お試しください。",
  invalid_factor_stars: "因子なしは★0、因子ありは★1〜9で入力してください。",
  trainer_id_already_listed: "この9桁はすでに公開中です。既存の札を管理してください。",
};

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button[type='submit']");
  const values = new FormData(form);
  const payload = Object.fromEntries(values.entries());
  for (const key of ["blueStars", "redStars", "uniqueStars", "supportStage"]) {
    payload[key] = Number(payload[key]);
  }
  button.disabled = true;
  message.textContent = "札を置いています…";
  try {
    const response = await fetch("/api/listings", {
      body: JSON.stringify(payload),
      headers: headers(),
      method: "POST",
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "request_failed");
    const manage = new URL(body.manageUrl);
    window.location.assign(manage.pathname + manage.hash);
  } catch (error) {
    const code = error instanceof Error ? error.message : "request_failed";
    message.textContent = errorMessages[code] ?? "入力を確認して、もう一度お試しください。";
    button.disabled = false;
  }
});

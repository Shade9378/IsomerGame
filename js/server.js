const endPoint = "https://isomergameserver.onrender.com";
const heartbeatInterval = 30000;
let readyAt = 0;
let wakeRequest = null;
let presencePending = false;

const status = (message) => {
  const node = document.getElementById("server-status");
  if (node) node.textContent = message;
};

const makeId = () => globalThis.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const visitId = makeId();
let playerId = makeId();
try {
  playerId = localStorage.getItem("isomerPlayerId") || playerId;
  localStorage.setItem("isomerPlayerId", playerId);
} catch {
  // keep this page ID when browser storage wasn't available
}

async function request(path, data, timeout = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(endPoint + path, {
      method: data === undefined ? "GET" : "POST",
      cache: "no-store",
      headers: data === undefined ? {} : { "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
      signal: controller.signal,
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error(`Server returned ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function wakeServer() {
  if (wakeRequest) return wakeRequest;
  if (readyAt && Date.now() - readyAt < heartbeatInterval) return Promise.resolve();
  wakeRequest = (async () => {
    const deadline = Date.now() + 120000;
    while (true) {
      try {
        await request("/health", undefined, Math.min(15000, deadline - Date.now()));
        readyAt = Date.now();
        return;
      } catch (error) {
        readyAt = 0;
        if (Date.now() + 2000 >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  })().finally(() => { wakeRequest = null; });
  return wakeRequest;
}

export async function postAnswer(path, payload) {
  status("Connecting to server... Your answer will be checked when it is ready.");
  try {
    await wakeServer();
    status("Checking answer...");
    const result = await request(path, payload, 30000);
    if (typeof result.correct !== "boolean" || typeof result.notDup !== "boolean" ||
        (path === "/single_result" &&
          (!result.correctAns || typeof result.correctAns !== "object" || Array.isArray(result.correctAns))) ||
        (path === "/level_result" && typeof result.foundAll !== "boolean")) {
      throw new Error("Invalid answer response");
    }
    readyAt = Date.now();
    status("");
    return result;
  } catch (error) {
    readyAt = 0;
    status("Could not connect to check your answer. No points deducted. Please try again.");
    throw error;
  }
}

async function heartbeat(force = false) {
  if (presencePending || (!force && document.hidden)) return;
  presencePending = true;
  try {
    await wakeServer();
    await request("/presence", { visitId, playerId });
  } catch (error) {
    console.warn("Could not update player presence", error);
  } finally {
    presencePending = false;
  }
}

// send the same visit ID on retries so a slow wake don't count extra visits
void heartbeat(true);
setInterval(heartbeat, heartbeatInterval);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void heartbeat();
});

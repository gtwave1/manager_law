/* global importScripts, CaseStorage, CaseReminder */

importScripts("js/storage.js", "js/reminder.js");

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
});

async function ensureAlarm() {
  try {
    const when = await CaseReminder.scheduleWeeklyAlarm();
    console.log(
      "[reminder] next Monday 10:00 at",
      new Date(when).toLocaleString("zh-CN")
    );
  } catch (err) {
    console.error("[reminder] schedule failed", err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== CaseReminder.ALARM_NAME) return;
  try {
    // 同一周内避免重复推送（闹钟延迟触发 / 补发后再次触发）
    if (await CaseReminder.alreadySentThisWeek()) {
      console.log("[reminder] skip: already sent this week");
      return;
    }
    const result = await CaseReminder.runWeeklyReminder();
    console.log("[reminder] weekly run", result);
  } catch (err) {
    console.error("[reminder] weekly send failed", err);
    await chrome.storage.local.set({
      lastReminderResult: {
        sent: false,
        error: String(err.message || err),
        sentAt: new Date().toISOString(),
      },
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message?.type === "rescheduleReminder") {
      const when = await CaseReminder.scheduleWeeklyAlarm();
      sendResponse({ ok: true, when });
      return;
    }
    if (message?.type === "runReminderNow") {
      const result = await CaseReminder.runWeeklyReminder({ force: true });
      sendResponse({ ok: true, result });
      return;
    }
    sendResponse({ ok: false, error: "unknown message" });
  })().catch((err) => {
    sendResponse({ ok: false, error: String(err.message || err) });
  });
  return true;
});

ensureAlarm();

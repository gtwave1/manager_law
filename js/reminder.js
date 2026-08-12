(() => {
  const ALARM_NAME = "weeklyDiaryReminder";

  function getDiaryLines(diary) {
    return String(diary || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function getLastDiaryLine(diary) {
    const lines = getDiaryLines(diary);
    return lines.length ? lines[lines.length - 1] : "";
  }

  /**
   * 工作日记最后一行包含关键字，且该行之后没有下一行（即即为末行）→ 需要提醒。
   */
  function findReminderHits(cases, keywords) {
    const keys = (keywords || []).map((k) => String(k).trim()).filter(Boolean);
    if (!keys.length) return [];

    const hits = [];
    for (const item of cases || []) {
      if (item.status === "closed") continue;
      const lines = getDiaryLines(item.diary);
      if (!lines.length) continue;

      const lastLine = lines[lines.length - 1];
      const matched = keys.filter((k) => lastLine.includes(k));
      if (!matched.length) continue;

      hits.push({
        id: item.id,
        project: item.project || "（无项目名）",
        caseNo: item.caseNo || "",
        todo: item.todo || "",
        lastLine,
        matched,
      });
    }
    return hits;
  }

  function buildReminderText(hits, when = new Date()) {
    const stamp = when.toLocaleString("zh-CN", { hour12: false });
    if (!hits.length) {
      return `【涵总专用诉讼执行提醒】${stamp}\n本周无需跟进：工作日记末行未命中关键字。`;
    }
    const lines = hits.map((h, i) => {
      const caseNo = h.caseNo ? `｜案号 ${h.caseNo}` : "";
      return `${i + 1}. ${h.project}${caseNo}\n   末行：${h.lastLine}\n   命中：${h.matched.join("、")}`;
    });
    return [
      `【涵总专用诉讼执行提醒】${stamp}`,
      `共 ${hits.length} 条案件的工作日记末行含关键字，请及时跟进：`,
      "",
      ...lines,
    ].join("\n");
  }

  function buildWebhookBody(format, text) {
    switch (format) {
      case "dingtalk":
        return {
          msgtype: "text",
          text: { content: text },
        };
      case "feishu":
        return {
          msg_type: "text",
          content: { text },
        };
      case "generic":
        return {
          text,
          content: text,
          message: text,
        };
      case "wecom":
      default:
        return {
          msgtype: "text",
          text: { content: text },
        };
    }
  }

  async function sendWebhook(webhookUrl, format, text) {
    const url = String(webhookUrl || "").trim();
    if (!url) throw new Error("未配置 Webhook 地址");

    const body = buildWebhookBody(format || "wecom", text);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });

    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`Webhook 请求失败（HTTP ${res.status}）：${raw.slice(0, 200)}`);
    }
    return { ok: true, status: res.status, body: raw };
  }

  async function runWeeklyReminder({ force = false } = {}) {
    const settings = await CaseStorage.getNotifySettings();
    if (!force && !settings.enabled) {
      return { skipped: true, reason: "提醒已关闭" };
    }
    if (!settings.webhookUrl) {
      return { skipped: true, reason: "未配置 Webhook" };
    }
    if (!settings.keywords.length) {
      return { skipped: true, reason: "未配置关键字" };
    }

    const cases = await CaseStorage.getAll();
    const hits = findReminderHits(cases, settings.keywords);
    const text = buildReminderText(hits);
    await sendWebhook(settings.webhookUrl, settings.webhookFormat, text);

    const result = {
      sent: true,
      hitCount: hits.length,
      hits,
      text,
      sentAt: new Date().toISOString(),
    };
    await chrome.storage.local.set({ lastReminderResult: result });
    return result;
  }

  function nextMonday10am(from = new Date()) {
    const now = new Date(from);
    const target = new Date(now);
    target.setHours(10, 0, 0, 0);
    const day = target.getDay(); // 0=Sun, 1=Mon
    let add = (1 - day + 7) % 7;
    if (add === 0 && now.getTime() >= target.getTime()) {
      add = 7;
    }
    target.setDate(target.getDate() + add);
    return target.getTime();
  }

  /** 本周一 10:00（本地时区） */
  function thisMonday10am(from = new Date()) {
    const d = new Date(from);
    d.setHours(10, 0, 0, 0);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
  }

  async function alreadySentThisWeek(from = new Date()) {
    const monday = thisMonday10am(from).getTime();
    const stored = await chrome.storage.local.get("lastReminderResult");
    const last = stored.lastReminderResult;
    if (!last?.sent || !last.sentAt) return false;
    return new Date(last.sentAt).getTime() >= monday;
  }

  /**
   * 若已过本周一 10:00 且本周还没成功发过，则补发一次。
   * 解决：Chrome 当时没开 / 扩展被挂起后，重排闹钟把过期提醒清掉的问题。
   */
  async function catchUpIfMissed(from = new Date()) {
    const now = new Date(from);
    const monday = thisMonday10am(now);
    if (now.getTime() < monday.getTime()) {
      return { skipped: true, reason: "尚未到本周一 10:00" };
    }
    if (await alreadySentThisWeek(now)) {
      return { skipped: true, reason: "本周已发送过" };
    }
    try {
      const result = await runWeeklyReminder({ force: false });
      return { ...result, catchUp: true };
    } catch (err) {
      await chrome.storage.local.set({
        lastReminderResult: {
          sent: false,
          catchUp: true,
          error: String(err.message || err),
          sentAt: new Date().toISOString(),
        },
      });
      throw err;
    }
  }

  async function scheduleWeeklyAlarm() {
    // 先尝试补发错过的周一提醒，再预约下一次
    try {
      await catchUpIfMissed();
    } catch (err) {
      console.error("[reminder] catch-up failed", err);
    }

    const when = nextMonday10am();
    await chrome.alarms.clear(ALARM_NAME);
    chrome.alarms.create(ALARM_NAME, {
      when,
      periodInMinutes: 7 * 24 * 60,
    });
    return when;
  }

  globalThis.CaseReminder = {
    ALARM_NAME,
    getDiaryLines,
    getLastDiaryLine,
    findReminderHits,
    buildReminderText,
    buildWebhookBody,
    sendWebhook,
    runWeeklyReminder,
    nextMonday10am,
    thisMonday10am,
    alreadySentThisWeek,
    catchUpIfMissed,
    scheduleWeeklyAlarm,
  };
})();

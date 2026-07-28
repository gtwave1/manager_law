(() => {
  const STORAGE_KEY = "cases";

  const FIELD_KEYS = [
    "serialNo",
    "nextStep",
    "todo",
    "project",
    "parties",
    "stage",
    "caseType",
    "preservation",
    "fees",
    "court",
    "caseNo",
    "courtContact",
    "caseFacts",
    "diary",
    "remark",
    "preservationStatus",
    "judgment",
    "focus",
    "difficulty",
    "summary",
  ];

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function inferStatus(todo, stage) {
    const text = `${todo || ""} ${stage || ""}`;
    if (/暂缓|暂停/.test(text)) return "paused";
    if (/已结案|结案|已撤诉|撤诉|已执行完毕|已回款|不起诉了|已清偿/.test(text)) {
      return "closed";
    }
    return "active";
  }

  function normalizeCase(raw = {}) {
    const item = { id: raw.id || uuid() };
    for (const key of FIELD_KEYS) {
      const val = raw[key];
      item[key] = val == null ? "" : String(val);
    }
    item.status = raw.status || inferStatus(item.todo, item.stage);
    if (!["active", "closed", "paused"].includes(item.status)) {
      item.status = inferStatus(item.todo, item.stage);
    }
    item.updatedAt = raw.updatedAt || new Date().toISOString();
    return item;
  }

  function emptyCase() {
    return normalizeCase({});
  }

  async function getAll() {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const list = data[STORAGE_KEY];
    return Array.isArray(list) ? list.map(normalizeCase) : [];
  }

  async function saveAll(cases) {
    const list = cases.map((c) => normalizeCase(c));
    await chrome.storage.local.set({ [STORAGE_KEY]: list });
    return list;
  }

  async function upsert(caseData) {
    const list = await getAll();
    const next = normalizeCase({
      ...caseData,
      updatedAt: new Date().toISOString(),
    });
    const idx = list.findIndex((c) => c.id === next.id);
    if (idx >= 0) list[idx] = next;
    else list.unshift(next);
    await saveAll(list);
    return next;
  }

  async function remove(id) {
    const list = await getAll();
    const next = list.filter((c) => c.id !== id);
    await saveAll(next);
    return next;
  }

  function matchKey(existing, incoming) {
    const aNo = (existing.caseNo || "").trim();
    const bNo = (incoming.caseNo || "").trim();
    if (aNo && bNo && aNo === bNo) return true;
    const aProj = (existing.project || "").trim();
    const bProj = (incoming.project || "").trim();
    const aParties = (existing.parties || "").trim();
    const bParties = (incoming.parties || "").trim();
    if (aProj && bProj && aProj === bProj && aParties && bParties && aParties === bParties) {
      return true;
    }
    return false;
  }

  async function mergeImport(incomingList) {
    const existing = await getAll();
    let added = 0;
    let updated = 0;

    for (const raw of incomingList) {
      const incoming = normalizeCase({
        ...raw,
        id: undefined,
        updatedAt: new Date().toISOString(),
      });
      const idx = existing.findIndex((c) => matchKey(c, incoming));
      if (idx >= 0) {
        const prev = existing[idx];
        const merged = normalizeCase({
          ...prev,
          ...Object.fromEntries(
            FIELD_KEYS.map((k) => [k, incoming[k] !== "" ? incoming[k] : prev[k]])
          ),
          status: incoming.status || prev.status,
          id: prev.id,
          updatedAt: new Date().toISOString(),
        });
        existing[idx] = merged;
        updated += 1;
      } else {
        existing.push(incoming);
        added += 1;
      }
    }

    await saveAll(existing);
    return { added, updated, total: existing.length };
  }

  async function replaceAll(incomingList) {
    const list = incomingList.map((raw) =>
      normalizeCase({ ...raw, id: uuid(), updatedAt: new Date().toISOString() })
    );
    await saveAll(list);
    return { added: list.length, updated: 0, total: list.length };
  }

  const SETTINGS_KEY = "notifySettings";

  function defaultNotifySettings() {
    return {
      webhookUrl: "",
      webhookFormat: "wecom",
      keywords: ["跟进", "续封", "开庭"],
      enabled: true,
    };
  }

  async function getNotifySettings() {
    const data = await chrome.storage.local.get(SETTINGS_KEY);
    const raw = data[SETTINGS_KEY] || {};
    const base = defaultNotifySettings();
    return {
      ...base,
      ...raw,
      keywords: Array.isArray(raw.keywords)
        ? raw.keywords.map((k) => String(k).trim()).filter(Boolean)
        : base.keywords,
      webhookUrl: String(raw.webhookUrl || "").trim(),
      webhookFormat: raw.webhookFormat || base.webhookFormat,
      enabled: raw.enabled !== false,
    };
  }

  async function saveNotifySettings(partial = {}) {
    const current = await getNotifySettings();
    const next = {
      ...current,
      ...partial,
      keywords: Array.isArray(partial.keywords)
        ? partial.keywords.map((k) => String(k).trim()).filter(Boolean)
        : current.keywords,
      webhookUrl:
        partial.webhookUrl != null
          ? String(partial.webhookUrl).trim()
          : current.webhookUrl,
      updatedAt: new Date().toISOString(),
    };
    await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    return next;
  }

  globalThis.CaseStorage = {
    FIELD_KEYS,
    uuid,
    inferStatus,
    normalizeCase,
    emptyCase,
    getAll,
    saveAll,
    upsert,
    remove,
    mergeImport,
    replaceAll,
    getNotifySettings,
    saveNotifySettings,
    defaultNotifySettings,
  };
})();

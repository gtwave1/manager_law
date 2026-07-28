(() => {
  const state = {
    cases: [],
    query: "",
    status: "all",
    selectedId: null,
  };

  let toastInstance;

  function toast(message, type = "info") {
    const typeClass = {
      success: "text-bg-success",
      warn: "text-bg-warning",
      error: "text-bg-danger",
      info: "text-bg-primary",
    }[type] || "text-bg-primary";

    const $toast = $("#appToast");
    $toast
      .removeClass("text-bg-success text-bg-warning text-bg-danger text-bg-primary")
      .addClass(typeClass);
    $("#appToastBody").text(message);

    if (!toastInstance) {
      toastInstance = bootstrap.Toast.getOrCreateInstance($toast[0], {
        delay: 3200,
      });
    }
    toastInstance.show();
  }

  function render() {
    CaseList.renderList($("#caseList"), state.cases, {
      query: state.query,
      status: state.status,
      selectedId: state.selectedId,
      onSelect: (id) => openEdit(id),
    });
    updateStats();
  }

  async function refresh() {
    state.cases = await CaseStorage.getAll();
    render();
  }

  function updateStats() {
    const all = state.cases;
    const active = all.filter((c) => c.status === "active").length;
    const closed = all.filter((c) => c.status === "closed").length;
    const paused = all.filter((c) => c.status === "paused").length;
    $("#statsBar").html(`
      <span class="stat-chip"><i class="active"></i>进行中 ${active}</span>
      <span class="stat-chip"><i class="paused"></i>暂缓 ${paused}</span>
      <span class="stat-chip"><i class="closed"></i>已结案 ${closed}</span>
    `);
  }

  async function openEdit(id) {
    const item = state.cases.find((c) => c.id === id);
    if (!item) return;
    state.selectedId = id;
    render();
    CaseForm.openDrawer({
      title: "编辑案件",
      caseData: item,
      onSave: async (data) => {
        await CaseStorage.upsert({ ...item, ...data, id: item.id });
        CaseForm.closeDrawer();
        state.selectedId = item.id;
        toast("已保存", "success");
        await refresh();
      },
      onDelete: async (delId) => {
        await CaseStorage.remove(delId);
        CaseForm.closeDrawer();
        state.selectedId = null;
        toast("已删除", "success");
        await refresh();
      },
    });
  }

  function openCreate() {
    state.selectedId = null;
    render();
    const blank = CaseStorage.emptyCase();
    CaseForm.openDrawer({
      title: "新增案件",
      caseData: blank,
      onSave: async (data) => {
        const saved = await CaseStorage.upsert({
          ...blank,
          ...data,
          id: CaseStorage.uuid(),
        });
        CaseForm.closeDrawer();
        state.selectedId = saved.id;
        toast("已新增", "success");
        await refresh();
      },
    });
  }

  async function applyParsedImport({ cases, skipped }, mode) {
    if (!cases.length) {
      toast(`未解析到有效案件（跳过空行 ${skipped}）`, "warn");
      return;
    }
    const result =
      mode === "replace"
        ? await CaseStorage.replaceAll(cases)
        : await CaseStorage.mergeImport(cases);
    toast(
      `导入完成：新增 ${result.added}，更新 ${result.updated}，跳过空行 ${skipped}`,
      "success"
    );
    state.selectedId = null;
    await refresh();
  }

  async function handleImport(file, mode) {
    if (!file) return;
    const $btn = $("#btnImport");
    try {
      $btn.prop("disabled", true);
      const parsed = await CaseImport.parseFile(file);
      await applyParsedImport(parsed, mode);
    } catch (err) {
      console.error(err);
      toast(`导入失败：${err.message || err}`, "error");
    } finally {
      $btn.prop("disabled", false);
      $("#fileInput").val("");
    }
  }

  async function handleUrlImport() {
    const url = ($("#onlineUrlInput").val() || "").trim();
    if (!url) {
      toast("请先填写在线表格地址", "warn");
      $("#onlineUrlInput").trigger("focus");
      return;
    }
    const mode = $("#importMode").val();
    const $btn = $("#btnImportUrl");
    const original = $btn.html();
    try {
      $btn.prop("disabled", true).html('<span class="spinner-border spinner-border-sm me-1"></span>拉取中…');
      await chrome.storage.local.set({ lastOnlineUrl: url });
      const parsed = await CaseImport.parseUrl(url);
      await applyParsedImport(parsed, mode);
    } catch (err) {
      console.error(err);
      toast(`在线导入失败：${err.message || err}`, "error");
    } finally {
      $btn.prop("disabled", false).html(original);
    }
  }

  async function handleExport() {
    const cases = await CaseStorage.getAll();
    const blob = new Blob([JSON.stringify(cases, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const $a = $("<a>", {
      href: url,
      download: `诉讼执行案件备份-${new Date().toISOString().slice(0, 10)}.json`,
    }).appendTo("body");
    $a[0].click();
    $a.remove();
    URL.revokeObjectURL(url);
    toast("已导出 JSON 备份", "success");
  }

  let webhookModal;
  let keywordsModal;

  async function refreshNextAlarmHint() {
    try {
      const alarm = await chrome.alarms.get(CaseReminder.ALARM_NAME);
      if (alarm?.scheduledTime) {
        const t = new Date(alarm.scheduledTime).toLocaleString("zh-CN", {
          hour12: false,
        });
        $("#nextAlarmHint").text(`下次计划提醒：${t}`);
      } else {
        const when = CaseReminder.nextMonday10am();
        $("#nextAlarmHint").text(
          `下次计划提醒：${new Date(when).toLocaleString("zh-CN", { hour12: false })}（将自动调度）`
        );
      }
    } catch {
      $("#nextAlarmHint").text("无法读取定时任务信息");
    }
  }

  async function openWebhookModal() {
    const settings = await CaseStorage.getNotifySettings();
    $("#webhookUrlInput").val(settings.webhookUrl);
    $("#webhookFormatSelect").val(settings.webhookFormat || "wecom");
    $("#webhookEnabledSwitch").prop("checked", settings.enabled !== false);
    await refreshNextAlarmHint();
    webhookModal.show();
  }

  async function saveWebhookSettings() {
    const webhookUrl = ($("#webhookUrlInput").val() || "").trim();
    const webhookFormat = $("#webhookFormatSelect").val() || "wecom";
    const enabled = $("#webhookEnabledSwitch").is(":checked");

    if (webhookUrl) {
      try {
        new URL(webhookUrl);
      } catch {
        toast("Webhook 地址格式不正确", "warn");
        return;
      }
    }

    await CaseStorage.saveNotifySettings({ webhookUrl, webhookFormat, enabled });
    chrome.runtime.sendMessage({ type: "rescheduleReminder" }, () => {});
    await refreshNextAlarmHint();
    toast("Webhook 设置已保存", "success");
    webhookModal.hide();
  }

  async function testWebhookNow() {
    const $btn = $("#btnTestWebhook");
    const original = $btn.html();
    try {
      // 先保存当前表单，避免测试用的是旧配置
      await CaseStorage.saveNotifySettings({
        webhookUrl: ($("#webhookUrlInput").val() || "").trim(),
        webhookFormat: $("#webhookFormatSelect").val() || "wecom",
        enabled: $("#webhookEnabledSwitch").is(":checked"),
      });

      $btn.prop("disabled", true).html(
        '<span class="spinner-border spinner-border-sm me-1"></span>发送中…'
      );

      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: "runReminderNow" }, resolve);
      });

      if (!response?.ok) {
        throw new Error(response?.error || "发送失败");
      }
      const result = response.result || {};
      if (result.skipped) {
        toast(`未发送：${result.reason}`, "warn");
      } else {
        toast(`已发送提醒（命中 ${result.hitCount || 0} 条）`, "success");
      }
    } catch (err) {
      console.error(err);
      toast(`发送失败：${err.message || err}`, "error");
    } finally {
      $btn.prop("disabled", false).html(original);
    }
  }

  function renderKeywordList(keywords) {
    const $list = $("#keywordList").empty();
    const list = keywords || [];
    $("#keywordEmpty").toggle(!list.length);

    list.forEach((word) => {
      const $chip = $(`
        <span class="badge rounded-pill text-bg-light border keyword-chip">
          ${$("<div>").text(word).html()}
          <button type="button" class="btn-close btn-close-sm ms-1" aria-label="删除"></button>
        </span>
      `);
      $chip.find("button").on("click", async () => {
        const settings = await CaseStorage.getNotifySettings();
        const next = settings.keywords.filter((k) => k !== word);
        await CaseStorage.saveNotifySettings({ keywords: next });
        renderKeywordList(next);
        toast("已删除关键字", "success");
      });
      $list.append($chip);
    });
  }

  async function openKeywordsModal() {
    const settings = await CaseStorage.getNotifySettings();
    renderKeywordList(settings.keywords);
    $("#keywordInput").val("");
    keywordsModal.show();
    setTimeout(() => $("#keywordInput").trigger("focus"), 200);
  }

  async function addKeyword() {
    const word = ($("#keywordInput").val() || "").trim();
    if (!word) {
      toast("请输入关键字", "warn");
      return;
    }
    const settings = await CaseStorage.getNotifySettings();
    if (settings.keywords.includes(word)) {
      toast("该关键字已存在", "warn");
      return;
    }
    const next = [...settings.keywords, word];
    await CaseStorage.saveNotifySettings({ keywords: next });
    $("#keywordInput").val("");
    renderKeywordList(next);
    toast("已新增关键字", "success");
  }

  function bind() {
    $("#searchInput").on("input", function () {
      state.query = $(this).val();
      render();
    });

    $("#statusFilter").on("change", function () {
      state.status = $(this).val();
      render();
    });

    $("#btnAdd").on("click", openCreate);
    $("#btnExport").on("click", handleExport);
    $("#btnImport").on("click", () => $("#fileInput").trigger("click"));
    $("#fileInput").on("change", function () {
      const file = this.files?.[0];
      handleImport(file, $("#importMode").val());
    });
    $("#btnImportUrl").on("click", handleUrlImport);
    $("#onlineUrlInput").on("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleUrlImport();
      }
    });

    $("#btnWebhook").on("click", openWebhookModal);
    $("#btnKeywords").on("click", openKeywordsModal);
    $("#btnSaveWebhook").on("click", saveWebhookSettings);
    $("#btnTestWebhook").on("click", testWebhookNow);
    $("#btnAddKeyword").on("click", addKeyword);
    $("#keywordInput").on("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addKeyword();
      }
    });
  }

  $(async function init() {
    webhookModal = new bootstrap.Modal("#webhookModal");
    keywordsModal = new bootstrap.Modal("#keywordsModal");

    const saved = await chrome.storage.local.get("lastOnlineUrl");
    if (saved.lastOnlineUrl) $("#onlineUrlInput").val(saved.lastOnlineUrl);

    CaseForm.bindDrawerEvents();
    bind();
    chrome.runtime.sendMessage({ type: "rescheduleReminder" }, () => {});
    await refresh();
  });
})();

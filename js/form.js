(() => {
  const FIELDS = [
    { key: "serialNo", label: "序号", type: "text" },
    { key: "project", label: "项目缩写", type: "text" },
    { key: "todo", label: "目前需要做的事情", type: "textarea" },
    { key: "nextStep", label: "案件下一步方向思考", type: "textarea" },
    {
      key: "status",
      label: "状态",
      type: "select",
      options: [
        { value: "active", label: "进行中" },
        { value: "closed", label: "已结案" },
        { value: "paused", label: "暂缓" },
      ],
    },
    { key: "stage", label: "目前阶段", type: "text" },
    { key: "caseType", label: "案件类型", type: "text" },
    { key: "parties", label: "当事人", type: "textarea" },
    { key: "caseNo", label: "案号", type: "textarea" },
    { key: "court", label: "管辖机构", type: "text" },
    { key: "courtContact", label: "法院联系方式", type: "textarea" },
    { key: "preservation", label: "保全", type: "text" },
    { key: "preservationStatus", label: "保全情况", type: "textarea" },
    { key: "fees", label: "费用", type: "textarea" },
    { key: "caseFacts", label: "案件情况", type: "textarea" },
    { key: "diary", label: "工作日记", type: "textarea", rows: 10 },
    { key: "judgment", label: "判决结果", type: "textarea" },
    { key: "focus", label: "重点", type: "textarea" },
    { key: "difficulty", label: "难点", type: "textarea" },
    { key: "summary", label: "总结", type: "textarea" },
    { key: "remark", label: "备注", type: "textarea" },
  ];

  let $form;
  let handlers = { onSave: null, onDelete: null };
  let offcanvas;

  function buildForm($container) {
    $container.empty();
    FIELDS.forEach((field) => {
      const $wrap = $("<div>", {
        class: "form-field",
        "data-key": field.key,
      });
      $wrap.append(
        $("<label>", {
          class: "form-label",
          for: `field-${field.key}`,
          text: field.label,
        })
      );

      let $input;
      if (field.type === "textarea") {
        $input = $("<textarea>", {
          class: "form-control",
          rows: field.rows || 4,
        });
      } else if (field.type === "select") {
        $input = $("<select>", { class: "form-select" });
        field.options.forEach((opt) => {
          $input.append($("<option>", { value: opt.value, text: opt.label }));
        });
      } else {
        $input = $("<input>", { type: "text", class: "form-control" });
      }

      $input.attr({
        name: field.key,
        id: `field-${field.key}`,
      });
      $wrap.append($input);
      $container.append($wrap);
    });
  }

  function fillForm(caseData) {
    const data = caseData || CaseStorage.emptyCase();
    FIELDS.forEach((field) => {
      $form.find(`[name="${field.key}"]`).val(data[field.key] ?? "");
    });
  }

  function readForm() {
    const data = {};
    FIELDS.forEach((field) => {
      data[field.key] = $form.find(`[name="${field.key}"]`).val() || "";
    });
    return data;
  }

  function openDrawer({ title, caseData, onSave, onDelete }) {
    $("#drawerTitle").text(title);
    fillForm(caseData);
    $("#drawer").attr("data-id", caseData?.id || "");
    $("#btnDelete").prop("hidden", !caseData?.id);
    handlers = { onSave, onDelete };
    $(".offcanvas-body").scrollTop(0);
    offcanvas.show();
  }

  function closeDrawer() {
    offcanvas.hide();
  }

  function appendDiaryEntry() {
    const $diary = $form.find('[name="diary"]');
    if (!$diary.length) return;
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const stamp = `${y}${m}${d}`;
    const current = $diary.val() || "";
    const prefix = current.trim() ? "\n" : "";
    const next = `${current}${prefix}${stamp} `;
    $diary.val(next).trigger("focus");
    const el = $diary.get(0);
    if (el && el.setSelectionRange) {
      el.setSelectionRange(next.length, next.length);
    }
  }

  function bindDrawerEvents() {
    $form = $("#caseForm");
    buildForm($form);
    offcanvas = bootstrap.Offcanvas.getOrCreateInstance(
      document.getElementById("drawer"),
      { backdrop: true, scroll: false }
    );

    $("#drawer").on("hidden.bs.offcanvas", () => {
      $("#drawer").attr("data-id", "");
      handlers = { onSave: null, onDelete: null };
    });

    $("#btnSave").on("click", async () => {
      const id = $("#drawer").attr("data-id") || undefined;
      await handlers.onSave?.({ ...readForm(), id });
    });

    $("#btnDelete").on("click", async () => {
      const id = $("#drawer").attr("data-id");
      if (!id) return;
      if (!window.confirm("确定删除这条案件？此操作不可撤销。")) return;
      await handlers.onDelete?.(id);
    });

    $("#btnAppendDiary").on("click", appendDiaryEntry);
  }

  window.CaseForm = {
    FIELDS,
    buildForm,
    fillForm,
    readForm,
    openDrawer,
    closeDrawer,
    bindDrawerEvents,
    appendDiaryEntry,
  };
})();

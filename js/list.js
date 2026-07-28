(() => {
  const STATUS_LABEL = {
    active: "进行中",
    closed: "已结案",
    paused: "暂缓",
  };

  const STATUS_ICON = {
    active: "bi-play-circle",
    closed: "bi-check-circle",
    paused: "bi-pause-circle",
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function oneLine(str, max = 80) {
    const s = String(str || "").replace(/\s+/g, " ").trim();
    if (s.length <= max) return s;
    return `${s.slice(0, max)}…`;
  }

  function filterCases(cases, { query, status }) {
    const q = (query || "").trim().toLowerCase();
    return cases.filter((c) => {
      if (status && status !== "all" && c.status !== status) return false;
      if (!q) return true;
      const hay = [c.project, c.todo, c.parties, c.caseNo, c.stage, c.caseType]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  function sortCases(cases) {
    const order = { active: 0, paused: 1, closed: 2 };
    return [...cases].sort((a, b) => {
      const sa = order[a.status] ?? 9;
      const sb = order[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
    });
  }

  function renderList($container, cases, { query, status, selectedId, onSelect }) {
    const $root = $($container);
    const filtered = sortCases(filterCases(cases, { query, status }));
    $root.empty();

    $("#listMeta").text(`显示 ${filtered.length} / 共 ${cases.length} 条`);

    if (!filtered.length) {
      const tip = cases.length
        ? "没有匹配的案件，试试调整搜索或筛选。"
        : "暂无案件。请导入表格或点击「新增案件」。";
      $root.append(
        $("<div>", { class: "empty-state" }).html(`
          <div class="mb-2"><i class="bi bi-inbox"></i></div>
          <div class="fw-semibold text-body mb-1">列表为空</div>
          <div>${escapeHtml(tip)}</div>
        `)
      );
      return filtered;
    }

    const $frag = $(document.createDocumentFragment());
    filtered.forEach((item) => {
      const statusKey = item.status || "active";
      const label = STATUS_LABEL[statusKey] || statusKey;
      const icon = STATUS_ICON[statusKey] || "bi-circle";

      const $row = $("<button>", {
        type: "button",
        class: `case-row status-${statusKey}${item.id === selectedId ? " is-selected" : ""}`,
        "data-id": item.id,
      });

      $row.append(
        $("<span>").html(
          `<span class="badge rounded-pill status-badge-${statusKey}" title="${escapeHtml(label)}"><i class="bi ${icon} me-1"></i>${escapeHtml(label)}</span>`
        ),
        $("<span>", {
          class: "col-project",
          title: item.project,
          text: oneLine(item.project || "（无项目名）", 28),
        }),
        $("<span>", {
          class: "col-todo",
          title: item.todo,
          text: oneLine(item.todo || "—", 56),
        }),
        $("<span>", {
          class: "col-stage",
          title: item.stage,
          text: oneLine(item.stage || "—", 14),
        }),
        $("<span>", {
          class: "col-type",
          title: item.caseType,
          text: oneLine(item.caseType || "—", 14),
        }),
        $("<span>", {
          class: "col-caseno",
          title: item.caseNo,
          text: oneLine(item.caseNo || "—", 22),
        })
      );

      $row.on("click", () => onSelect?.(item.id));
      $frag.append($row);
    });

    $root.append($frag);
    return filtered;
  }

  window.CaseList = {
    STATUS_LABEL,
    escapeHtml,
    filterCases,
    sortCases,
    renderList,
  };
})();

(() => {
  const HEADER_MAP = {
    序号: "serialNo",
    案件下一步方向思考: "nextStep",
    目前需要做的事情: "todo",
    项目缩写: "project",
    当事人: "parties",
    目前阶段: "stage",
    案件类型: "caseType",
    保全: "preservation",
    费用: "fees",
    管辖机构: "court",
    案号: "caseNo",
    法院联系方式: "courtContact",
    案件情况: "caseFacts",
    工作日记: "diary",
    备注: "remark",
    保全情况: "preservationStatus",
    判决结果: "judgment",
    重点: "focus",
    难点: "difficulty",
    总结: "summary",
  };

  function cellToString(val) {
    if (val == null) return "";
    if (val instanceof Date) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, "0");
      const d = String(val.getDate()).padStart(2, "0");
      return `${y}${m}${d}`;
    }
    return String(val).trim();
  }

  function normalizeHeader(h) {
    return String(h || "")
      .replace(/\u00a0/g, " ")
      .trim();
  }

  function isEmptyRow(row) {
    // 项目缩写、待办、案号皆空则视为空行
    return !(row.project || row.todo || row.caseNo);
  }

  function mapRows(matrix) {
    if (!matrix || matrix.length < 2) {
      return { cases: [], skipped: 0 };
    }

    const headers = matrix[0].map(normalizeHeader);
    const keyIndex = {};
    headers.forEach((h, i) => {
      const key = HEADER_MAP[h];
      if (key) keyIndex[key] = i;
    });

    // 源表首列常为空表头或空格，按位置映射为序号
    if (keyIndex.serialNo == null && headers.length > 0) {
      const first = headers[0];
      if (!first || first === "序号" || /^\s*$/.test(first)) {
        keyIndex.serialNo = 0;
      }
    }

    // Fallback: if no header matched, try positional mapping from the known template
    const hasMapped = Object.keys(keyIndex).length > 0;
    if (!hasMapped) {
      const positional = [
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
      positional.forEach((k, i) => {
        keyIndex[k] = i;
      });
    }

    const cases = [];
    let skipped = 0;

    for (let r = 1; r < matrix.length; r += 1) {
      const rowArr = matrix[r] || [];
      const row = {};
      for (const [key, idx] of Object.entries(keyIndex)) {
        row[key] = cellToString(rowArr[idx]);
      }
      if (isEmptyRow(row)) {
        skipped += 1;
        continue;
      }
      row.status = CaseStorage.inferStatus(row.todo, row.stage);
      cases.push(row);
    }

    return { cases, skipped };
  }

  function parseWorkbook(arrayBuffer) {
    const wb = XLSX.read(arrayBuffer, { type: "array", cellDates: true });
    const sheetName = wb.SheetNames[0];
    const sheet = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
      raw: false,
    });
    return mapRows(matrix);
  }

  function parseCsvText(text) {
    const wb = XLSX.read(text, { type: "string" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const matrix = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
      raw: false,
    });
    return mapRows(matrix);
  }

  async function parseFile(file) {
    const name = (file.name || "").toLowerCase();
    if (name.endsWith(".csv")) {
      const text = await file.text();
      return parseCsvText(text);
    }
    const buffer = await file.arrayBuffer();
    return parseWorkbook(buffer);
  }

  function looksLikeCsv(text) {
    const head = text.slice(0, 2048);
    if (!head.trim()) return false;
    if (head.charCodeAt(0) === 0xfeff) return true;
    const firstLine = head.split(/\r?\n/)[0] || "";
    return firstLine.includes(",") || firstLine.includes("\t") || /目前需要做的事情|项目缩写|案号/.test(firstLine);
  }

  function looksLikeHtml(text) {
    const head = text.slice(0, 256).trim().toLowerCase();
    return head.startsWith("<!doctype") || head.startsWith("<html") || head.includes("<table");
  }

  /**
   * 将常见在线表格分享链接转换为可下载的 xlsx/csv 地址。
   * 支持：Google Sheets、微软 Excel Online / OneDrive、直接文件链接。
   */
  function resolveDownloadUrl(inputUrl) {
    const raw = String(inputUrl || "").trim();
    if (!raw) throw new Error("请填写在线表格地址");

    let url;
    try {
      url = new URL(raw);
    } catch {
      throw new Error("地址格式不正确，请填写完整的 http(s) 链接");
    }

    if (!/^https?:$/i.test(url.protocol)) {
      throw new Error("仅支持 http / https 地址");
    }

    const host = url.hostname.toLowerCase();
    const path = url.pathname;

    // Google Sheets: /spreadsheets/d/{id}/...
    const gSheet = path.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (host.includes("docs.google.com") && gSheet) {
      const id = gSheet[1];
      let gid = url.searchParams.get("gid");
      if (!gid && url.hash) {
        const m = url.hash.match(/gid=([0-9]+)/);
        if (m) gid = m[1];
      }
      let exportUrl = `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
      if (gid) exportUrl += `&gid=${encodeURIComponent(gid)}`;
      return { url: exportUrl, hint: "google-sheets" };
    }

    // Google 发布到网页: /spreadsheets/d/e/{id}/pubhtml → csv
    const gPub = path.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9-_]+)/);
    if (host.includes("docs.google.com") && gPub) {
      const id = gPub[1];
      const gid = url.searchParams.get("gid") || "0";
      return {
        url: `https://docs.google.com/spreadsheets/d/e/${id}/pub?output=csv&gid=${encodeURIComponent(gid)}`,
        hint: "google-sheets-pub",
      };
    }

    // OneDrive / Excel Online 分享链接：追加 download=1
    if (
      host.includes("onedrive.live.com") ||
      host.includes("sharepoint.com") ||
      host.includes("1drv.ms") ||
      (host.includes("office.com") && path.includes("launch"))
    ) {
      const next = new URL(url.toString());
      if (!next.searchParams.has("download")) {
        next.searchParams.set("download", "1");
      }
      return { url: next.toString(), hint: "onedrive" };
    }

    // 腾讯文档：记录原始页与多个导出候选（带登录态时在页面上下文拉取）
    // https://docs.qq.com/sheet/XXXX 或带 tab 参数
    const tencent = path.match(/\/sheet\/([a-zA-Z0-9]+)/);
    if (host.includes("docs.qq.com") && tencent) {
      const id = tencent[1];
      const exportCandidates = [
        `https://docs.qq.com/dop-api/opendoc?normal=1&id=${encodeURIComponent(id)}&outformat=1`,
        `https://docs.qq.com/dop-api/opendoc?outformat=xlsx&id=${encodeURIComponent(id)}`,
        `https://docs.qq.com/dop-api/opendoc?id=${encodeURIComponent(id)}&type=xlsx&outformat=1`,
      ];
      return {
        url: exportCandidates[0],
        exportCandidates,
        pageUrl: `https://docs.qq.com/sheet/${id}`,
        originalUrl: url.toString(),
        docId: id,
        hint: "tencent-docs",
        withCredentials: true,
      };
    }

    // 直接文件或其它可下载地址，原样请求
    return { url: url.toString(), hint: "direct", withCredentials: false };
  }

  function detectAuthOrPermissionError(text, hint) {
    const t = String(text || "");
    const lower = t.toLowerCase();
    if (
      /没有权限|无权限|权限不足|no\s*permission|no\s*privilege|access\s*denied|not\s*authorized/i.test(t) ||
      /retcode["']?\s*[:=]\s*[-]?\d+/.test(t) && /权限|privilege|permission|login|登录/i.test(t)
    ) {
      return hint === "tencent-docs"
        ? "当前账号没有该腾讯文档的查看权限。请让文档所有者把你加为可查看成员，或在本浏览器用有权限的账号登录后再导入。"
        : "没有访问该在线表格的权限，请检查分享设置或登录账号。";
    }
    if (
      /登录|login|signin|passport|auth/i.test(lower) &&
      (looksLikeHtml(t) || /tencent|docs\.qq|微信登录|qq登录/i.test(t))
    ) {
      return hint === "tencent-docs"
        ? "看起来尚未登录腾讯文档。请先在本浏览器打开并登录 docs.qq.com，确认能打开该表格后，再回到本页点击导入。"
        : "需要登录后才能导入，请先在本浏览器登录对应账号。";
    }
    return "";
  }

  async function fetchArrayBuffer(url, { withCredentials = false } = {}) {
    const res = await fetch(url, {
      method: "GET",
      credentials: withCredentials ? "include" : "omit",
      redirect: "follow",
    });
    if (!res.ok) {
      throw new Error(`拉取失败（HTTP ${res.status}），请确认链接可访问且账号有权限`);
    }
    return {
      buffer: await res.arrayBuffer(),
      contentType: (res.headers.get("content-type") || "").toLowerCase(),
      finalUrl: res.url || url,
    };
  }

  function bufferLooksLikeSpreadsheet(buffer) {
    const head = new Uint8Array(buffer.slice(0, 8));
    const isZip = head[0] === 0x50 && head[1] === 0x4b; // xlsx
    const isOle = head[0] === 0xd0 && head[1] === 0xcf; // xls
    return isZip || isOle;
  }

  function parseFetchedPayload({ buffer, contentType, finalUrl }, hint = "") {
    const lowerUrl = (finalUrl || "").toLowerCase();
    const isCsvHint =
      contentType.includes("text/csv") ||
      contentType.includes("application/csv") ||
      lowerUrl.includes("output=csv") ||
      lowerUrl.endsWith(".csv");

    if (isCsvHint) {
      const text = new TextDecoder("utf-8").decode(buffer);
      const authErr = detectAuthOrPermissionError(text, hint);
      if (authErr) throw new Error(authErr);
      return parseCsvText(text);
    }

    try {
      if (!bufferLooksLikeSpreadsheet(buffer)) {
        const text = new TextDecoder("utf-8").decode(buffer);
        const authErr = detectAuthOrPermissionError(text, hint);
        if (authErr) throw new Error(authErr);
        if (looksLikeHtml(text)) {
          throw new Error(
            hint === "tencent-docs"
              ? "腾讯文档返回了网页而非表格文件。请确认：①本浏览器已登录；②你对该文档有查看权限；③链接为表格（sheet）地址。"
              : "返回的是网页而不是表格文件。请使用可导出的分享链接，或直接的 .xlsx/.csv 下载地址。"
          );
        }
        if (looksLikeCsv(text) || contentType.includes("text/")) {
          return parseCsvText(text);
        }
      }
      return parseWorkbook(buffer);
    } catch (err) {
      if (err && (err.message || "").length) {
        if (
          /网页而不是表格|没有.*权限|尚未登录|需要登录|腾讯文档返回/.test(err.message)
        ) {
          throw err;
        }
      }
      try {
        const text = new TextDecoder("utf-8").decode(buffer);
        const authErr = detectAuthOrPermissionError(text, hint);
        if (authErr) throw new Error(authErr);
        if (looksLikeCsv(text)) return parseCsvText(text);
      } catch (inner) {
        if (inner && inner.message) throw inner;
      }
      throw new Error(err.message || "无法解析在线表格内容");
    }
  }

  function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  async function waitTabComplete(tabId, timeoutMs = 45000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") return tab;
      await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error("打开腾讯文档超时。请手动在浏览器打开该表格并登录后重试。");
  }

  async function hasDocsQqLoginCookie() {
    try {
      const cookies = await chrome.cookies.getAll({ domain: "docs.qq.com" });
      const related = await chrome.cookies.getAll({ domain: "qq.com" });
      const all = [...cookies, ...related];
      return all.some(
        (c) =>
          c.value &&
          /uid|uin|skey|p_skey|TOK|token|doc_sid|fingerprint|session/i.test(c.name)
      );
    } catch {
      return false;
    }
  }

  /**
   * 在腾讯文档页面上下文中带 Cookie 拉取导出文件（可处理登录权限）。
   */
  async function fetchTencentExportInPage(meta) {
    const pageUrl = meta.pageUrl || meta.originalUrl;
    const candidates = meta.exportCandidates || [meta.url];

    const loggedIn = await hasDocsQqLoginCookie();
    if (!loggedIn) {
      // 仍继续尝试：可能 cookie 名不在常见列表；同时给出更明确失败信息
      console.warn("[tencent-import] no obvious docs.qq.com login cookie");
    }

    let tab = null;
    let created = false;
    try {
      const tabs = await chrome.tabs.query({ url: ["https://docs.qq.com/*", "https://*.docs.qq.com/*"] });
      tab =
        tabs.find((t) => (t.url || "").includes(`/sheet/${meta.docId}`)) ||
        null;
      if (!tab) {
        tab = await chrome.tabs.create({ url: pageUrl, active: false });
        created = true;
      } else if (tab.id != null) {
        // 刷新以带上最新权限状态
        await chrome.tabs.reload(tab.id);
      }
      await waitTabComplete(tab.id);

      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        args: [candidates],
        func: async (exportUrls) => {
          const toBase64 = async (buf) => {
            const bytes = new Uint8Array(buf);
            const chunk = 0x8000;
            let binary = "";
            for (let i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            return btoa(binary);
          };

          const errors = [];
          for (const exportUrl of exportUrls) {
            try {
              const res = await fetch(exportUrl, {
                method: "GET",
                credentials: "include",
                redirect: "follow",
              });
              const contentType = (res.headers.get("content-type") || "").toLowerCase();
              const buf = await res.arrayBuffer();
              const head = new Uint8Array(buf.slice(0, 8));
              const isZip = head[0] === 0x50 && head[1] === 0x4b;
              const isOle = head[0] === 0xd0 && head[1] === 0xcf;
              if (!res.ok) {
                errors.push(`${exportUrl} => HTTP ${res.status}`);
                continue;
              }
              if (isZip || isOle) {
                return {
                  ok: true,
                  base64: await toBase64(buf),
                  contentType,
                  finalUrl: res.url || exportUrl,
                };
              }
              const text = new TextDecoder("utf-8").decode(buf.slice(0, 4000));
              errors.push(
                `${exportUrl} => 非表格内容: ${text.replace(/\s+/g, " ").slice(0, 180)}`
              );
            } catch (e) {
              errors.push(`${exportUrl} => ${String(e && e.message ? e.message : e)}`);
            }
          }
          return { ok: false, errors };
        },
      });

      if (!result?.ok) {
        const detail = (result?.errors || []).join("；");
        const authErr = detectAuthOrPermissionError(detail, "tencent-docs");
        if (authErr) throw new Error(authErr);
        if (!loggedIn) {
          throw new Error(
            "未能导出腾讯文档。请先在本浏览器登录腾讯文档，并确认能打开该表格，然后再导入。"
          );
        }
        throw new Error(
          `未能导出腾讯文档（可能无权限或导出接口变更）。${detail ? `详情：${detail}` : "请确认账号对该表格有查看权限。"}`
        );
      }

      return {
        buffer: base64ToArrayBuffer(result.base64),
        contentType: result.contentType || "",
        finalUrl: result.finalUrl || candidates[0],
      };
    } finally {
      if (created && tab?.id != null) {
        try {
          await chrome.tabs.remove(tab.id);
        } catch {
          /* ignore */
        }
      }
    }
  }

  async function parseUrl(inputUrl) {
    const meta = resolveDownloadUrl(inputUrl);

    if (meta.hint === "tencent-docs") {
      const payload = await fetchTencentExportInPage(meta);
      return parseFetchedPayload(payload, "tencent-docs");
    }

    const payload = await fetchArrayBuffer(meta.url, {
      withCredentials: !!meta.withCredentials,
    });
    return parseFetchedPayload(payload, meta.hint);
  }

  globalThis.CaseImport = {
    HEADER_MAP,
    parseFile,
    parseUrl,
    resolveDownloadUrl,
    mapRows,
  };
})();
